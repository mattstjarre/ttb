"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const {
  perFieldAccuracy,
  confusionMatrix,
  classMetrics,
  binaryPR,
  calibration,
  escalationStats,
} = require("./score");

const approx = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ~= ${b}`);

test("perFieldAccuracy: aggregates per field and overall", () => {
  const r = perFieldAccuracy([
    [{ name: "brandName", ok: true }, { name: "abv", ok: true }],
    [{ name: "brandName", ok: false }, { name: "abv", ok: true }],
  ]);
  assert.equal(r.brandName.correct, 1);
  assert.equal(r.brandName.total, 2);
  approx(r.brandName.accuracy, 0.5);
  approx(r.abv.accuracy, 1);
  assert.equal(r.__overall.correct, 3);
  assert.equal(r.__overall.total, 4);
  approx(r.__overall.accuracy, 0.75);
});

test("confusionMatrix: counts and accuracy", () => {
  const cm = confusionMatrix([
    { expected: "pass", got: "pass" },
    { expected: "pass", got: "warn" },
    { expected: "fail", got: "fail" },
    { expected: "warn", got: "warn" },
  ]);
  assert.equal(cm.matrix.pass.pass, 1);
  assert.equal(cm.matrix.pass.warn, 1);
  assert.equal(cm.matrix.fail.fail, 1);
  assert.equal(cm.total, 4);
  assert.equal(cm.correct, 3);
  approx(cm.accuracy, 0.75);
});

test("classMetrics: precision/recall/F1 for a class", () => {
  // 'pass': tp=2; one pass predicted warn (fn=1); one fail predicted pass (fp=1)
  const cm = confusionMatrix([
    { expected: "pass", got: "pass" },
    { expected: "pass", got: "pass" },
    { expected: "pass", got: "warn" },
    { expected: "fail", got: "pass" },
    { expected: "fail", got: "fail" },
  ]);
  const m = classMetrics(cm.matrix);
  assert.equal(m.pass.tp, 2);
  assert.equal(m.pass.fp, 1);
  assert.equal(m.pass.fn, 1);
  approx(m.pass.precision, 2 / 3);
  approx(m.pass.recall, 2 / 3);
  approx(m.pass.f1, 2 / 3);
  assert.ok(m.macroF1 > 0 && m.macroF1 <= 1);
});

test("binaryPR: warning-detection style metrics", () => {
  const r = binaryPR([
    { predicted: true, actual: true }, // tp
    { predicted: true, actual: true }, // tp
    { predicted: false, actual: true }, // fn
    { predicted: true, actual: false }, // fp
    { predicted: false, actual: false }, // tn
  ]);
  assert.equal(r.tp, 2);
  assert.equal(r.fn, 1);
  assert.equal(r.fp, 1);
  assert.equal(r.tn, 1);
  approx(r.precision, 2 / 3);
  approx(r.recall, 2 / 3);
  approx(r.accuracy, 3 / 5);
});

test("calibration: perfectly calibrated -> ECE 0", () => {
  // All in the top bin, all correct, confidence 1.0
  const r = calibration([
    { confidence: 1, correct: true },
    { confidence: 1, correct: true },
  ]);
  approx(r.ece, 0);
});

test("calibration: overconfident -> ECE > 0", () => {
  // Confidence 0.9 but only half correct -> miscalibration ~0.4
  const r = calibration([
    { confidence: 0.9, correct: true },
    { confidence: 0.9, correct: false },
  ]);
  assert.ok(r.ece > 0.3 && r.ece < 0.5, `ece=${r.ece}`);
  assert.equal(r.n, 2);
});

test("escalationStats: fire rate, judgment accuracy, code-resolved share", () => {
  const r = escalationStats([
    { escalated: true, verdictOk: true }, // fired, judged right
    { escalated: true, verdictOk: false }, // fired, judged wrong
    { escalated: false, verdictOk: true }, // resolved in code
    { escalated: false, verdictOk: true }, // resolved in code
  ]);
  assert.equal(r.total, 4);
  assert.equal(r.fired, 2);
  assert.equal(r.firedCorrect, 1);
  approx(r.judgmentAccuracy, 0.5);
  approx(r.resolvedInCode, 0.5);
});

test("escalationStats: nothing escalated -> judgmentAccuracy null, all code-resolved", () => {
  const r = escalationStats([
    { escalated: false, verdictOk: true },
    { escalated: false, verdictOk: true },
  ]);
  assert.equal(r.fired, 0);
  assert.equal(r.judgmentAccuracy, null);
  approx(r.resolvedInCode, 1);
});
