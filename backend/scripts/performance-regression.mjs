#!/usr/bin/env node
/**
 * Automated Performance Regression Testing
 *
 * Runs the API load-test scenarios defined in test/performance-config.json
 * against a running server, then compares the results against a committed
 * baseline (performance-baseline.json) to detect regressions, in addition
 * to checking the scenarios' existing absolute thresholds
 * (expectedMaxP99 / expectedMinRPS).
 *
 * A regression is flagged when, relative to the baseline, p99 latency grows
 * by more than the configured threshold or throughput (RPS) drops by more
 * than the configured threshold.
 *
 * Usage:
 *   node scripts/performance-regression.mjs [BASE_URL] [OPTIONS]
 *
 * Options:
 *   --all                     Run every scenario in performance-config.json
 *                             (default: only scenarios flagged "regressionSuite": true,
 *                             which are the endpoints that don't need DB fixtures/auth)
 *   --scenario=NAME           Run a single named scenario only
 *   --threshold=PERCENT       Regression threshold, e.g. 15 for 15% (default: 15)
 *   --update-baseline         Record this run's results as the new baseline and exit 0
 *   --baseline-path=PATH      Baseline file location (default: ../performance-baseline.json)
 *   --output-dir=PATH         Where to write the JSON report (default: ./performance-reports)
 *   --report-format=FORMAT    console|json|html (default: json; console output always shown)
 *   --help, -h                Show this help message
 *
 * Exit codes:
 *   0  No regressions and no absolute threshold failures (or --update-baseline was used)
 *   1  A regression or absolute threshold failure was detected
 *
 * First run: if no baseline file exists yet, this script bootstraps one from
 * the current run, prints instructions to commit it, and exits 0 rather than
 * failing (there's nothing to regress against yet).
 */

import autocannon from 'autocannon';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'fs';
import { execSync } from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const DEFAULT_THRESHOLD_PERCENT = 15;
const DEFAULT_BASELINE_PATH = join(__dirname, '../performance-baseline.json');
const DEFAULT_OUTPUT_DIR = join(__dirname, '../performance-reports');
const CONFIG_PATH = join(__dirname, '../test/performance-config.json');

export function parseArgs(argv) {
  const options = {
    baseUrl: process.env.BASE_URL || 'http://localhost:5000',
    all: false,
    scenario: null,
    threshold: parseFloat(process.env.PERF_REGRESSION_THRESHOLD) || DEFAULT_THRESHOLD_PERCENT,
    updateBaseline: false,
    baselinePath: DEFAULT_BASELINE_PATH,
    outputDir: DEFAULT_OUTPUT_DIR,
    reportFormat: 'json',
    help: false,
  };

  for (const arg of argv) {
    if (arg === '--all') options.all = true;
    else if (arg === '--update-baseline') options.updateBaseline = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--scenario=')) options.scenario = arg.slice('--scenario='.length);
    else if (arg.startsWith('--threshold=')) options.threshold = parseFloat(arg.slice('--threshold='.length));
    else if (arg.startsWith('--baseline-path=')) options.baselinePath = arg.slice('--baseline-path='.length);
    else if (arg.startsWith('--output-dir=')) options.outputDir = arg.slice('--output-dir='.length);
    else if (arg.startsWith('--report-format=')) options.reportFormat = arg.slice('--report-format='.length);
    else if (!arg.startsWith('--') && !options.baseUrlSetFromArg) {
      options.baseUrl = arg;
      options.baseUrlSetFromArg = true;
    }
  }

  return options;
}

function loadConfig() {
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
}

function selectScenarios(config, options) {
  if (options.scenario) {
    const match = config.scenarios.filter((s) => s.name === options.scenario);
    if (match.length === 0) {
      throw new Error(`Scenario not found: ${options.scenario}`);
    }
    return match;
  }
  if (options.all) {
    return config.scenarios;
  }
  return config.scenarios.filter((s) => s.regressionSuite === true);
}

function loadBaseline(baselinePath) {
  if (!existsSync(baselinePath)) {
    return null;
  }
  return JSON.parse(readFileSync(baselinePath, 'utf8'));
}

function currentGitSha() {
  try {
    return execSync('git rev-parse HEAD', { cwd: __dirname, encoding: 'utf8' }).trim();
  } catch {
    return process.env.GITHUB_SHA || 'unknown';
  }
}

async function setupAuthToken(baseUrl) {
  try {
    const registerResponse = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `perf-regression-${Date.now()}@example.com`,
        password: 'PerfRegression123!',
        firstName: 'Perf',
        lastName: 'Regression',
        role: 'tenant',
      }),
    });
    if (registerResponse.ok) {
      const data = await registerResponse.json();
      return data.accessToken || null;
    }
  } catch {
    // ignored - scenarios requiring auth will simply fail their own request
  }
  return null;
}

function runAutocannon(scenario, baseUrl, authToken) {
  const url = `${baseUrl.replace(/\/$/, '')}${scenario.endpoint}${scenario.queryParams || ''}`;
  const headers = {};
  if (scenario.requiresAuth && authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const cannonConfig = {
    url,
    method: scenario.method,
    duration: scenario.duration,
    connections: scenario.connections,
    headers,
  };
  if (scenario.payload) {
    cannonConfig.body = JSON.stringify(scenario.payload);
    headers['Content-Type'] = 'application/json';
  }

  return new Promise((resolve, reject) => {
    autocannon(cannonConfig, (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });
}

export function toMeasurement(scenario, rawResult, wallClockSeconds) {
  const latency = rawResult.latency || {};
  const totalRequests = rawResult.requests?.total || 0;
  const errors = rawResult.errors || 0;

  return {
    name: scenario.name,
    endpoint: scenario.endpoint,
    method: scenario.method,
    totalRequests,
    requestsPerSecond: wallClockSeconds > 0 ? totalRequests / wallClockSeconds : 0,
    errors,
    successRate: totalRequests > 0 ? ((totalRequests - errors) / totalRequests) * 100 : 0,
    latency: {
      mean: latency.mean || 0,
      p50: latency.p50 || latency.median || 0,
      p95: latency.p95 || 0,
      p99: latency.p99 || 0,
    },
  };
}

export function toBaselineEntry(measurement) {
  return {
    p50: measurement.latency.p50,
    p95: measurement.latency.p95,
    p99: measurement.latency.p99,
    mean: measurement.latency.mean,
    rps: measurement.requestsPerSecond,
  };
}

/**
 * Compares a measurement against the committed baseline and the scenario's
 * absolute thresholds. Pure function - no I/O - so it's easy to unit test.
 */
export function evaluateMeasurement(scenario, measurement, baselineEntry, thresholdPercent) {
  const absoluteFailures = [];
  if (typeof scenario.expectedMaxP99 === 'number' && measurement.latency.p99 > scenario.expectedMaxP99) {
    absoluteFailures.push(
      `p99 ${measurement.latency.p99.toFixed(1)}ms exceeds absolute max ${scenario.expectedMaxP99}ms`,
    );
  }
  if (typeof scenario.expectedMinRPS === 'number' && measurement.requestsPerSecond < scenario.expectedMinRPS) {
    absoluteFailures.push(
      `${measurement.requestsPerSecond.toFixed(1)} RPS is below absolute minimum ${scenario.expectedMinRPS} RPS`,
    );
  }

  if (!baselineEntry) {
    return {
      status: absoluteFailures.length > 0 ? 'threshold_fail' : 'new',
      p99DeltaPercent: null,
      rpsDeltaPercent: null,
      absoluteFailures,
    };
  }

  const p99DeltaPercent = baselineEntry.p99 > 0
    ? ((measurement.latency.p99 - baselineEntry.p99) / baselineEntry.p99) * 100
    : 0;
  const rpsDeltaPercent = baselineEntry.rps > 0
    ? ((measurement.requestsPerSecond - baselineEntry.rps) / baselineEntry.rps) * 100
    : 0;

  const latencyRegressed = p99DeltaPercent > thresholdPercent;
  const throughputRegressed = rpsDeltaPercent < -thresholdPercent;

  let status;
  if (absoluteFailures.length > 0) {
    status = 'threshold_fail';
  } else if (latencyRegressed || throughputRegressed) {
    status = 'regression';
  } else if (p99DeltaPercent < -thresholdPercent || rpsDeltaPercent > thresholdPercent) {
    status = 'improved';
  } else {
    status = 'pass';
  }

  return { status, p99DeltaPercent, rpsDeltaPercent, absoluteFailures };
}

function statusIcon(status) {
  return {
    pass: '✅',
    improved: '🚀',
    new: '🆕',
    regression: '⚠️ REGRESSION',
    threshold_fail: '❌ THRESHOLD FAIL',
    error: '💥 ERROR',
  }[status] || status;
}

function printReport(evaluations, options) {
  console.log('\n📈 PERFORMANCE REGRESSION REPORT');
  console.log('='.repeat(70));
  console.log(`Target: ${options.baseUrl}`);
  console.log(`Regression threshold: ±${options.threshold}%`);
  console.log('='.repeat(70));

  for (const e of evaluations) {
    console.log(`\n${statusIcon(e.status)}  ${e.measurement.name}`);
    console.log(`   ${e.measurement.method} ${e.measurement.endpoint}`);
    if (e.measurement.error) {
      console.log(`   Error: ${e.measurement.error}`);
      continue;
    }
    console.log(
      `   p99: ${e.measurement.latency.p99.toFixed(1)}ms` +
        (e.p99DeltaPercent !== null ? ` (baseline ${e.baselineEntry.p99.toFixed(1)}ms, ${e.p99DeltaPercent >= 0 ? '+' : ''}${e.p99DeltaPercent.toFixed(1)}%)` : ' (no baseline yet)'),
    );
    console.log(
      `   rps: ${e.measurement.requestsPerSecond.toFixed(1)}` +
        (e.rpsDeltaPercent !== null ? ` (baseline ${e.baselineEntry.rps.toFixed(1)}, ${e.rpsDeltaPercent >= 0 ? '+' : ''}${e.rpsDeltaPercent.toFixed(1)}%)` : ' (no baseline yet)'),
    );
    if (e.absoluteFailures.length > 0) {
      e.absoluteFailures.forEach((msg) => console.log(`   ❌ ${msg}`));
    }
  }

  const regressions = evaluations.filter((e) => e.status === 'regression' || e.status === 'threshold_fail');
  console.log('\n' + '='.repeat(70));
  if (regressions.length === 0) {
    console.log('🎉 No performance regressions detected.');
  } else {
    console.log(`⚠️  ${regressions.length} scenario(s) regressed or breached thresholds:`);
    regressions.forEach((e) => console.log(`   - ${e.measurement.name}`));
  }
}

function saveJsonReport(evaluations, options) {
  if (!existsSync(options.outputDir)) {
    mkdirSync(options.outputDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(options.outputDir, `regression-${timestamp}.json`);
  const payload = {
    timestamp: new Date().toISOString(),
    baseUrl: options.baseUrl,
    thresholdPercent: options.threshold,
    results: evaluations.map((e) => ({
      name: e.measurement.name,
      endpoint: e.measurement.endpoint,
      status: e.status,
      measurement: e.measurement,
      baseline: e.baselineEntry || null,
      p99DeltaPercent: e.p99DeltaPercent,
      rpsDeltaPercent: e.rpsDeltaPercent,
      absoluteFailures: e.absoluteFailures,
    })),
  };
  writeFileSync(file, JSON.stringify(payload, null, 2));
  console.log(`\n💾 JSON report saved: ${file}`);
  return file;
}

function writeBaseline(baselinePath, existingBaseline, evaluations, options) {
  const scenarios = { ...(existingBaseline?.scenarios || {}) };
  for (const e of evaluations) {
    if (e.measurement.error) continue;
    scenarios[e.measurement.name] = toBaselineEntry(e.measurement);
  }

  const baseline = {
    description:
      'Performance regression baseline for Arbitra backend. Generated by scripts/performance-regression.mjs --update-baseline. Do not hand-edit; regenerate against a stable environment instead.',
    regressionThresholdPercent: options.threshold,
    updatedAt: new Date().toISOString(),
    gitSha: currentGitSha(),
    scenarios,
  };

  writeFileSync(baselinePath, JSON.stringify(baseline, null, 2) + '\n');
  return baseline;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(`
🚀 Arbitra Performance Regression Testing

Usage: node scripts/performance-regression.mjs [BASE_URL] [OPTIONS]

Options:
  --all                     Run every scenario (default: only the no-fixture "regressionSuite" subset)
  --scenario=NAME           Run a single named scenario
  --threshold=PERCENT       Regression threshold percent (default: ${DEFAULT_THRESHOLD_PERCENT})
  --update-baseline         Record this run as the new baseline and exit 0
  --baseline-path=PATH      Baseline file location (default: performance-baseline.json)
  --output-dir=PATH         JSON report directory (default: performance-reports/)
  --report-format=FORMAT    console|json (default: json)
  --help, -h                Show this help
`);
    process.exit(0);
  }

  const config = loadConfig();
  const scenarios = selectScenarios(config, options);
  const needsAuth = scenarios.some((s) => s.requiresAuth);
  const authToken = needsAuth ? await setupAuthToken(options.baseUrl) : null;

  const existingBaseline = loadBaseline(options.baselinePath);
  const isBootstrap = existingBaseline === null && !options.updateBaseline;

  console.log(`🎯 Running performance regression suite against ${options.baseUrl}`);
  console.log(`   Scenarios: ${scenarios.map((s) => s.name).join(', ')}`);
  if (isBootstrap) {
    console.log('   ℹ️  No baseline file found yet - this run will bootstrap one.');
  }

  const evaluations = [];
  for (const scenario of scenarios) {
    console.log(`\n▶ ${scenario.name} (${scenario.method} ${scenario.endpoint})`);
    try {
      const startTime = Date.now();
      const rawResult = await runAutocannon(scenario, options.baseUrl, authToken);
      const wallClockSeconds = (Date.now() - startTime) / 1000;
      const measurement = toMeasurement(scenario, rawResult, wallClockSeconds);
      const baselineEntry = existingBaseline?.scenarios?.[scenario.name] || null;
      const thresholdPercent = options.threshold ?? existingBaseline?.regressionThresholdPercent ?? DEFAULT_THRESHOLD_PERCENT;
      const evaluation = evaluateMeasurement(scenario, measurement, baselineEntry, thresholdPercent);
      evaluations.push({ measurement, baselineEntry, ...evaluation });
    } catch (error) {
      evaluations.push({
        measurement: { name: scenario.name, endpoint: scenario.endpoint, method: scenario.method, error: error.message },
        baselineEntry: null,
        status: 'error',
        p99DeltaPercent: null,
        rpsDeltaPercent: null,
        absoluteFailures: [],
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  printReport(evaluations, options);

  if (options.reportFormat !== 'console') {
    saveJsonReport(evaluations, options);
  }

  if (options.updateBaseline) {
    const baseline = writeBaseline(options.baselinePath, existingBaseline, evaluations, options);
    console.log(`\n💾 Baseline updated: ${options.baselinePath} (${Object.keys(baseline.scenarios).length} scenarios)`);
    console.log('   Commit this file so future runs compare against it.');
    process.exit(0);
  }

  if (isBootstrap) {
    writeBaseline(options.baselinePath, null, evaluations, options);
    console.log(`\n💾 Baseline bootstrapped: ${options.baselinePath}`);
    console.log('   Review the numbers, then commit this file so future runs can detect regressions.');
    process.exit(0);
  }

  const hasFailure = evaluations.some((e) => e.status === 'regression' || e.status === 'threshold_fail' || e.status === 'error');
  process.exit(hasFailure ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('❌ Performance regression suite failed:', error.message);
    process.exit(1);
  });
}
