// Pull the real label photos for the scored real-photo eval into
// eval/samples/real-photos/. The images are sample submissions stored in S3 and
// served by the deployed site — they are deliberately NOT committed to the repo
// (only the text ground truth in labels.json is). This makes the eval
// reproducible without checking binaries into git.
//
//   node eval/fetch-real-photos.mjs
//   node eval/run.js --dir eval/samples/real-photos
//
// Override the source with REAL_PHOTOS_BASE if the site moves.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = (process.env.REAL_PHOTOS_BASE || "https://ttb.stjarre.com/samples/real").replace(/\/$/, "");
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "samples", "real-photos");

// The set is defined by the committed ground truth — fetch exactly those files.
const labels = JSON.parse(fs.readFileSync(path.join(DIR, "labels.json"), "utf8"));
const names = Object.keys(labels).filter((k) => !k.startsWith("_"));

fs.mkdirSync(DIR, { recursive: true });

let ok = 0;
for (const name of names) {
  const url = `${BASE}/${name}`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`  ✗ ${name}: HTTP ${res.status}`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(path.join(DIR, name), buf);
    console.log(`  ✓ ${name} (${(buf.length / 1024).toFixed(0)} KB)`);
    ok++;
  } catch (e) {
    console.error(`  ✗ ${name}: ${e.message}`);
  }
}
console.log(`\nFetched ${ok}/${names.length} real photos into ${DIR}`);
if (ok < names.length) process.exitCode = 1;
