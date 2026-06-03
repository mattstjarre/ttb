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

  const extraction = await extract(imageBytes, mimeType, opts.extractModel);
  const fields = extraction.fields;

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
