"use strict";

// Deterministic comparison — both verification dimensions:
//   match:      extracted label values vs. the supplied application values
//   regulatory: extracted label vs. fixed TTB rules (rules.js)
//
// No model is called here. Cases the code can't settle confidently (a mismatch
// that still looks like the same thing) are marked `needsJudgment` so verify.js
// can escalate just those to a model.

const { normalizeText, normalizedEqual, similarity } = require("./normalize");
const { evaluateWarning, requirementsFor, FIELD_LABELS } = require("./rules");

const LOW_CONFIDENCE = 0.5; // below this, downgrade a pass to warn (human glance)
const ESCALATE_FLOOR = 0.55; // mismatches more similar than this are worth a model judgment

const APP_FIELDS = [
  "brandName",
  "classType",
  "alcoholContent",
  "netContents",
  "producerName",
  "producerAddress",
  "countryOfOrigin",
];

function extractedValue(fields, key) {
  const f = fields?.[key];
  if (!f) return { value: null, confidence: 0 };
  return { value: f.value ?? null, confidence: typeof f.confidence === "number" ? f.confidence : 0.5 };
}

// --- Match dimension: label vs application ---------------------------------
function compareMatch(fields, application) {
  if (!application) return [];
  const results = [];
  for (const key of APP_FIELDS) {
    if (application[key] == null || application[key] === "") continue; // not claimed -> not checked
    const expected = String(application[key]);
    const { value: extracted, confidence } = extractedValue(fields, key);
    results.push(judgeField(key, extracted, expected, confidence));
  }
  return results;
}

function judgeField(key, extracted, expected, confidence) {
  const base = {
    field: key,
    label: FIELD_LABELS[key] || key,
    dimension: "match",
    extracted,
    expected,
    confidence,
  };

  if (extracted == null) {
    return { ...base, status: "fail", reason: `${base.label} expected "${expected}" but not found on label` };
  }
  if (normalizeText(extracted) === normalizeText(expected) && extracted === expected) {
    return { ...base, status: "pass", reason: "Exact match" };
  }
  if (normalizedEqual(extracted, expected)) {
    // Same once case/punctuation/whitespace are normalized — obviously the same.
    return { ...base, status: "pass", reason: "Matches (differs only in case/punctuation)" };
  }
  const sim = similarity(extracted, expected);
  if (sim >= ESCALATE_FLOOR) {
    // Plausibly equivalent (abbreviation, word order, typo). Let a model decide.
    return { ...base, status: "fail", reason: `Differs from "${expected}"`, needsJudgment: true, similarity: sim };
  }
  return { ...base, status: "fail", reason: `Does not match application value "${expected}"`, similarity: sim };
}

// Apply low-confidence downgrade after escalation has run.
function applyConfidence(result) {
  if (result.status === "pass" && result.confidence < LOW_CONFIDENCE) {
    return { ...result, status: "warn", reason: `${result.reason}; low read confidence — please verify` };
  }
  return result;
}

// --- Regulatory dimension: label vs TTB rules ------------------------------
function compareRegulatory(fields, beverageType) {
  const results = [];

  // Government warning — presence, exact wording, all-caps heading, bold.
  const w = evaluateWarning(fields?.governmentWarning);
  if (!w.present) {
    results.push(reg("governmentWarning", "fail", "Government warning is missing", w.extractedText));
  } else if (!w.headingAllCaps) {
    // Highest-signal, most common violation (Jenny's case) — check before wording.
    results.push(reg("governmentWarning", "fail", '"GOVERNMENT WARNING:" must be in all capital letters', w.extractedText));
  } else if (!w.textMatches) {
    results.push(reg("governmentWarning", "fail", "Warning wording does not match the statutory text (27 CFR 16.21)", w.extractedText));
  } else if (!w.appearsBold) {
    results.push(reg("governmentWarning", "warn", "Warning text should appear in bold — verify emphasis", w.extractedText));
  } else {
    results.push(reg("governmentWarning", "pass", "Present, exact, all-caps, and bold", w.extractedText));
  }

  // Required-fields-present per beverage type.
  const reqs = requirementsFor(beverageType);
  for (const key of reqs.required) {
    const { value } = extractedValue(fields, key);
    if (value == null) {
      results.push(reg(key, "fail", `Required element missing for ${beverageType.replace("_", " ")}`, null));
    } else {
      results.push(reg(key, "pass", "Present", value));
    }
  }
  for (const key of reqs.recommended || []) {
    const { value } = extractedValue(fields, key);
    if (value == null) {
      results.push(reg(key, "warn", `Usually required; verify whether an exception applies`, null));
    }
  }
  return results;
}

function reg(field, status, reason, extracted) {
  return { field, label: FIELD_LABELS[field] || field, dimension: "regulatory", status, reason, extracted };
}

module.exports = { compareMatch, compareRegulatory, applyConfidence, ESCALATE_FLOOR, LOW_CONFIDENCE };
