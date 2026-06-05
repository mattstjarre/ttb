"use strict";

// Deterministic comparison — both verification dimensions:
//   match:      extracted label values vs. the supplied application values
//   regulatory: extracted label vs. fixed TTB rules (rules.js)
//
// No model is called here. Cases the code can't settle confidently (a mismatch
// that still looks like the same thing) are marked `needsJudgment` so verify.js
// can escalate just those to a model.

const { normalizeText, normalizedEqual, similarity } = require("./normalize");
const { evaluateWarning, requirementsFor, FIELD_LABELS, STANDARDS_OF_FILL_ML } = require("./rules");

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

// Guard against the model reading the net contents (a volume) as the alcohol
// content when no ABV is printed. Returns a cleaned alcohol field, nulled out when
// the value is clearly a container size, is the same as the extracted net contents,
// or parses to an implausible ABV. That way the result says "not on the label"
// instead of reporting a bogus percentage. A real strength (e.g. "151 Proof" -> 75.5%)
// is left alone because it carries a strength marker and stays in range.
function sanitizeAlcohol(alc, netContents) {
  if (!alc || alc.value == null) return alc || { value: null, confidence: 0 };
  const lc = String(alc.value).toLowerCase();
  const hasStrengthMarker = /%|\bproof\b|\balc\b|alcohol|abv/.test(lc);
  const hasVolumeUnit = /\d\s*(ml|cl|l|litre|liter|fl\.?\s*oz|fluid\s*ounce|oz)\b/.test(lc);
  const sameAsNet = netContents?.value != null && normalizedEqual(alc.value, netContents.value);
  const parsed = typeof alc.abv === "number" ? alc.abv : parseAbv(alc.value);
  const implausible = parsed != null && (parsed <= 0 || parsed > 100);
  if ((hasVolumeUnit && !hasStrengthMarker) || sameAsNet || implausible) {
    return { value: null, abv: null, proof: null, confidence: 0 };
  }
  return alc;
}

// Parse a net-contents string to milliliters so "0.75 L", "750 mL", "75 cL" and
// "12 FL OZ" all compare numerically. A bare number is assumed to be mL (the
// common case, e.g. "750").
function parseVolumeMl(str) {
  if (str == null) return null;
  const s = String(str).toLowerCase().replace(/,/g, "");
  const m = s.match(/(\d+(?:\.\d+)?)\s*(ml|milliliters?|millilitres?|cl|l|liters?|litres?|fl\.?\s*oz|fluid\s*ounces?|oz)\b/);
  if (m) {
    const n = parseFloat(m[1]);
    const u = m[2].replace(/[\s.]/g, "");
    if (u === "ml" || u.startsWith("millilit")) return n;
    if (u === "cl") return n * 10;
    if (u === "l" || u.startsWith("lit")) return n * 1000;
    if (u.startsWith("floz") || u.startsWith("fluidounce") || u === "oz") return n * 29.5735;
  }
  const bare = s.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  return bare ? parseFloat(bare[1]) : null;
}

// Country aliases (keys are normalizeText'd: lowercase, no accents).
const COUNTRY_ALIASES = {
  us: "united states", usa: "united states", "united states of america": "united states", america: "united states",
  uk: "united kingdom", "great britain": "united kingdom", britain: "united kingdom", england: "united kingdom", gb: "united kingdom",
  mx: "mexico", mex: "mexico",
  fr: "france", de: "germany", deutschland: "germany", it: "italy", italia: "italy",
  es: "spain", espana: "spain", jp: "japan", nippon: "japan", ca: "canada",
  au: "australia", nz: "new zealand", ar: "argentina", cl: "chile", pt: "portugal",
  nl: "netherlands", holland: "netherlands", ru: "russia", br: "brazil", ie: "ireland",
};

function canonicalCountry(str) {
  let s = normalizeText(str).replace(/^(product of|produced in|made in|distilled in|bottled in)\s+/i, "").trim();
  return COUNTRY_ALIASES[s] || s;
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
    } else if (key === "netContents") {
      results.push(judgeNetContents(extracted, expected, confidence));
    } else if (key === "countryOfOrigin") {
      results.push(judgeCountry(extracted, expected, confidence));
    } else if (key === "producerName") {
      results.push(judgeProducer(fields, expected, application.imported === true));
    } else if (key === "producerAddress") {
      results.push(judgeAddress(fields, expected, application.imported === true));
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

// Net contents compared by VOLUME (mL), so "0.75 L", "750ml" and "12 FL OZ"/
// "355 mL" match without exact-string formatting.
function judgeNetContents(extracted, expected, confidence) {
  const base = { field: "netContents", label: FIELD_LABELS.netContents, dimension: "match", extracted, expected, confidence };
  if (extracted == null) {
    return { ...base, status: "fail", reason: `Net contents expected "${expected}" but not found on label` };
  }
  const a = parseVolumeMl(extracted);
  const b = parseVolumeMl(expected);
  if (a != null && b != null) {
    if (Math.abs(a - b) <= Math.max(1, b * 0.02)) {
      return { ...base, status: "pass", reason: `Net contents matches (${Math.round(b)} mL)` };
    }
    return { ...base, status: "fail", reason: `${extracted} does not match application "${expected}"` };
  }
  return judgeField("netContents", extracted, expected, confidence);
}

// Country compared after alias normalization, so "MX"/"Mexico"/"Product of
// Mexico" all agree. Country is a soft field — a mismatch is flagged for review.
function judgeCountry(extracted, expected, confidence) {
  const base = { field: "countryOfOrigin", label: FIELD_LABELS.countryOfOrigin, dimension: "match", extracted, expected, confidence };
  if (extracted == null) {
    return { ...base, status: "warn", reason: `Country of origin "${expected}" claimed but not found on label — please verify` };
  }
  const a = canonicalCountry(extracted);
  const b = canonicalCountry(expected);
  if (a === b || (a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a)))) {
    return { ...base, status: "pass", reason: "Country of origin matches" };
  }
  return { ...base, status: "warn", reason: `Differs from claimed "${expected}" — please verify` };
}

// Producer is import-aware, using the importer/producer split from extraction.
// On an imported product the label carries BOTH the foreign producer and the U.S.
// importer; the responsible party the application claims is the importer, so we
// match against the extracted importer line (the producer is context). On a
// domestic product we match the producer as before.
function judgeProducer(fields, expected, imported) {
  const producer = extractedValue(fields, "producerName");
  const importer = extractedValue(fields, "importerName");

  if (!imported) {
    return judgeField("producerName", producer.value, expected, producer.confidence);
  }

  // Prefer the importer line; fall back to the producer line only if no importer
  // was read from the label.
  const source = importer.value != null ? importer : producer;
  const r = judgeField("producerName", source.value, expected, source.confidence);
  r.label = "Importer / responsible party";

  if (importer.value == null) {
    // No importer line read — we can't confirm the importer is on the label.
    r.status = r.status === "fail" ? "fail" : "warn";
    r.reason = producer.value
      ? `No U.S. importer line was read; the label names producer "${producer.value}". Confirm importer "${expected}" appears on the label.`
      : `No importer / responsible-party name was read from the label. Confirm "${expected}" appears.`;
  } else if (r.status === "warn") {
    r.reason = `Label importer "${importer.value}" differs from claimed "${expected}" — please verify.`;
  } else if (r.status === "pass" && producer.value && !normalizedEqual(producer.value, importer.value)) {
    r.reason = `Matches the U.S. importer on the label. (Label also names producer "${producer.value}".)`;
  }
  return r;
}

// Address is import-aware, mirroring judgeProducer. The claimed address means the
// PRODUCER's address on a domestic product but the U.S. IMPORTER's address on an
// imported one — different places on the label. We compare against the matching
// extracted address and label the result accordingly. Soft field: a mismatch is a
// review flag, not a rejection.
function judgeAddress(fields, expected, imported) {
  if (!imported) {
    const a = extractedValue(fields, "producerAddress");
    return judgeField("producerAddress", a.value, expected, a.confidence);
  }
  const impAddr = extractedValue(fields, "importerAddress");
  const impName = extractedValue(fields, "importerName");
  // Prefer a dedicated importer address; the importer NAME line usually embeds the
  // city/State too, so fall back to it before giving up.
  const source = impAddr.value != null ? impAddr : impName;
  const base = { field: "producerAddress", label: "Importer address", dimension: "match", extracted: source.value ?? null, expected, confidence: source.confidence };
  if (source.value == null) {
    return { ...base, status: "warn", reason: `No importer address was read from the label — confirm "${expected}" appears.` };
  }
  if (addressMatches(source.value, expected)) {
    return { ...base, status: "pass", reason: "Importer address matches" };
  }
  return { ...base, status: "warn", reason: `Differs from claimed "${expected}" — please verify` };
}

// City/State-tolerant address comparison: case- and punctuation-insensitive (so
// "New York, N.Y." == "New York, NY"), with containment counting (a fuller
// "Imported by …, New York, NY" line contains the claimed "New York, NY").
function addressMatches(a, b) {
  const clean = (s) => normalizeText(s).replace(/\./g, "").replace(/\s+/g, " ").trim();
  const na = clean(a);
  const nb = clean(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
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
  const importer = application?.imported === true;
  for (const key of reqs.required) {
    if (claimed.has(key)) continue;
    const { value } = extractedValue(fields, key);
    const label = key === "producerName" && importer ? "Importer / responsible party" : undefined;
    if (value == null) {
      results.push(reg(key, "fail", `Required element missing for ${beverageType.replace("_", " ")}`, null, label));
    } else {
      results.push(reg(key, "pass", "Present", value, label));
    }
  }
  for (const key of reqs.recommended || []) {
    if (claimed.has(key)) continue;
    const { value } = extractedValue(fields, key);
    if (value == null) {
      results.push(reg(key, "warn", `Usually required; verify whether an exception applies`, null));
    }
  }

  // Standard of fill (spirits/wine; malt beverages are exempt). This is independent
  // of the match dimension: it asks whether the LABEL's net contents is a legally
  // authorized container size, not whether it equals the application's claim. The
  // sizes have been partly deregulated, so a non-authorized size is a soft flag for
  // an agent (warn), not an automatic rejection.
  const fills = STANDARDS_OF_FILL_ML[beverageType];
  const ncVal = extractedValue(fields, "netContents").value;
  if (fills && ncVal != null) {
    const ml = parseVolumeMl(ncVal);
    if (ml == null) {
      results.push(reg("standardOfFill", "warn", `Couldn't read "${ncVal}" as a volume to check standards of fill`, ncVal, "Standard of fill"));
    } else if (fills.some((f) => Math.abs(f - ml) <= Math.max(1, f * 0.02))) {
      results.push(reg("standardOfFill", "pass", `${Math.round(ml)} mL is an authorized standard of fill`, ncVal, "Standard of fill"));
    } else {
      results.push(reg("standardOfFill", "warn", `${ncVal} is not a standard authorized fill size for ${beverageType.replace("_", " ")} — verify`, ncVal, "Standard of fill"));
    }
  }
  return results;
}

function reg(field, status, reason, extracted, label) {
  return { field, label: label || FIELD_LABELS[field] || field, dimension: "regulatory", status, reason, extracted };
}

module.exports = { compareMatch, compareRegulatory, applyConfidence, judgeField, parseAbv, parseVolumeMl, sanitizeAlcohol, canonicalCountry, ESCALATE_FLOOR, LOW_CONFIDENCE };
