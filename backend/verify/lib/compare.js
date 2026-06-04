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

// Descriptive fields where a more- or less-specific phrasing is still the same
// thing (e.g. label "Kentucky Straight Bourbon Whiskey" vs application
// "Straight Bourbon Whiskey"). Brand name is intentionally excluded — it should
// match closely.
const CONTAINMENT_FIELDS = new Set(["classType", "producerName", "producerAddress", "countryOfOrigin"]);

// Fields that are genuinely ambiguous on real labels — a label may name both an
// importer and a foreign producer, and the country often appears only inside the
// address. A mismatch here warrants agent review, not an automatic rejection.
const SOFT_FIELDS = new Set(["producerName", "producerAddress", "countryOfOrigin"]);

// Parse an ABV percentage from a free-form alcohol-content string.
// "45% Alc./Vol. (90 Proof)" -> 45, "90 proof" -> 45, "45" -> 45.
function parseAbv(str) {
  if (str == null) return null;
  const s = String(str);
  const pct = s.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) return parseFloat(pct[1]);
  const proof = s.match(/(\d+(?:\.\d+)?)\s*proof/i);
  if (proof) return parseFloat(proof[1]) / 2;
  const bare = s.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  if (bare) return parseFloat(bare[1]);
  return null;
}

// --- Match dimension: label vs application ---------------------------------
function compareMatch(fields, application) {
  if (!application) return [];
  const results = [];
  for (const key of APP_FIELDS) {
    if (application[key] == null || application[key] === "") continue; // not claimed -> not checked
    const expected = String(application[key]);
    const { value: extracted, confidence } = extractedValue(fields, key);
    if (key === "alcoholContent") {
      results.push(judgeAlcohol(extracted, expected, confidence, fields?.alcoholContent?.abv));
    } else {
      results.push(judgeField(key, extracted, expected, confidence));
    }
  }
  return results;
}

// Alcohol content compared NUMERICALLY (not as a string), so a label printed as
// "45% Alc./Vol. (90 Proof)" matches an application that just says "45%".
function judgeAlcohol(extracted, expected, confidence, abvField) {
  const base = { field: "alcoholContent", label: FIELD_LABELS.alcoholContent, dimension: "match", extracted, expected, confidence };
  if (extracted == null) {
    return { ...base, status: "fail", reason: `Alcohol content expected "${expected}" but not found on label` };
  }
  const got = typeof abvField === "number" ? abvField : parseAbv(extracted);
  const want = parseAbv(expected);
  if (got != null && want != null) {
    if (Math.abs(got - want) < 0.05) {
      return { ...base, status: "pass", reason: `Alcohol content matches (${got}% ABV)` };
    }
    return { ...base, status: "fail", reason: `ABV ${got}% does not match application ${want}%` };
  }
  // Couldn't parse a number from both — fall back to text comparison.
  return judgeField("alcoholContent", extracted, expected, confidence);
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
  const ne = normalizeText(extracted);
  const nx = normalizeText(expected);
  if (extracted === expected) {
    return { ...base, status: "pass", reason: "Exact match" };
  }
  if (ne === nx) {
    // Same once case/punctuation/whitespace are normalized — obviously the same.
    return { ...base, status: "pass", reason: "Matches (differs only in case/punctuation)" };
  }
  // Descriptive fields: one phrasing contained in the other is the same product.
  if (CONTAINMENT_FIELDS.has(key) && ne.length > 3 && nx.length > 3 && (ne.includes(nx) || nx.includes(ne))) {
    return { ...base, status: "pass", reason: `Matches (one is a more specific ${base.label.toLowerCase()})` };
  }
  // Ambiguous fields (producer/importer, country) -> flag for review, don't reject.
  if (SOFT_FIELDS.has(key)) {
    return { ...base, status: "warn", reason: `Differs from claimed "${expected}" — please verify` };
  }
  const sim = similarity(extracted, expected);
  // Class/type wording varies a lot legitimately — always let a model judge a
  // mismatch rather than failing outright.
  if (sim >= ESCALATE_FLOOR || key === "classType") {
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

function claimedKeys(application) {
  if (!application) return new Set();
  return new Set(
    Object.keys(application).filter((k) => k !== "beverageType" && application[k] != null && String(application[k]).trim())
  );
}

// --- Regulatory dimension: label vs TTB rules ------------------------------
// Required elements the application CLAIMS are verified by the match dimension,
// so we don't also report them here (that double-report can contradict itself,
// e.g. brand "present" while the match fails). We check the warning (always) and
// any required/recommended element the application did not claim.
function compareRegulatory(fields, beverageType, application) {
  const results = [];
  const claimed = claimedKeys(application);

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

  // Required-fields-present per beverage type — only those the application did
  // NOT claim (claimed ones are covered by the match dimension above).
  const reqs = requirementsFor(beverageType);
  for (const key of reqs.required) {
    if (claimed.has(key)) continue;
    const { value } = extractedValue(fields, key);
    if (value == null) {
      results.push(reg(key, "fail", `Required element missing for ${beverageType.replace("_", " ")}`, null));
    } else {
      results.push(reg(key, "pass", "Present", value));
    }
  }
  for (const key of reqs.recommended || []) {
    if (claimed.has(key)) continue;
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

module.exports = { compareMatch, compareRegulatory, applyConfidence, judgeField, parseAbv, ESCALATE_FLOOR, LOW_CONFIDENCE };
