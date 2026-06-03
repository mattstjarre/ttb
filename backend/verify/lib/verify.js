"use strict";

// Orchestrator: extract -> compare (match + regulatory) -> escalate ambiguous
// mismatches -> assemble the per-field result. This is the single entry point
// shared by the sync API handler and the batch worker.

const { extract } = require("./extract");
const { compareMatch, compareRegulatory, applyConfidence } = require("./compare");
const { judgeEquivalence } = require("./escalate");

function rollup(fields) {
  if (fields.some((f) => f.status === "fail")) return "fail";
  if (fields.some((f) => f.status === "warn")) return "warn";
  return "pass";
}

const CORE_FIELDS = ["brandName", "classType", "alcoholContent", "netContents", "producerName"];

// A friendly result when the image can't be read (extraction failed, or the
// model itself reports it couldn't make out the label) — instead of a 500.
function unreadableResult(started, model, message, extraction) {
  return {
    overall: "unreadable",
    unreadable: true,
    message,
    beverageType: null,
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

/**
 * Verify a single label.
 * @param {Buffer|Uint8Array} imageBytes
 * @param {string} mimeType
 * @param {object} [application] expected values; omit for regulatory-only
 * @param {object} [opts] { escalate: boolean }
 */
async function verify(imageBytes, mimeType, application = null, opts = {}) {
  const escalateEnabled = opts.escalate !== false;
  const started = Date.now();

  let extraction;
  try {
    extraction = await extract(imageBytes, mimeType, opts.extractModel);
  } catch {
    // Extraction returned nothing parseable — almost always an unreadable image.
    return unreadableResult(
      started,
      opts.extractModel,
      "We couldn't read this label. Please upload a clearer image — good lighting, straight-on, with the whole label in frame."
    );
  }
  const fields = extraction.fields;

  // The model itself flags the image as illegible and read essentially nothing.
  const readCount = CORE_FIELDS.filter((k) => fields?.[k]?.value).length;
  if (fields?.imageQuality?.legible === false && readCount === 0) {
    return unreadableResult(
      started,
      extraction.model,
      "We couldn't read this label clearly. Please upload a sharper, well-lit image.",
      extraction
    );
  }

  const beverageType =
    application?.beverageType ||
    (fields.beverageTypeGuess && fields.beverageTypeGuess !== "unknown"
      ? fields.beverageTypeGuess
      : "distilled_spirits");

  let matchResults = compareMatch(fields, application);
  const regulatoryResults = compareRegulatory(fields, beverageType);

  // Escalate only the few mismatches that look plausibly equivalent.
  const escalations = [];
  if (escalateEnabled) {
    for (let i = 0; i < matchResults.length; i++) {
      const r = matchResults[i];
      if (!r.needsJudgment) continue;
      try {
        const verdict = await judgeEquivalence(r.label, r.extracted, r.expected);
        escalations.push({ field: r.field, ...verdict });
        // Honor the "obviously the same thing" judgment (Dave's point): a
        // confirmed-equivalent value is a pass, not a flag — just annotated.
        matchResults[i] = verdict.equivalent
          ? { ...r, status: "pass", reason: `Equivalent to "${r.expected}": ${verdict.reason}`, judged: true }
          : { ...r, status: "fail", reason: `Mismatch confirmed: ${verdict.reason}`, judged: true };
        delete matchResults[i].needsJudgment;
      } catch (err) {
        // If the judge call fails, keep the conservative "fail" from compare.
        matchResults[i] = { ...r, reason: `${r.reason} (judgment unavailable)`, judged: false };
      }
    }
  }

  matchResults = matchResults.map(applyConfidence);

  const allFields = [...matchResults, ...regulatoryResults];

  // Cost / usage across extraction + any escalations.
  const escalationCost = escalations.reduce((s, e) => s + (e.costUsd || 0), 0);
  const escalationTokens = escalations.reduce(
    (s, e) => ({ inputTokens: s.inputTokens + (e.usage?.inputTokens || 0), outputTokens: s.outputTokens + (e.usage?.outputTokens || 0) }),
    { inputTokens: 0, outputTokens: 0 }
  );

  return {
    overall: rollup(allFields),
    beverageType,
    imageQuality: fields.imageQuality || { legible: true, issues: [] },
    fields: allFields,
    dimensions: {
      match: matchResults,
      regulatory: regulatoryResults,
    },
    extraction: { fields, model: extraction.model },
    escalations,
    usage: {
      extract: { model: extraction.model, ...extraction.usage, costUsd: extraction.costUsd },
      escalation: { tokens: escalationTokens, costUsd: escalationCost },
      totalCostUsd: extraction.costUsd + escalationCost,
    },
    latencyMs: Date.now() - started,
  };
}

module.exports = { verify, rollup };
