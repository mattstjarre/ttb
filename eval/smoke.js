"use strict";

// Minimal smoke test: render 2 synthetic labels, run the full verify() pipeline
// against each, and print results. Deliberately tiny — a couple of Bedrock
// calls — to confirm the pipeline works end to end without burning spend.
//
//   node eval/smoke.js
//
// Requires AWS credentials with Bedrock access to Nova Lite + Haiku in us-east-1.

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { verify } = require("../backend/verify/lib/verify");
const { FIXTURES } = require("./labels");

const OUT = path.join(__dirname, "output");

const COLORS = { pass: "\x1b[32m", warn: "\x1b[33m", fail: "\x1b[31m", reset: "\x1b[0m" };
const tag = (s) => `${COLORS[s] || ""}${s.toUpperCase()}${COLORS.reset}`;

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  let totalCost = 0;

  for (const fx of FIXTURES) {
    const png = await sharp(Buffer.from(fx.svg)).png().resize(800, 1100, { fit: "inside" }).toBuffer();
    fs.writeFileSync(path.join(OUT, `${fx.name}.png`), png);

    console.log(`\n${"=".repeat(70)}\n${fx.name}  (expected ${fx.expectCompliant ? "compliant" : "NON-compliant"})`);
    const t0 = Date.now();
    const result = await verify(png, "image/png", fx.application);
    const ms = Date.now() - t0;

    console.log(`overall: ${tag(result.overall)}   latency: ${ms}ms   cost: $${result.usage.totalCostUsd.toFixed(5)}`);
    totalCost += result.usage.totalCostUsd;

    for (const f of result.fields) {
      const extra = f.expected ? `  (expected: ${f.expected})` : "";
      console.log(`  [${tag(f.status)}] ${f.dimension.padEnd(10)} ${f.label}: ${f.reason}${extra}`);
    }
    if (result.escalations.length) {
      console.log(`  escalations: ${result.escalations.map((e) => `${e.field}=${e.equivalent}`).join(", ")}`);
    }
  }

  console.log(`\n${"=".repeat(70)}\nTOTAL Bedrock cost for this run: $${totalCost.toFixed(5)}`);
}

run().catch((err) => {
  console.error("\nSMOKE TEST FAILED:", err.message);
  if (err.raw) console.error("raw model output:", err.raw.slice(0, 500));
  process.exit(1);
});
