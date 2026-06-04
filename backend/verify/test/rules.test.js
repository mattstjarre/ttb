"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const { evaluateWarning, CANONICAL_WARNING, requirementsFor, isClassTypeOnly } = require("../lib/rules");

const GOOD = { present: true, text: CANONICAL_WARNING, headingAllCaps: true, appearsBold: true };

test("isClassTypeOnly: pure class designations are detected, real brands are not", () => {
  // Pure class/type text (no distinctive brand element) -> true
  assert.equal(isClassTypeOnly("TEQUILA BLANCO"), true);
  assert.equal(isClassTypeOnly("Tequila"), true);
  assert.equal(isClassTypeOnly("Straight Bourbon Whiskey"), true);
  assert.equal(isClassTypeOnly("India Pale Ale"), true);
  // Real brands (incl. brands that contain a class word, or a number) -> false
  assert.equal(isClassTypeOnly("Tequila Ocho"), false);
  assert.equal(isClassTypeOnly("1800 Tequila"), false);
  assert.equal(isClassTypeOnly("Espolòn"), false);
  assert.equal(isClassTypeOnly("Old Tom Distillery"), false);
  assert.equal(isClassTypeOnly(""), false);
  assert.equal(isClassTypeOnly(null), false);
});

test("warning: exact statutory text passes every check", () => {
  const w = evaluateWarning(GOOD);
  assert.ok(w.present && w.textMatches && w.headingAllCaps && w.appearsBold);
});

test("warning: missing is flagged", () => {
  assert.equal(evaluateWarning(null).present, false);
  assert.equal(evaluateWarning({ present: false }).present, false);
});

test("warning: title-case heading flag is captured (Jenny's catch)", () => {
  assert.equal(evaluateWarning({ ...GOOD, headingAllCaps: false }).headingAllCaps, false);
});

test("warning: tiny transcription noise still matches (>= 0.97 similarity)", () => {
  const noisy = CANONICAL_WARNING.replace("birth defects", "birth defect");
  assert.ok(evaluateWarning({ ...GOOD, text: noisy }).textMatches);
});

test("warning: PARTIAL warning (clause 1 only) does not match", () => {
  const partial =
    "GOVERNMENT WARNING: (1) According to the Surgeon General, women should not drink " +
    "alcoholic beverages during pregnancy because of the risk of birth defects.";
  assert.equal(evaluateWarning({ ...GOOD, text: partial }).textMatches, false);
});

test("warning: reworded statement does not match", () => {
  const reworded =
    "GOVERNMENT WARNING: (1) Per the Surgeon General, pregnant women should avoid alcohol. " +
    "(2) Alcohol impairs driving and may cause health problems.";
  assert.equal(evaluateWarning({ ...GOOD, text: reworded }).textMatches, false);
});

test("required fields: spirits require ABV; wine/beer treat it as recommended", () => {
  assert.ok(requirementsFor("distilled_spirits").required.includes("alcoholContent"));
  assert.ok(!requirementsFor("wine").required.includes("alcoholContent"));
  assert.ok((requirementsFor("wine").recommended || []).includes("alcoholContent"));
  assert.ok(requirementsFor("beer").required.includes("brandName"));
});
