// Run the real-photo labels (frontend/public/samples/real/) through the pipeline
// and report how it did — a qualitative spot-check on imperfect images (glare,
// angle, curved glass, decorative fonts). No hard-asserted verdicts.
//   node scripts/test-real.mjs
import fs from "node:fs";
import verifyMod from "../backend/verify/lib/verify.js";
import { REAL } from "./samples-data.mjs";

const { verifyApplication } = verifyMod;
const DIR = "frontend/public/samples/real";
const C = { pass: "\x1b[32m", warn: "\x1b[33m", fail: "\x1b[31m", unreadable: "\x1b[35m", dim: "\x1b[90m", reset: "\x1b[0m" };
const tag = (s) => `${C[s] || ""}${(s || "?").toUpperCase()}${C.reset}`;

let ran = 0;
let cost = 0;
for (const r of REAL) {
  const path = `${DIR}/${r.file}`;
  if (!fs.existsSync(path)) {
    console.log(`  ${C.dim}skip ${r.id} — ${r.file} not found${C.reset}`);
    continue;
  }
  ran++;
  const bytes = fs.readFileSync(path);
  const mimeType = /\.png$/i.test(r.file) ? "image/png" : "image/jpeg";
  const res = await verifyApplication([{ bytes, mimeType }], r.application);
  cost += res.usage?.totalCostUsd || 0;
  const w = res.extraction?.fields?.governmentWarning || {};
  console.log(
    `\n  ${r.id}  ${tag(res.overall)}  ${C.dim}[${res.latencyMs}ms]${C.reset}\n` +
      `    warning: present=${w.present === true} allCaps=${w.headingAllCaps === true} bold=${w.appearsBold === true}`
  );
  res.fields.filter((f) => f.status !== "pass").forEach((f) => console.log(`    ${tag(f.status)} ${f.label}: ${f.reason}`));
}
console.log(`\n  Ran ${ran}/${REAL.length} real labels · total cost $${cost.toFixed(5)}`);
if (!ran) console.log(`  (Drop the photos in ${DIR}/ first — see the names in scripts/samples-data.mjs.)`);
