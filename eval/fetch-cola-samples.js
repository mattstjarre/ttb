"use strict";

// Fetch a handful of REAL alcohol-label images for a qualitative spot-check of
// the pipeline on non-synthetic imagery.
//
//   node eval/fetch-cola-samples.js [count]
//   node eval/run.js --dir eval/samples/cola      # then evaluate them
//
// Authoritative source: TTB's public COLA Registry
//   https://ttbonline.gov/colasonline/publicSearchColasBasic.do
// Its label images sit behind an interactive search form (no clean public API),
// so for an automated spot-check this script pulls openly-licensed real-world
// alcohol-label images from Wikimedia Commons instead. Saved to a git-ignored
// folder; we do not redistribute third-party artwork in the repo.

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "samples", "cola");
const UA = "ttb-label-verification-eval/0.1 (prototype; contact: mattstjarre@gmail.com)";
const COUNT = Math.max(1, Math.min(parseInt(process.argv[2] || "4", 10), 12));

// Try these Commons categories in order until one yields file members.
const CATEGORIES = [
  "Category:Whisky labels",
  "Category:Wine labels",
  "Category:Beer labels",
  "Category:Labels of alcoholic beverages",
];

async function api(params) {
  const url = "https://commons.wikimedia.org/w/api.php?" + new URLSearchParams({ format: "json", ...params });
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`Commons API ${res.status}`);
  return res.json();
}

async function categoryFiles(category, limit) {
  const data = await api({
    action: "query",
    list: "categorymembers",
    cmtitle: category,
    cmtype: "file",
    cmlimit: String(limit),
  });
  return (data.query?.categorymembers || []).map((m) => m.title);
}

async function imageUrl(title) {
  const data = await api({ action: "query", titles: title, prop: "imageinfo", iiprop: "url" });
  const pages = data.query?.pages || {};
  const page = Object.values(pages)[0];
  return page?.imageinfo?.[0]?.url || null;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  let titles = [];
  for (const cat of CATEGORIES) {
    try {
      titles = await categoryFiles(cat, COUNT * 2);
      if (titles.length) {
        console.log(`Using ${cat} (${titles.length} candidates)`);
        break;
      }
    } catch (e) {
      console.warn(`  ${cat}: ${e.message}`);
    }
  }
  if (!titles.length) {
    console.error("No candidate images found. Edit CATEGORIES or drop images into", OUT);
    process.exit(1);
  }

  let saved = 0;
  for (const title of titles) {
    if (saved >= COUNT) break;
    try {
      const url = await imageUrl(title);
      if (!url || !/\.(png|jpe?g|webp)$/i.test(url)) continue;
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      const name = title.replace(/^File:/, "").replace(/[^\w.-]+/g, "_");
      fs.writeFileSync(path.join(OUT, name), buf);
      console.log(`  saved ${name} (${(buf.length / 1024).toFixed(0)} KB)`);
      saved++;
    } catch (e) {
      console.warn(`  skip ${title}: ${e.message}`);
    }
  }

  console.log(`\nSaved ${saved} image(s) to ${OUT}`);
  console.log("Next: node eval/run.js --dir eval/samples/cola");
}

main().catch((e) => {
  console.error("fetch failed:", e.message);
  process.exit(1);
});
