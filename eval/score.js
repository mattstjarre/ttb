"use strict";

// Pure scoring utilities for the eval harness. No Bedrock, no I/O — so the metric
// math is unit-tested directly (eval/score.test.js) rather than only observed
// through a live model run. run.js feeds these the per-fixture observations.

// ---- Per-field extraction accuracy ----
// checkSets: array (one per fixture) of [{ name, ok }] field checks.
// -> { [field]: { correct, total, accuracy }, __overall: {...} }
function perFieldAccuracy(checkSets) {
  const acc = {};
  let oc = 0, ot = 0;
  for (const checks of checkSets) {
    for (const c of checks) {
      const a = (acc[c.name] = acc[c.name] || { correct: 0, total: 0, accuracy: null });
      a.total++;
      ot++;
      if (c.ok) {
        a.correct++;
        oc++;
      }
    }
  }
  for (const k of Object.keys(acc)) acc[k].accuracy = acc[k].total ? acc[k].correct / acc[k].total : null;
  acc.__overall = { correct: oc, total: ot, accuracy: ot ? oc / ot : null };
  return acc;
}

// ---- Verdict confusion matrix (multi-class: pass/warn/fail) ----
// pairs: [{ expected, got }] -> { matrix, total, correct, accuracy }
function confusionMatrix(pairs, classes = ["pass", "warn", "fail"]) {
  const m = {};
  for (const e of classes) {
    m[e] = {};
    for (const g of classes) m[e][g] = 0;
  }
  let correct = 0;
  for (const { expected, got } of pairs) {
    m[expected] = m[expected] || {};
    m[expected][got] = (m[expected][got] || 0) + 1;
    if (expected === got) correct++;
  }
  return { matrix: m, classes, total: pairs.length, correct, accuracy: pairs.length ? correct / pairs.length : null };
}

// Per-class precision / recall / F1 from a confusion matrix, plus macro-F1.
function classMetrics(matrix, classes = ["pass", "warn", "fail"]) {
  const out = {};
  for (const c of classes) {
    const tp = (matrix[c] && matrix[c][c]) || 0;
    let fn = 0, fp = 0;
    for (const other of classes) {
      if (other === c) continue;
      fn += (matrix[c] && matrix[c][other]) || 0; // expected c, predicted other
      fp += (matrix[other] && matrix[other][c]) || 0; // expected other, predicted c
    }
    const precision = tp + fp ? tp / (tp + fp) : null;
    const recall = tp + fn ? tp / (tp + fn) : null;
    const f1 =
      precision != null && recall != null && precision + recall > 0
        ? (2 * precision * recall) / (precision + recall)
        : null;
    out[c] = { tp, fp, fn, precision, recall, f1 };
  }
  const f1s = classes.map((c) => out[c].f1).filter((x) => x != null);
  out.macroF1 = f1s.length ? f1s.reduce((a, b) => a + b, 0) / f1s.length : null;
  return out;
}

// ---- Binary precision/recall (used for Government-Warning detection) ----
// samples: [{ predicted: bool, actual: bool }]
function binaryPR(samples) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const { predicted, actual } of samples) {
    if (predicted && actual) tp++;
    else if (predicted && !actual) fp++;
    else if (!predicted && actual) fn++;
    else tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 =
    precision != null && recall != null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null;
  const accuracy = samples.length ? (tp + tn) / samples.length : null;
  return { tp, fp, fn, tn, precision, recall, f1, accuracy };
}

// ---- Confidence calibration (reliability bins + Expected Calibration Error) ----
// samples: [{ confidence: 0..1, correct: bool }]
// ECE = sum over bins of (binShare) * |avgConfidence - accuracy|. Lower is better;
// it asks "when the model says 0.8, is it right ~80% of the time?".
function calibration(samples, binCount = 5) {
  const bins = [];
  for (let i = 0; i < binCount; i++) {
    bins.push({ lo: i / binCount, hi: (i + 1) / binCount, n: 0, confSum: 0, correct: 0, avgConfidence: null, accuracy: null });
  }
  for (const s of samples) {
    const c = Math.max(0, Math.min(1, Number(s.confidence)));
    let idx = Math.floor(c * binCount);
    if (idx >= binCount) idx = binCount - 1;
    const b = bins[idx];
    b.n++;
    b.confSum += c;
    if (s.correct) b.correct++;
  }
  let ece = 0;
  const n = samples.length || 1;
  for (const b of bins) {
    b.avgConfidence = b.n ? b.confSum / b.n : null;
    b.accuracy = b.n ? b.correct / b.n : null;
    if (b.n) ece += (b.n / n) * Math.abs(b.avgConfidence - b.accuracy);
  }
  return { bins, ece, n: samples.length };
}

// ---- Escalation correctness ----
// rows: [{ escalated: bool, verdictOk: bool }] for every fixture.
// The escalation gate is intentionally conservative — most cases are settled in
// deterministic code and never reach a model. What matters is: (a) how often the
// hand-off fires, and (b) when it DOES fire, is the resulting verdict correct
// (this is the gap the reviewer flagged — counting "Haiku was called" is not the
// same as checking the judgment). `resolvedInCode` is the share settled without a
// model call, i.e. the cost lever.
function escalationStats(rows) {
  const fired = rows.filter((r) => r.escalated);
  const firedCorrect = fired.filter((r) => r.verdictOk).length;
  const total = rows.length;
  return {
    total,
    fired: fired.length,
    firedCorrect,
    judgmentAccuracy: fired.length ? firedCorrect / fired.length : null,
    resolvedInCode: total ? (total - fired.length) / total : null,
  };
}

module.exports = { perFieldAccuracy, confusionMatrix, classMetrics, binaryPR, calibration, escalationStats };
