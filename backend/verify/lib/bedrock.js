"use strict";

// Thin Bedrock wrapper over the Converse API — one call shape for both the Nova
// extractor and the Claude escalation judge. Tracks tokens + estimated cost so
// the UI and eval harness can surface spend.

const {
  BedrockRuntimeClient,
  ConverseCommand,
} = require("@aws-sdk/client-bedrock-runtime");

const REGION = process.env.BEDROCK_REGION || process.env.AWS_REGION || "us-east-1";
const client = new BedrockRuntimeClient({ region: REGION });

// USD per 1M tokens (input, output). Keyed by substring of the model id.
const PRICING = [
  { match: "nova-lite", in: 0.06, out: 0.24 },
  { match: "nova-micro", in: 0.035, out: 0.14 },
  { match: "nova-pro", in: 0.8, out: 3.2 },
  { match: "haiku", in: 1.0, out: 5.0 },
  { match: "sonnet", in: 3.0, out: 15.0 },
];

function priceFor(modelId) {
  return PRICING.find((p) => modelId.includes(p.match)) || { in: 0, out: 0 };
}

function estimateCost(modelId, usage) {
  const p = priceFor(modelId);
  const inTok = usage?.inputTokens || 0;
  const outTok = usage?.outputTokens || 0;
  return (inTok * p.in + outTok * p.out) / 1_000_000;
}

const IMAGE_FORMATS = { "image/png": "png", "image/jpeg": "jpeg", "image/jpg": "jpeg", "image/gif": "gif", "image/webp": "webp" };

function imageFormatFor(mimeType) {
  return IMAGE_FORMATS[(mimeType || "").toLowerCase()] || "png";
}

/**
 * Run a Converse call.
 * @param {object} opts
 * @param {string} opts.modelId
 * @param {string} [opts.system] system prompt
 * @param {Array}  opts.content user content blocks ({text} and/or {image})
 * @param {number} [opts.maxTokens]
 * @param {number} [opts.temperature]
 * @returns {Promise<{text:string, usage:object, costUsd:number, latencyMs:number}>}
 */
async function converse({ modelId, system, content, maxTokens = 1200, temperature = 0 }) {
  const started = Date.now();
  const res = await client.send(
    new ConverseCommand({
      modelId,
      ...(system ? { system: [{ text: system }] } : {}),
      messages: [{ role: "user", content }],
      inferenceConfig: { maxTokens, temperature },
    })
  );
  const text = (res.output?.message?.content || [])
    .map((b) => b.text)
    .filter(Boolean)
    .join("\n");
  const usage = res.usage || {};
  return {
    text,
    usage: { inputTokens: usage.inputTokens || 0, outputTokens: usage.outputTokens || 0 },
    costUsd: estimateCost(modelId, usage),
    latencyMs: Date.now() - started,
  };
}

// Models reliably return JSON but sometimes wrap it in prose or a ```json fence.
// Pull the first balanced JSON object out and parse it.
function parseJsonObject(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < candidate.length; i++) {
    if (candidate[i] === "{") depth++;
    else if (candidate[i] === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(candidate.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

module.exports = { converse, parseJsonObject, estimateCost, imageFormatFor, REGION };
