"use strict";

// TTB regulatory knowledge. Kept deliberately small and auditable — a reviewer
// can read exactly which rules are enforced and why. Scope is documented in
// docs/approach.md (standards-of-fill, type-size, appellation logic are out).

const { normalizeText, similarity } = require("./normalize");

// Verbatim Government Health Warning — 27 CFR 16.21.
// The heading "GOVERNMENT WARNING:" must appear in all caps and bold; the body
// must match word-for-word.
const CANONICAL_WARNING =
  "GOVERNMENT WARNING: (1) According to the Surgeon General, women should not " +
  "drink alcoholic beverages during pregnancy because of the risk of birth defects. " +
  "(2) Consumption of alcoholic beverages impairs your ability to drive a car or " +
  "operate machinery, and may cause health problems.";

// Required label elements by beverage type (common cases; see 27 CFR parts 4/5/7).
// `conditional` fields are required only in specific situations (noted in `reason`).
const REQUIRED_FIELDS = {
  distilled_spirits: {
    required: ["brandName", "classType", "alcoholContent", "netContents", "producerName"],
    conditional: { countryOfOrigin: "required for imported products" },
  },
  wine: {
    // ABV has exceptions for certain wines; treated as a warn (not hard fail) when absent.
    required: ["brandName", "classType", "netContents", "producerName"],
    recommended: ["alcoholContent"],
    conditional: { countryOfOrigin: "required for imported products" },
  },
  beer: {
    // ABV is not federally required on all malt beverages (varies by state).
    required: ["brandName", "classType", "netContents", "producerName"],
    recommended: ["alcoholContent"],
    conditional: { countryOfOrigin: "required for imported products" },
  },
};

const FIELD_LABELS = {
  brandName: "Brand name",
  classType: "Class/type designation",
  alcoholContent: "Alcohol content",
  netContents: "Net contents",
  producerName: "Name of bottler/producer",
  producerAddress: "Address of bottler/producer",
  countryOfOrigin: "Country of origin",
  governmentWarning: "Government Health Warning",
};

// Compare an extracted warning against the statute. Returns the body-text and
// heading/formatting verdicts the caller turns into field results.
function evaluateWarning(warning) {
  if (!warning || warning.present === false || !warning.text) {
    return { present: false, textMatches: false, headingAllCaps: false, appearsBold: false };
  }
  const got = normalizeText(warning.text);
  const want = normalizeText(CANONICAL_WARNING);
  // Word-for-word check, tolerant of whitespace/quote/case differences and of
  // tiny transcription noise (>= 0.97 similarity). The all-caps requirement is
  // enforced separately on the heading via the model's headingAllCaps flag.
  const textMatches = got === want || similarity(got, want) >= 0.97;
  return {
    present: true,
    textMatches,
    textSimilarity: Number(similarity(got, want).toFixed(3)),
    headingAllCaps: warning.headingAllCaps === true,
    appearsBold: warning.appearsBold === true,
    extractedText: warning.text,
  };
}

function requirementsFor(beverageType) {
  return REQUIRED_FIELDS[beverageType] || REQUIRED_FIELDS.distilled_spirits;
}

module.exports = {
  CANONICAL_WARNING,
  REQUIRED_FIELDS,
  FIELD_LABELS,
  evaluateWarning,
  requirementsFor,
};
