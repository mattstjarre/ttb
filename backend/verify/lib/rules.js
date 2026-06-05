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

// Authorized standards of fill in mL (27 CFR 5.203 distilled spirits / 4.72 wine),
// reflecting the metric sizes including TTB's 2020 additions. Malt beverages are
// exempt (no entry). Used to flag a label bottled in a non-authorized size.
const STANDARDS_OF_FILL_ML = {
  distilled_spirits: [50, 100, 200, 375, 500, 700, 750, 900, 1000, 1750],
  wine: [50, 100, 187, 200, 250, 355, 375, 500, 750, 1000, 1500, 3000],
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

// Tokens that are class/type designation words (not distinctive brand words).
// Used to detect when the model stuffed a class designation into the brand slot
// (e.g. brand "TEQUILA BLANCO" on a stylized label whose real brand wasn't read).
const CLASS_TYPE_TOKENS = new Set([
  // spirits
  "whiskey", "whisky", "bourbon", "rye", "scotch", "tennessee", "irish", "canadian", "japanese",
  "single", "malt", "blended", "straight", "vodka", "gin", "london", "dry", "genever",
  "tequila", "blanco", "silver", "reposado", "anejo", "joven", "mezcal", "raicilla", "sotol",
  "rum", "white", "aged", "spiced", "dark", "gold", "overproof", "cachaca", "cachaça",
  "brandy", "cognac", "armagnac", "calvados", "grappa", "pisco", "eau", "vie",
  "liqueur", "cordial", "schnapps", "absinthe", "aquavit", "akvavit", "amaretto", "sambuca",
  "vermouth", "bitters", "apertif", "aperitif", "spirit", "spirits", "distilled",
  // wine
  "wine", "red", "rose", "rosé", "sparkling", "champagne", "cabernet", "sauvignon", "merlot",
  "pinot", "noir", "grigio", "gris", "blanc", "chardonnay", "zinfandel", "syrah", "shiraz",
  "malbec", "garnacha", "grenache", "riesling", "sangiovese", "tempranillo", "nebbiolo",
  "port", "sherry", "madeira", "moscato", "prosecco", "cava", "table", "dessert", "fortified",
  // beer / malt
  "beer", "ale", "lager", "ipa", "india", "pale", "stout", "porter", "pilsner", "pilsener",
  "amber", "wheat", "hefeweizen", "weizen", "sour", "saison", "dubbel", "tripel", "bock",
  "beverage", "brown", "blonde", "cream", "kolsch", "gose", "lambic", "hazy",
]);

// True when EVERY alphabetic token of `str` is a class/type word — i.e. the text
// is a class designation with no distinctive brand element. A numeric token
// (e.g. "1800", "100") counts as distinctive and makes this false.
function isClassTypeOnly(str) {
  if (!str) return false;
  const tokens = normalizeText(str).split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  let classTokens = 0;
  for (const t of tokens) {
    if (/\d/.test(t)) return false; // a number is a distinctive brand element
    if (t.length <= 1) continue; // ignore stray single letters / connectors
    if (CLASS_TYPE_TOKENS.has(t)) classTokens++;
    else return false; // a non-class word means it's a real brand
  }
  return classTokens > 0;
}

module.exports = {
  CANONICAL_WARNING,
  REQUIRED_FIELDS,
  STANDARDS_OF_FILL_ML,
  FIELD_LABELS,
  evaluateWarning,
  requirementsFor,
  isClassTypeOnly,
};
