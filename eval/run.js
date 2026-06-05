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
const { parseVolumeMl } = require("../backend/verify/lib/compare");
const { FIXTURES } = require("./labels");
const {
  perFieldAccuracy,
  confusionMatrix,
  classMetrics,
  binaryPR,
  calibration,
  escalationStats,
} = require("./score");
const { writeMarkdown } = require("./report");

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

// Score extracted fields against ground truth (only unambiguous fields). Each
// check carries the model's own confidence for that field so calibration can ask
// whether a stated confidence matches observed accuracy.
function scoreExtraction(fields, gt) {
  const checks = [];
  const add = (name, ok, conf) => checks.push({ name, ok: !!ok, conf: typeof conf === "number" ? conf : null });
  const wConf = fields?.governmentWarning?.confidence;
  if (gt.brandName != null) add("brandName", normalizedEqual(fields?.brandName?.value, gt.brandName), fields?.brandName?.confidence);
  if (gt.classType != null) add("classType", normalizedEqual(fields?.classType?.value, gt.classType), fields?.classType?.confidence);
  if (gt.abv !== undefined) {
    // gt.abv === null means the label has NO ABV printed; the model must report
    // null (not hallucinate a value).
    const exAbv = fields?.alcoholContent?.abv;
    add("abv", gt.abv === null ? exAbv == null : Number(exAbv) === gt.abv, fields?.alcoholContent?.confidence);
  }
  if (gt.netContents != null) {
    // Compare by VOLUME, the way the pipeline does (judgeNetContents) — "750mL",
    // "750 mL" and "0.75 L" are the same reading. A strict string match here would
    // score correct extractions as misses on trivial spacing/format differences.
    const exMl = parseVolumeMl(fields?.netContents?.value);
    const gtMl = parseVolumeMl(gt.netContents);
    const ok = exMl != null && gtMl != null ? Math.abs(exMl - gtMl) <= Math.max(1, gtMl * 0.02) : normalizedEqual(fields?.netContents?.value, gt.netContents);
    add("netContents", ok, fields?.netContents?.confidence);
  }
  if (gt.warningPresent != null) add("warningPresent", Boolean(fields?.governmentWarning?.present) === gt.warningPresent, wConf);
  if (gt.warningHeadingAllCaps != null)
    add("headingAllCaps", Boolean(fields?.governmentWarning?.headingAllCaps) === gt.warningHeadingAllCaps, wConf);
  // The bold judgment is the least-verifiable, highest-stakes flag (a small VLM's
  // weakest spot, and the keystone of the warning-format rule). Synthetic SVG can't
  // stress it; real photos can — so it is scored only when ground truth asserts it.
  if (gt.warningAppearsBold != null)
    add("appearsBold", Boolean(fields?.governmentWarning?.appearsBold) === gt.warningAppearsBold, wConf);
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
  const checkSets = [];
  const verdictPairs = [];
  const warningSamples = [];
  const calibrationSamples = [];
  const escalationRows = [];

  for (const fx of fixtures) {
    const result = await verify(pngs[fx.name], "image/png", fx.application, { extractModel: modelId });
    const fields = result.extraction.fields;
    const ex = scoreExtraction(fields, fx.groundTruth);
    const verdictOk = result.overall === fx.expect.overall;
    const escalated = (result.escalations?.length || 0) > 0;
    fieldCorrect += ex.correct;
    fieldTotal += ex.total;
    if (verdictOk) verdictHits++;
    cost += result.usage.totalCostUsd;
    latency += result.latencyMs;

    checkSets.push(ex.checks);
    verdictPairs.push({ expected: fx.expect.overall, got: result.overall });
    if (fx.groundTruth.warningPresent != null) {
      warningSamples.push({ predicted: Boolean(fields?.governmentWarning?.present), actual: fx.groundTruth.warningPresent });
    }
    for (const c of ex.checks) if (c.conf != null) calibrationSamples.push({ confidence: c.conf, correct: c.ok });
    escalationRows.push({ escalated, verdictOk });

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

  const confusion = confusionMatrix(verdictPairs);
  const analytics = {
    perField: perFieldAccuracy(checkSets),
    verdict: { confusion, classMetrics: classMetrics(confusion.matrix) },
    warning: binaryPR(warningSamples),
    calibration: calibration(calibrationSamples),
    escalation: escalationStats(escalationRows),
  };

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
    analytics,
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

function printAnalytics(a) {
  // Per-field extraction accuracy
  console.log(`\n  ${C.b}Per-field extraction accuracy${C.reset}`);
  for (const [field, s] of Object.entries(a.perField)) {
    if (field === "__overall") continue;
    console.log(`    ${field.padEnd(16)} ${pct(s.correct, s.total).padStart(7)}  ${C.dim}(${s.correct}/${s.total})${C.reset}`);
  }

  // Verdict confusion matrix
  const { confusion, classMetrics: cm } = a.verdict;
  const cls = confusion.classes;
  console.log(`\n  ${C.b}Verdict confusion${C.reset} ${C.dim}(rows = expected, cols = predicted)${C.reset}`);
  console.log(`    ${"".padEnd(8)}${cls.map((c) => c.padStart(6)).join("")}`);
  for (const e of cls) {
    console.log(`    ${e.padEnd(8)}${cls.map((g) => String(confusion.matrix[e][g]).padStart(6)).join("")}`);
  }
  console.log(`    ${C.dim}macro-F1 ${cm.macroF1 != null ? cm.macroF1.toFixed(3) : "n/a"}${C.reset}`);

  // Warning detection
  const w = a.warning;
  console.log(
    `\n  ${C.b}Gov-warning detection${C.reset}  precision ${fmt(w.precision)}  recall ${fmt(w.recall)}  F1 ${fmt(w.f1)}  ${C.dim}(tp${w.tp} fp${w.fp} fn${w.fn} tn${w.tn})${C.reset}`
  );

  // Calibration
  const cal = a.calibration;
  console.log(`\n  ${C.b}Confidence calibration${C.reset}  ECE ${cal.ece.toFixed(3)}  ${C.dim}(n=${cal.n}; lower is better)${C.reset}`);
  for (const b of cal.bins) {
    if (!b.n) continue;
    console.log(
      `    conf ${b.lo.toFixed(1)}–${b.hi.toFixed(1)}  n=${String(b.n).padStart(3)}  avg-conf ${b.avgConfidence.toFixed(2)}  acc ${b.accuracy.toFixed(2)}`
    );
  }

  // Escalation
  const e = a.escalation;
  console.log(
    `\n  ${C.b}Escalation${C.reset}  fired ${e.fired}/${e.total}  judgment-accuracy ${fmt(e.judgmentAccuracy)}  resolved-in-code ${e.resolvedInCode != null ? (100 * e.resolvedInCode).toFixed(0) + "%" : "n/a"}`
  );
}

const fmt = (x) => (x == null ? "n/a" : x.toFixed(3));

// Real-photo mode. If a `labels.json` is present in the directory it is treated as
// hand-labeled ground truth and the run is SCORED exactly like the synthetic set
// (per-field accuracy, verdict, calibration). Without it, the run is qualitative —
// verdict + flags only — which is the honest default for unlabeled photos.
//
// labels.json shape:  { "front.jpg": { groundTruth: {...}, application: {...}|null,
//                                       expect: { overall: "pass"|"warn"|"fail" } }, ... }
async function runDir(dir, modelId) {
  const files = fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  if (!files.length) {
    console.log(`No images found in ${dir}`);
    return;
  }

  const labelsPath = path.join(dir, "labels.json");
  const labels = fs.existsSync(labelsPath) ? JSON.parse(fs.readFileSync(labelsPath, "utf8")) : null;

  if (!labels) {
    console.log(`\n${C.b}Real images${C.reset} (${files.length}) from ${dir} — verdict only, no ground truth`);
    console.log(`${C.dim}  (drop a labels.json beside the images to score per-field accuracy)${C.reset}\n`);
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
    return;
  }

  // Scored real-photo run — reuse the synthetic-set machinery by faking pngs.
  const labeled = files.filter((f) => labels[f]);
  console.log(`\n${C.b}Real images (scored)${C.reset} — ${labeled.length}/${files.length} hand-labeled in ${dir}\n`);
  // Normalize each real photo to PNG, downscaled to a 1024px max edge — the exact
  // transform the production client applies (frontend/app/lib/image.ts) before
  // upload, so the eval reads what the deployed app actually sends to the model.
  const pngs = {};
  for (const f of labeled) {
    pngs[f] = await sharp(fs.readFileSync(path.join(dir, f)))
      .rotate() // honor EXIF orientation, like a browser would
      .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
  }
  const fixtures = labeled.map((f) => {
    const e = labels[f];
    return { name: f, tests: e.tests || "real photo", groundTruth: e.groundTruth || {}, application: e.application || null, expect: e.expect || { overall: null }, ...(e.escalate ? { escalate: e.escalate } : {}) };
  });
  const summary = await evalModel(modelId, fixtures, pngs);
  printRun(summary);
  printAnalytics(summary.analytics);
  fs.writeFileSync(path.join(OUT, "eval-report-real.json"), JSON.stringify(summary, null, 2));
  writeMarkdown(path.join(OUT, "eval-report-real.md"), { single: summary, fixtures: fixtures.length });
  console.log(`\n${C.dim}Scored real-photo report -> eval/output/eval-report-real.md${C.reset}`);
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
    printAnalytics(nova.analytics);
    const haiku = await evalModel(HAIKU, fixtures, pngs);
    console.log(`\n${C.b}Claude Haiku${C.reset}`);
    printRun(haiku);
    printAnalytics(haiku.analytics);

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
    writeMarkdown(path.join(OUT, "eval-report.md"), { nova, haiku, fixtures: fixtures.length });
  } else {
    const modelId = opt("--model", NOVA);
    console.log(`\n${C.b}EVAL${C.reset} — ${modelId} on ${fixtures.length} synthetic labels\n`);
    const summary = await evalModel(modelId, fixtures, pngs);
    printRun(summary);
    printAnalytics(summary.analytics);
    fs.writeFileSync(path.join(OUT, "eval-report.json"), JSON.stringify(summary, null, 2));
    writeMarkdown(path.join(OUT, "eval-report.md"), { single: summary, fixtures: fixtures.length });
  }
  console.log(`\n${C.dim}Reports written to eval/output/eval-report.json + eval-report.md${C.reset}`);
}

main().catch((err) => {
  console.error("\nEVAL FAILED:", err.message);
  if (err.raw) console.error("raw:", err.raw.slice(0, 400));
  process.exit(1);
});
