"use strict";

// Renders the eval analytics to a Markdown report (eval/output/eval-report.md,
// gitignored). The committed docs/evaluation.md narrates a representative run; this
// file is the regenerable, machine-written artifact behind it.

const fs = require("fs");

const f3 = (x) => (x == null ? "n/a" : Number(x).toFixed(3));
const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "n/a");

function modelLabel(modelId) {
  if (!modelId) return "model";
  if (modelId.includes("nova")) return "Nova Lite";
  if (modelId.includes("haiku") || modelId.includes("claude")) return "Claude Haiku";
  return modelId;
}

function sectionFor(summary) {
  const a = summary.analytics;
  const L = [];
  L.push(`### ${modelLabel(summary.model)}`);
  L.push("");
  L.push(
    `- **Verdict accuracy:** ${pct(summary.verdictHits, summary.n)} (${summary.verdictHits}/${summary.n})`
  );
  L.push(`- **Field extraction:** ${pct(summary.fieldCorrect, summary.fieldTotal)} (${summary.fieldCorrect}/${summary.fieldTotal})`);
  L.push(`- **Avg latency:** ${(summary.avgLatency / 1000).toFixed(2)}s · **Avg cost:** $${summary.avgCost.toFixed(5)} / label`);
  L.push("");

  // Per-field accuracy
  L.push("**Per-field extraction accuracy**");
  L.push("");
  L.push("| Field | Accuracy | n |");
  L.push("|---|---|---|");
  for (const [field, s] of Object.entries(a.perField)) {
    if (field === "__overall") continue;
    L.push(`| ${field} | ${pct(s.correct, s.total)} | ${s.correct}/${s.total} |`);
  }
  L.push("");

  // Verdict confusion + per-class metrics
  const { confusion, classMetrics } = a.verdict;
  const cls = confusion.classes;
  L.push("**Verdict confusion matrix** (rows = expected, columns = predicted)");
  L.push("");
  L.push(`| expected ⧵ predicted | ${cls.join(" | ")} |`);
  L.push(`|${" --- |".repeat(cls.length + 1)}`);
  for (const e of cls) {
    L.push(`| **${e}** | ${cls.map((g) => confusion.matrix[e][g]).join(" | ")} |`);
  }
  L.push("");
  L.push("| Class | Precision | Recall | F1 |");
  L.push("|---|---|---|---|");
  for (const c of cls) {
    const m = classMetrics[c];
    L.push(`| ${c} | ${f3(m.precision)} | ${f3(m.recall)} | ${f3(m.f1)} |`);
  }
  L.push(`| **macro-F1** | | | ${f3(classMetrics.macroF1)} |`);
  L.push("");

  // Warning detection
  const w = a.warning;
  L.push("**Government-Warning detection** (binary)");
  L.push("");
  L.push(`Precision ${f3(w.precision)} · Recall ${f3(w.recall)} · F1 ${f3(w.f1)} · (tp ${w.tp}, fp ${w.fp}, fn ${w.fn}, tn ${w.tn})`);
  L.push("");

  // Calibration
  const cal = a.calibration;
  L.push(`**Confidence calibration** — ECE ${cal.ece.toFixed(3)} (n=${cal.n}; lower is better)`);
  L.push("");
  L.push("| Confidence bin | n | Mean confidence | Empirical accuracy |");
  L.push("|---|---|---|---|");
  for (const b of cal.bins) {
    if (!b.n) continue;
    L.push(`| ${b.lo.toFixed(1)}–${b.hi.toFixed(1)} | ${b.n} | ${b.avgConfidence.toFixed(2)} | ${b.accuracy.toFixed(2)} |`);
  }
  L.push("");

  // Escalation
  const e = a.escalation;
  L.push("**Escalation correctness** (cheap → smart hand-off)");
  L.push("");
  L.push(
    `Fired on ${e.fired}/${e.total} labels · judgment accuracy when fired ${f3(e.judgmentAccuracy)} · ` +
      `${e.resolvedInCode != null ? (100 * e.resolvedInCode).toFixed(0) : "n/a"}% of labels resolved in deterministic code (no model call)`
  );
  L.push("");
  return L.join("\n");
}

function writeMarkdown(outPath, data) {
  const L = [];
  L.push("# Eval report (generated)");
  L.push("");
  L.push(`_Generated ${new Date().toISOString()} · ${data.fixtures} synthetic fixtures._`);
  L.push("");
  if (data.single) {
    L.push(sectionFor(data.single));
  } else {
    L.push(sectionFor(data.nova));
    L.push("---");
    L.push("");
    L.push(sectionFor(data.haiku));
    L.push("---");
    L.push("");
    const costX = data.nova.avgCost ? (data.haiku.avgCost / data.nova.avgCost).toFixed(0) : "n/a";
    L.push(`**Bake-off takeaway:** Claude Haiku costs ~${costX}× more per label than Nova Lite. ` +
      `Nova Lite is the default extractor; Haiku is held in reserve for genuinely ambiguous matches.`);
    L.push("");
  }
  fs.writeFileSync(outPath, L.join("\n"));
}

module.exports = { writeMarkdown, sectionFor };
