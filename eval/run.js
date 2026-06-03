"use strict";

// Eval harness for the verification pipeline.
//
//   node eval/run.js                 # score the synthetic set on the default extractor (Nova Lite)
//   node eval/run.js --bakeoff       # compare Nova Lite vs Claude Haiku on the synthetic set
//   node eval/run.js --limit 3       # cap number of fixtures (keeps Bedrock spend down)
//   node eval/run.js --dir <path>    # run on real images in a folder (no ground truth; verdict only)
//
// Scores two things against ground truth: field extraction accuracy, and whether
// the overall verdict matches the expected pass/fail. Writes a JSON report to
// eval/output/eval-report.json. Requires AWS Bedrock access.

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { verify } = require("../backend/verify/lib/verify");
const { normalizedEqual } = require("../backend/verify/lib/normalize");
const { FIXTURES } = require("./labels");

const OUT = path.join(__dirname, "output");
const NOVA = "us.amazon.nova-lite-v1:0";
const HAIKU = "us.anthropic.claude-haiku-4-5-20251001-v1:0";

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f, d) => {
  const i = argv.indexOf(f);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};

const C = { pass: "\x1b[32m", warn: "\x1b[33m", fail: "\x1b[31m", dim: "\x1b[90m", b: "\x1b[1m", reset: "\x1b[0m" };
const tag = (s) => `${C[s] || ""}${s.toUpperCase()}${C.reset}`;
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "n/a");

// Score extracted fields against ground truth (only unambiguous fields).
function scoreExtraction(fields, gt) {
  const checks = [];
  const add = (name, ok) => checks.push({ name, ok: !!ok });
  if (gt.brandName != null) add("brandName", normalizedEqual(fields?.brandName?.value, gt.brandName));
  if (gt.classType != null) add("classType", normalizedEqual(fields?.classType?.value, gt.classType));
  if (gt.abv !== undefined) {
    // gt.abv === null means the label has NO ABV printed; the model must report
    // null (not hallucinate a value).
    const exAbv = fields?.alcoholContent?.abv;
    add("abv", gt.abv === null ? exAbv == null : Number(exAbv) === gt.abv);
  }
  if (gt.netContents != null) add("netContents", normalizedEqual(fields?.netContents?.value, gt.netContents));
  if (gt.warningPresent != null) add("warningPresent", Boolean(fields?.governmentWarning?.present) === gt.warningPresent);
  if (gt.warningHeadingAllCaps != null)
    add("headingAllCaps", Boolean(fields?.governmentWarning?.headingAllCaps) === gt.warningHeadingAllCaps);
  return { correct: checks.filter((c) => c.ok).length, total: checks.length, checks };
}

async function renderFixtures(fixtures) {
  const pngs = {};
  for (const fx of fixtures) pngs[fx.name] = await sharp(Buffer.from(fx.svg)).png().toBuffer();
  return pngs;
}

async function evalModel(modelId, fixtures, pngs) {
  let fieldCorrect = 0,
    fieldTotal = 0,
    verdictHits = 0,
    cost = 0,
    latency = 0;
  const rows = [];
  for (const fx of fixtures) {
    const result = await verify(pngs[fx.name], "image/png", fx.application, { extractModel: modelId });
    const ex = scoreExtraction(result.extraction.fields, fx.groundTruth);
    const verdictOk = result.overall === fx.expect.overall;
    fieldCorrect += ex.correct;
    fieldTotal += ex.total;
    if (verdictOk) verdictHits++;
    cost += result.usage.totalCostUsd;
    latency += result.latencyMs;
    rows.push({
      name: fx.name,
      expected: fx.expect.overall,
      got: result.overall,
      verdictOk,
      extraction: ex,
      escalations: result.escalations?.length || 0,
      latencyMs: result.latencyMs,
      costUsd: result.usage.totalCostUsd,
      tests: fx.tests,
    });
  }
  return {
    model: modelId,
    rows,
    fieldCorrect,
    fieldTotal,
    verdictHits,
    n: fixtures.length,
    avgLatency: latency / fixtures.length,
    avgCost: cost / fixtures.length,
    totalCost: cost,
  };
}

function printRun(summary) {
  for (const r of summary.rows) {
    const mark = r.verdictOk ? `${C.pass}✓${C.reset}` : `${C.fail}✗${C.reset}`;
    const exMark = r.extraction.checks
      .map((c) => (c.ok ? `${C.dim}${c.name}${C.reset}` : `${C.fail}${c.name}${C.reset}`))
      .join(" ");
    console.log(
      `  ${mark} ${r.name.padEnd(20)} expect ${tag(r.expected)} got ${tag(r.got)}  ${C.dim}[${r.extraction.correct}/${r.extraction.total} fields, ${r.latencyMs}ms]${C.reset}`
    );
    console.log(`      ${C.dim}${r.tests}${C.reset}`);
    console.log(`      ${exMark}`);
  }
  console.log(
    `\n  ${C.b}Verdict accuracy:${C.reset} ${summary.verdictHits}/${summary.n} (${pct(summary.verdictHits, summary.n)})` +
      `   ${C.b}Field extraction:${C.reset} ${summary.fieldCorrect}/${summary.fieldTotal} (${pct(summary.fieldCorrect, summary.fieldTotal)})`
  );
  console.log(
    `  ${C.b}Avg latency:${C.reset} ${(summary.avgLatency / 1000).toFixed(2)}s   ${C.b}Avg cost:${C.reset} $${summary.avgCost.toFixed(5)}   ${C.b}Total:${C.reset} $${summary.totalCost.toFixed(5)}`
  );
}

async function runDir(dir, modelId) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  if (!files.length) {
    console.log(`No images found in ${dir}`);
    return;
  }
  console.log(`\n${C.b}Real images${C.reset} (${files.length}) from ${dir} — verdict only, no ground truth\n`);
  let cost = 0;
  for (const f of files) {
    const bytes = fs.readFileSync(path.join(dir, f));
    const mime = f.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
    try {
      const result = await verify(bytes, mime, null, { extractModel: modelId });
      cost += result.usage.totalCostUsd;
      const flags = result.fields.filter((x) => x.status !== "pass").map((x) => x.label);
      console.log(`  ${tag(result.overall)}  ${f}  ${C.dim}${flags.length ? flags.join(", ") : "no issues"} [${result.latencyMs}ms]${C.reset}`);
    } catch (e) {
      console.log(`  ${C.fail}ERROR${C.reset} ${f}: ${e.message}`);
    }
  }
  console.log(`\n  Total cost: $${cost.toFixed(5)}`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const limit = parseInt(opt("--limit", "0"), 10);
  const dir = opt("--dir", null);

  if (dir) {
    await runDir(dir, opt("--model", NOVA));
    return;
  }

  const fixtures = limit > 0 ? FIXTURES.slice(0, limit) : FIXTURES;
  const pngs = await renderFixtures(fixtures);

  if (flag("--bakeoff")) {
    console.log(`\n${C.b}MODEL BAKE-OFF${C.reset} — Nova Lite vs Claude Haiku on ${fixtures.length} labels\n`);
    const nova = await evalModel(NOVA, fixtures, pngs);
    console.log(`${C.b}Nova Lite${C.reset}`);
    printRun(nova);
    const haiku = await evalModel(HAIKU, fixtures, pngs);
    console.log(`\n${C.b}Claude Haiku${C.reset}`);
    printRun(haiku);

    console.log(`\n${C.b}Comparison${C.reset}`);
    console.log(`  ${"".padEnd(14)} ${"verdict".padEnd(10)} ${"fields".padEnd(10)} ${"avg cost".padEnd(11)} avg latency`);
    for (const s of [nova, haiku]) {
      const label = s.model.includes("nova") ? "Nova Lite" : "Claude Haiku";
      console.log(
        `  ${label.padEnd(14)} ${pct(s.verdictHits, s.n).padEnd(10)} ${pct(s.fieldCorrect, s.fieldTotal).padEnd(10)} $${s.avgCost.toFixed(5).padEnd(10)} ${(s.avgLatency / 1000).toFixed(2)}s`
      );
    }
    const costX = (haiku.avgCost / nova.avgCost).toFixed(0);
    console.log(`\n  ${C.dim}Haiku costs ~${costX}x more per label. Use Nova Lite by default; escalate only when needed.${C.reset}`);
    fs.writeFileSync(path.join(OUT, "eval-report.json"), JSON.stringify({ nova, haiku }, null, 2));
  } else {
    const modelId = opt("--model", NOVA);
    console.log(`\n${C.b}EVAL${C.reset} — ${modelId} on ${fixtures.length} synthetic labels\n`);
    const summary = await evalModel(modelId, fixtures, pngs);
    printRun(summary);
    fs.writeFileSync(path.join(OUT, "eval-report.json"), JSON.stringify(summary, null, 2));
  }
  console.log(`\n${C.dim}Report written to eval/output/eval-report.json${C.reset}`);
}

main().catch((err) => {
  console.error("\nEVAL FAILED:", err.message);
  if (err.raw) console.error("raw:", err.raw.slice(0, 400));
  process.exit(1);
});
