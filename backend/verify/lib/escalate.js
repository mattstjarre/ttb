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
  const prompt = `Field: ${fieldLabel}
Value printed on the label: "${labelValue}"
Value claimed in the application: "${applicationValue}"

Do these refer to the same thing? Respond with ONLY JSON:
{ "equivalent": boolean, "reason": "<one short sentence>" }`;

  const { text, usage, costUsd } = await converse({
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
  };
}

module.exports = { judgeEquivalence, ESCALATION_MODEL };
