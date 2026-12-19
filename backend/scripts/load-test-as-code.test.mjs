import assert from "node:assert/strict";
import test from "node:test";
import { percentile, summarizeSamples, compareToBaseline } from "./load-test-as-code.mjs";

test("percentile returns 0 for empty input", () => {
  assert.equal(percentile([], 99), 0);
});

test("percentile computes nearest-rank percentiles", () => {
  const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(percentile(values, 50), 50);
  assert.equal(percentile(values, 99), 100);
  assert.equal(percentile(values, 0), 10);
});

test("summarizeSamples computes error rate, rps, and percentiles", () => {
  const summary = summarizeSamples([100, 200, 300, 400], 1, 4, 2);

  assert.equal(summary.requests, 4);
  assert.equal(summary.errors, 1);
  assert.equal(summary.errorRate, 25);
  assert.equal(summary.rps, 2);
  assert.equal(summary.p50, 200);
  assert.equal(summary.p99, 400);
});

test("summarizeSamples handles zero requests without dividing by zero", () => {
  const summary = summarizeSamples([], 0, 0, 30);
  assert.equal(summary.errorRate, 0);
  assert.equal(summary.rps, 0);
});

test("compareToBaseline returns null when there is no prior baseline", () => {
  const result = summarizeSamples([100], 0, 1, 1);
  assert.equal(compareToBaseline(result, undefined, 10), null);
});

test("compareToBaseline flags a regression beyond the threshold percent", () => {
  const baseline = { p99: 100, errorRate: 0 };
  const regressedResult = { p99: 115, errorRate: 0 };
  const okResult = { p99: 105, errorRate: 0 };

  assert.equal(compareToBaseline(regressedResult, baseline, 10).regressed, true);
  assert.equal(compareToBaseline(okResult, baseline, 10).regressed, false);
});

test("compareToBaseline flags a regression when error rate exceeds 5% even without latency drift", () => {
  const baseline = { p99: 100, errorRate: 0 };
  const result = { p99: 100, errorRate: 6 };

  assert.equal(compareToBaseline(result, baseline, 10).regressed, true);
});

test("compareToBaseline treats a zero baseline p99 with a positive result as a full regression", () => {
  const baseline = { p99: 0, errorRate: 0 };
  const result = { p99: 50, errorRate: 0 };

  const comparison = compareToBaseline(result, baseline, 10);
  assert.equal(comparison.p99DeltaPercent, 100);
  assert.equal(comparison.regressed, true);
});
