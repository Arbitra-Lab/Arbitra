#!/usr/bin/env node
/**
 * Load Testing as Code (issue #659)
 *
 * Runs the user flows defined in test/load-test-flows.json as pools of
 * virtual users, each repeating its flow with think time between steps,
 * scaled across configurable concurrency tiers (default 100 -> 1000).
 * Compares p99 latency per flow/tier against a stored baseline and fails
 * when the regression exceeds the configured threshold.
 *
 * Usage:
 *   node scripts/load-test-as-code.mjs [baseUrl] [options]
 *
 * Options:
 *   --tiers=100,500,1000     Override concurrency tiers
 *   --duration=30            Seconds to run each tier
 *   --flow=NAME              Run a single flow only
 *   --update-baseline        Write current results as the new baseline
 *   --baseline=PATH          Override baseline file path
 *   --report-dir=PATH        Override report output directory
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FLOWS_CONFIG_PATH = join(__dirname, "../test/load-test-flows.json");
const DEFAULT_BASELINE_PATH = join(__dirname, "../test/load-test-baseline.json");

/** Computes the pth percentile (0-100) of a numeric array using nearest-rank. */
export function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(Math.max(rank, 0), sorted.length - 1)];
}

/** Summarizes raw latency samples (ms) and error count into flow metrics. */
export function summarizeSamples(latenciesMs, errorCount, totalRequests, durationSec) {
  return {
    requests: totalRequests,
    errors: errorCount,
    errorRate: totalRequests > 0 ? (errorCount / totalRequests) * 100 : 0,
    rps: durationSec > 0 ? totalRequests / durationSec : 0,
    p50: percentile(latenciesMs, 50),
    p95: percentile(latenciesMs, 95),
    p99: percentile(latenciesMs, 99),
  };
}

/**
 * Compares a result to its baseline counterpart. Returns null when there is
 * no baseline to compare against (first run), otherwise a comparison with a
 * `regressed` flag set when p99 latency degraded by more than
 * `thresholdPercent`, or the error rate rose above 5%.
 */
export function compareToBaseline(result, baseline, thresholdPercent) {
  if (!baseline) return null;

  const p99DeltaPercent =
    baseline.p99 > 0 ? ((result.p99 - baseline.p99) / baseline.p99) * 100 : result.p99 > 0 ? 100 : 0;

  const regressed = p99DeltaPercent > thresholdPercent || result.errorRate > 5;

  return {
    baselineP99: baseline.p99,
    currentP99: result.p99,
    p99DeltaPercent: Number(p99DeltaPercent.toFixed(2)),
    regressed,
  };
}

async function runVirtualUser({ baseUrl, steps, authToken, stopAt, onSample }) {
  while (Date.now() < stopAt) {
    for (const step of steps) {
      if (Date.now() >= stopAt) return;

      const start = Date.now();
      let ok = true;
      try {
        const headers = { "Content-Type": "application/json" };
        if (step.requiresAuth && authToken) headers.Authorization = `Bearer ${authToken}`;

        const response = await fetch(`${baseUrl}${step.path}`, {
          method: step.method,
          headers,
          body: step.payload ? JSON.stringify(step.payload) : undefined,
        });
        ok = response.status < 500;
      } catch {
        ok = false;
      }

      onSample(Date.now() - start, ok);

      if (step.thinkTimeMs) {
        await new Promise((resolve) => setTimeout(resolve, step.thinkTimeMs));
      }
    }
  }
}

async function runFlowAtConcurrency({ baseUrl, flow, concurrency, durationSec, authToken }) {
  const latenciesMs = [];
  let errorCount = 0;
  let totalRequests = 0;

  const stopAt = Date.now() + durationSec * 1000;
  const onSample = (latencyMs, ok) => {
    totalRequests += 1;
    latenciesMs.push(latencyMs);
    if (!ok) errorCount += 1;
  };

  const virtualUsers = Array.from({ length: concurrency }, () =>
    runVirtualUser({ baseUrl, steps: flow.steps, authToken, stopAt, onSample }),
  );

  await Promise.all(virtualUsers);

  return summarizeSamples(latenciesMs, errorCount, totalRequests, durationSec);
}

function parseArgs(argv) {
  const options = {
    baseUrl: null,
    tiers: null,
    duration: null,
    flow: null,
    updateBaseline: false,
    baselinePath: DEFAULT_BASELINE_PATH,
    reportDir: join(__dirname, "../performance-reports"),
  };

  for (const arg of argv) {
    if (arg.startsWith("--tiers=")) {
      options.tiers = arg
        .split("=")[1]
        .split(",")
        .map((n) => parseInt(n, 10));
    } else if (arg.startsWith("--duration=")) {
      options.duration = parseInt(arg.split("=")[1], 10);
    } else if (arg.startsWith("--flow=")) {
      options.flow = arg.split("=")[1];
    } else if (arg === "--update-baseline") {
      options.updateBaseline = true;
    } else if (arg.startsWith("--baseline=")) {
      options.baselinePath = arg.split("=")[1];
    } else if (arg.startsWith("--report-dir=")) {
      options.reportDir = arg.split("=")[1];
    } else if (!arg.startsWith("--") && !options.baseUrl) {
      options.baseUrl = arg;
    }
  }

  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const config = JSON.parse(readFileSync(FLOWS_CONFIG_PATH, "utf8"));

  const baseUrl = options.baseUrl;
  if (!baseUrl) {
    console.error("Usage: node scripts/load-test-as-code.mjs <baseUrl> [options]");
    process.exit(1);
  }

  const tiers = options.tiers ?? config.concurrencyTiers;
  const durationSec = options.duration ?? config.defaultDurationSec;
  const flows = options.flow ? config.flows.filter((f) => f.name === options.flow) : config.flows;

  if (flows.length === 0) {
    console.error(`No flow named "${options.flow}" found in ${FLOWS_CONFIG_PATH}`);
    process.exit(1);
  }

  let baseline = {};
  if (existsSync(options.baselinePath)) {
    baseline = JSON.parse(readFileSync(options.baselinePath, "utf8"));
  }

  const results = {};
  let anyRegression = false;

  for (const flow of flows) {
    results[flow.name] = {};

    for (const concurrency of tiers) {
      console.log(`\n--- Flow "${flow.name}" @ ${concurrency} concurrent users for ${durationSec}s ---`);
      const result = await runFlowAtConcurrency({ baseUrl, flow, concurrency, durationSec });
      const tierKey = String(concurrency);
      results[flow.name][tierKey] = result;

      console.log(
        `requests=${result.requests} errors=${result.errors} rps=${result.rps.toFixed(1)} ` +
          `p50=${result.p50}ms p95=${result.p95}ms p99=${result.p99}ms`,
      );

      const baselineForTier = baseline[flow.name]?.[tierKey];
      const comparison = compareToBaseline(result, baselineForTier, config.regressionThresholdPercent);
      if (comparison) {
        console.log(
          `  baseline p99=${comparison.baselineP99}ms, delta=${comparison.p99DeltaPercent}%` +
            (comparison.regressed ? " -> REGRESSION" : ""),
        );
        if (comparison.regressed) anyRegression = true;
      } else {
        console.log("  no baseline for this flow/tier yet");
      }
    }
  }

  if (!existsSync(options.reportDir)) mkdirSync(options.reportDir, { recursive: true });
  const reportPath = join(options.reportDir, `load-test-as-code-${Date.now()}.json`);
  writeFileSync(reportPath, JSON.stringify({ baseUrl, durationSec, tiers, results }, null, 2));
  console.log(`\nReport written to ${reportPath}`);

  if (options.updateBaseline) {
    writeFileSync(options.baselinePath, JSON.stringify(results, null, 2));
    console.log(`Baseline updated at ${options.baselinePath}`);
  }

  if (anyRegression && !options.updateBaseline) {
    console.error("\nLoad test regression gate FAILED: p99 latency regressed beyond threshold.");
    process.exit(1);
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
