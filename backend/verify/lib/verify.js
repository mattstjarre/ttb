"use strict";

// Orchestrator: extract every image of an application -> merge fields across
// them (a value found on ANY label image counts — e.g. the warning on the back)
// -> compare (match + regulatory) -> escalate ambiguous mismatches -> assemble.
// Shared by the sync API handler and the batch worker.

const { extract } = require("./extract");
const { compareMatch, compareRegulatory, applyConfidence, sanitizeAlcohol } = require("./compare");
const { judgeEquivalence } = require("./escalate");
const { normalizeText } = require("./normalize");
const { isClassTypeOnly } = require("./rules");

function rollup(fields) {
  if (fields.some((f) => f.status === "fail")) return "fail";
  if (fields.some((f) => f.status === "warn")) return "warn";
  return "pass";
}

const CORE_FIELDS = ["brandName", "classType", "alcoholContent", "netContents", "producerName"];
const SCALAR_FIELDS = [...CORE_FIELDS, "importerName", "producerAddress", "importerAddress", "countryOfOrigin"];

function unreadableResult(started, model, message, extraction) {
  return {
    overall: "unreadable",
    unreadable: true,
    message,
    beverageType: null,
    imageCount: 0,
    fieldSources: {},
    imageQuality: extraction?.fields?.imageQuality || { legible: false, issues: ["unreadable"] },
    fields: [],
    dimensions: { match: [], regulatory: [] },
    extraction: extraction ? { fields: extraction.fields, model: extraction.model } : { fields: {}, model },
    escalations: [],
    usage: {
      extract: { model: extraction?.model || model, ...(extraction?.usage || { inputTokens: 0, outputTokens: 0 }), costUsd: extraction?.costUsd || 0 },
      escalation: { tokens: { inputTokens: 0, outputTokens: 0 }, costUsd: 0 },
      totalCostUsd: extraction?.costUsd || 0,
    },
    latencyMs: Date.now() - started,
  };
}

// Combine per-image extractions into one set of fields. For each field, keep the
// highest-confidence non-null reading; the warning is taken from whichever image
// actually shows it. Records which image each field came from (`sources`).
function mergeFields(fieldsList) {
  const merged = {};
  const sources = {};

  for (const key of SCALAR_FIELDS) {
    let best = null, bestConf = -1, bestIdx = -1;
    fieldsList.forEach((f, idx) => {
      const c = f?.[key];
      const conf = typeof c?.confidence === "number" ? c.confidence : 0.5;
      if (c && c.value != null && conf > bestConf) {
        best = c;
        bestConf = conf;
        bestIdx = idx;
      }
    });
    merged[key] = best || { value: null, confidence: 0 };
    if (bestIdx >= 0) sources[key] = bestIdx;
  }

  // Government warning: prefer an image where it is present, highest confidence.
  let w = null, wConf = -1, wIdx = -1;
  fieldsList.forEach((f, idx) => {
    const g = f?.governmentWarning;
    const conf = typeof g?.confidence === "number" ? g.confidence : 0.5;
    if (g && g.present && conf > wConf) {
      w = g;
      wConf = conf;
      wIdx = idx;
    }
  });
  merged.governmentWarning = w || fieldsList.map((f) => f?.governmentWarning).find(Boolean) || { present: false };
  if (wIdx >= 0) sources.governmentWarning = wIdx;

  // Misassignment guard: the model sometimes stuffs the class/type designation
  // into the brand slot — most often on a stylized label whose real brand it
  // couldn't read (e.g. "TEQUILA BLANCO" as the brand). Detect it when the brand
  // is exactly the class, or is purely class/type words with no distinctive
  // element (a number like "1800" counts as distinctive, so real brands survive).
  // Drop the bogus brand so it can't satisfy "brand present" while failing the
  // match; if it held the fuller class text, recover that as the class.
  const bn = merged.brandName?.value;
  if (bn) {
    const nbn = normalizeText(bn);
    const nct = merged.classType?.value ? normalizeText(merged.classType.value) : "";
    if (nbn === nct || isClassTypeOnly(bn)) {
      if (!nct || (nbn.includes(nct) && nbn !== nct)) {
        merged.classType = merged.brandName; // brand slot held the more complete class designation
      }
      merged.brandName = { value: null, confidence: 0 };
    }
  }

  merged.beverageTypeGuess = fieldsList.map((f) => f?.beverageTypeGuess).find((b) => b && b !== "unknown") || "unknown";

  const quals = fieldsList.map((f) => f?.imageQuality).filter(Boolean);
  merged.imageQuality = {
    legible: quals.length ? quals.some((q) => q.legible !== false) : true,
    issues: [...new Set(quals.flatMap((q) => q.issues || []))],
  };

  return { merged, sources };
}

/**
 * Verify an application from one or more label images.
 * @param {Array<{bytes:Buffer|Uint8Array, mimeType:string}>} images
 * @param {object} [application] expected values; omit for regulatory-only
 * @param {object} [opts] { escalate?: boolean, extractModel?: string }
 */
async function verifyApplication(images, application = null, opts = {}) {
  const escalateEnabled = opts.escalate !== false;
  const started = Date.now();

  // Extract all images in parallel — keeps latency ~single-image even for 2–3 labels.
  const extractions = await Promise.all(
    images.map(async (im) => {
      try {
        return await extract(im.bytes, im.mimeType, opts.extractModel);
      } catch {
        return null;
      }
    })
  );
  const ok = extractions.filter(Boolean);
  if (!ok.length) {
    return unreadableResult(
      started,
      opts.extractModel,
      "We couldn't read this label. Please upload a clearer image — good lighting, straight-on, with the whole label in frame."
    );
  }

  const { merged: fields, sources } = mergeFields(ok.map((e) => e.fields));

  // Drop a "volume mistaken for ABV" read before any comparison sees it, so a label
  // with no printed alcohol content reports "not on the label" rather than a bogus %.
  fields.alcoholContent = sanitizeAlcohol(fields.alcoholContent, fields.netContents);

  const readCount = CORE_FIELDS.filter((k) => fields?.[k]?.value).length;
  if (fields?.imageQuality?.legible === false && readCount === 0) {
    return unreadableResult(started, ok[0].model, "We couldn't read this label clearly. Please upload a sharper, well-lit image.", ok[0]);
  }

  const beverageType =
    application?.beverageType ||
    (fields.beverageTypeGuess && fields.beverageTypeGuess !== "unknown" ? fields.beverageTypeGuess : "distilled_spirits");

  let matchResults = compareMatch(fields, application);
  const regulatoryResults = compareRegulatory(fields, beverageType, application);

  const escalations = [];
  if (escalateEnabled) {
    for (let i = 0; i < matchResults.length; i++) {
      const r = matchResults[i];
      if (!r.needsJudgment) continue;
      try {
        const verdict = await judgeEquivalence(r.label, r.extracted, r.expected);
        escalations.push({ field: r.field, ...verdict });
        matchResults[i] = verdict.equivalent
          ? { ...r, status: "pass", reason: `Equivalent to "${r.expected}": ${verdict.reason}`, judged: true }
          : { ...r, status: "fail", reason: `Mismatch confirmed: ${verdict.reason}`, judged: true };
        delete matchResults[i].needsJudgment;
      } catch {
        matchResults[i] = { ...r, reason: `${r.reason} (judgment unavailable)`, judged: false };
      }
    }
  }

  matchResults = matchResults.map(applyConfidence);
  const allFields = [...matchResults, ...regulatoryResults];

  const extractCost = ok.reduce((s, e) => s + (e.costUsd || 0), 0);
  const extractTokens = ok.reduce(
    (a, e) => ({ inputTokens: a.inputTokens + (e.usage?.inputTokens || 0), outputTokens: a.outputTokens + (e.usage?.outputTokens || 0) }),
    { inputTokens: 0, outputTokens: 0 }
  );
  const escalationCost = escalations.reduce((s, e) => s + (e.costUsd || 0), 0);
  const escalationTokens = escalations.reduce(
    (s, e) => ({ inputTokens: s.inputTokens + (e.usage?.inputTokens || 0), outputTokens: s.outputTokens + (e.usage?.outputTokens || 0) }),
    { inputTokens: 0, outputTokens: 0 }
  );
  // Wall-clock the escalation calls added — so the UI can explain a >5s run as the
  // rare second-opinion path rather than generic slowness.
  const escalationMs = escalations.reduce((s, e) => s + (e.latencyMs || 0), 0);
  const model = ok[0].model;

  return {
    overall: rollup(allFields),
    beverageType,
    imageCount: images.length,
    fieldSources: sources,
    imageQuality: fields.imageQuality || { legible: true, issues: [] },
    fields: allFields,
    dimensions: { match: matchResults, regulatory: regulatoryResults },
    extraction: { fields, model },
    escalations,
    usage: {
      extract: { model, ...extractTokens, costUsd: extractCost },
      escalation: { tokens: escalationTokens, costUsd: escalationCost, latencyMs: escalationMs },
      totalCostUsd: extractCost + escalationCost,
    },
    latencyMs: Date.now() - started,
  };
}

// Single-image convenience wrapper (used by smoke/eval and the batch worker).
async function verify(imageBytes, mimeType, application = null, opts = {}) {
  return verifyApplication([{ bytes: imageBytes, mimeType }], application, opts);
}

module.exports = { verify, verifyApplication, mergeFields, rollup };
