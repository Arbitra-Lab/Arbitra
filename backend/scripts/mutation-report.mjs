#!/usr/bin/env node
// Summarizes Stryker's reports/mutation/mutation.json into a markdown report
// with detected/missed mutants per file and recommendations for survivors.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const reportPath = process.argv[2] ?? 'reports/mutation/mutation.json';
const outPath = process.argv[3] ?? 'reports/mutation/SUMMARY.md';

const KILLED_LIKE = new Set(['Killed', 'Timeout']);
const MISSED_LIKE = new Set(['Survived', 'NoCoverage']);

function recommendation(mutant) {
  switch (mutant.status) {
    case 'NoCoverage':
      return 'No test exercises this line at all — add a test that calls this code path.';
    case 'Survived':
      switch (mutant.mutatorName) {
        case 'ArithmeticOperator':
          return 'A test covers this line but never asserts on the computed value — assert the exact numeric result.';
        case 'EqualityOperator':
        case 'ConditionalExpression':
        case 'LogicalOperator':
        case 'BooleanLiteral':
          return 'A test exercises this branch but does not assert on both outcomes — add a case for the opposite condition.';
        case 'StringLiteral':
          return 'Assert the exact string value (e.g. error message, status) instead of just "truthy"/no-throw.';
        case 'BlockStatement':
          return 'The side effect of this block is never checked — assert on its effect (return value, mock call, thrown error).';
        default:
          return 'Strengthen the assertions around this line so the mutated behavior fails the test.';
      }
    default:
      return '';
  }
}

async function main() {
  const raw = JSON.parse(await readFile(reportPath, 'utf8'));
  const files = raw.files ?? {};

  let killed = 0;
  let missed = 0;
  let ignored = 0;
  const perFile = [];

  for (const [filePath, file] of Object.entries(files)) {
    const mutants = file.mutants ?? [];
    const fileKilled = mutants.filter((m) => KILLED_LIKE.has(m.status));
    const fileMissed = mutants.filter((m) => MISSED_LIKE.has(m.status));
    const fileIgnored = mutants.length - fileKilled.length - fileMissed.length;

    killed += fileKilled.length;
    missed += fileMissed.length;
    ignored += fileIgnored;

    if (mutants.length > 0) {
      perFile.push({
        filePath,
        total: mutants.length,
        killed: fileKilled.length,
        missed: fileMissed.length,
        score: mutants.length ? (fileKilled.length / (fileKilled.length + fileMissed.length || 1)) * 100 : 100,
        survivors: fileMissed,
      });
    }
  }

  const total = killed + missed;
  const score = total ? (killed / total) * 100 : 100;

  perFile.sort((a, b) => a.score - b.score);

  const lines = [];
  lines.push('# Mutation Testing Summary');
  lines.push('');
  lines.push(`Mutation score: **${score.toFixed(2)}%** (${killed} killed / ${missed} survived, ${ignored} ignored, ${total + ignored} total)`);
  lines.push('');
  lines.push('| File | Score | Killed | Survived |');
  lines.push('| --- | --- | --- | --- |');
  for (const f of perFile) {
    lines.push(`| ${f.filePath} | ${f.score.toFixed(1)}% | ${f.killed} | ${f.missed} |`);
  }

  const withSurvivors = perFile.filter((f) => f.survivors.length > 0);
  if (withSurvivors.length > 0) {
    lines.push('');
    lines.push('## Survived mutants & recommendations');
    for (const f of withSurvivors) {
      lines.push('');
      lines.push(`### ${f.filePath}`);
      for (const m of f.survivors) {
        const loc = m.location?.start ? `${m.location.start.line}:${m.location.start.column}` : '?';
        lines.push(`- **${m.mutatorName}** at line ${loc} (${m.status}): \`${m.replacement ?? ''}\``);
        lines.push(`  - ${recommendation(m)}`);
      }
    }
  }

  await writeFile(outPath, lines.join('\n') + '\n', 'utf8');
  console.log(lines.join('\n'));
  console.log(`\nWritten to ${path.resolve(outPath)}`);

  if (score < (raw.thresholds?.break ?? 0)) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
