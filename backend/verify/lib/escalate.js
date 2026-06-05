"use strict";

// Escalation judge — used only for the rare match-dimension mismatch that still
// looks like the same thing (compare.js flagged it `needsJudgment`). A small,
// text-only Claude Haiku call decides semantic equivalence. This is where the
// genuine "STONE'S THROW judgment" that normalization can't settle gets handled.

const { converse, parseJsonObject } = require("./bedrock");

const ESCALATION_MODEL = process.env.ESCALATION_MODEL || "us.anthropic.claude-haiku-4-5-20251001-v1:0";

const SYSTEM = `You are a TTB label compliance reviewer applying common-sense judgment to whether
two values refer to the same thing. Minor differences in case, punctuation, abbreviation, word
order, or obvious typos are the SAME. Genuinely different products, brands, or numbers are NOT.`;

async function judgeEquivalence(fieldLabel, labelValue, applicationValue) {
  // Class/type designation has its own logic: the application's claim is acceptable
  // when it is a VALID designation for the same product — including a more generic
  // one — and a geographic appellation on the label is a separate element, not the
  // class/type. Without this, the judge treats "Red Wine" vs an appellation/varietal
  // as a contradiction (the Talma false-fail).
  const isClassType = /class|type/i.test(fieldLabel);
  const guidance = isClassType
    ? `

This is a CLASS/TYPE designation. The application's value is EQUIVALENT when it is a valid
designation for the same product, INCLUDING a more general one — e.g. "Red Wine" for a red grape
varietal, "Whisky" for "Single Malt Scotch Whisky", "Tequila" for "Tequila Blanco". A geographic
appellation or region of origin on the label (e.g. "Vino de la Tierra de Castilla", "Napa Valley",
"Rioja", "Vin de France") is NOT a class/type and does NOT contradict a generic class claim —
disregard it. Answer NOT equivalent only on a genuine category contradiction: a different color
(red vs white), a different kind of product (vodka vs gin, wine vs spirit), or a different grape/base.`
    : "";

  const prompt = `Field: ${fieldLabel}
Value printed on the label: "${labelValue}"
Value claimed in the application: "${applicationValue}"${guidance}

Do these refer to the same thing (or is the application's value a valid designation for the same product)? Respond with ONLY JSON:
{ "equivalent": boolean, "reason": "<one short sentence>" }`;

  const { text, usage, costUsd, latencyMs } = await converse({
    modelId: ESCALATION_MODEL,
    system: SYSTEM,
    content: [{ text: prompt }],
    maxTokens: 200,
    temperature: 0,
  });
  const parsed = parseJsonObject(text) || { equivalent: false, reason: "Could not determine" };
  return {
    equivalent: parsed.equivalent === true,
    reason: parsed.reason || "",
    model: ESCALATION_MODEL,
    usage,
    costUsd,
    latencyMs,
  };
}

module.exports = { judgeEquivalence, ESCALATION_MODEL };
