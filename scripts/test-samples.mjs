// Run each sample application (all its images) through the real verify pipeline
// and check the verdict matches expectation. A handful of Bedrock calls.
//   node scripts/test-samples.mjs
import sharp from "sharp";
import verifyMod from "../backend/verify/lib/verify.js";
import { SAMPLES } from "./samples-data.mjs";

const { verifyApplication } = verifyMod;
const C = { pass: "\x1b[32m", warn: "\x1b[33m", fail: "\x1b[31m", reset: "\x1b[0m" };
const tag = (s) => `${C[s] || ""}${(s || "?").toUpperCase()}${C.reset}`;

let okCount = 0;
let cost = 0;
for (const s of SAMPLES) {
  const images = await Promise.all(
    s.svgs.map(async (svg) => ({ bytes: await sharp(Buffer.from(svg)).png().toBuffer(), mimeType: "image/png" }))
  );
  const r = await verifyApplication(images, s.application);
  const ok = r.overall === s.expect;
  if (ok) okCount++;
  cost += r.usage?.totalCostUsd || 0;
  console.log(
    `  ${ok ? `${C.pass}✓${C.reset}` : `${C.fail}✗${C.reset}`} ${s.id.padEnd(20)} expect ${tag(s.expect)} got ${tag(r.overall)}  ${s.svgs.length} img · ${r.latencyMs}ms`
  );
  if (!ok) {
    r.fields.filter((f) => f.status !== "pass").forEach((f) => console.log(`      - ${f.label}: ${f.reason}`));
  }
}
console.log(`\n  ${okCount}/${SAMPLES.length} verdicts as expected · total cost $${cost.toFixed(5)}`);
process.exit(okCount === SAMPLES.length ? 0 : 1);
