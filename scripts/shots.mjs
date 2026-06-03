// Screenshot the app at mobile + desktop viewports for visual QA.
//   node scripts/shots.mjs [baseUrl]   (default http://localhost:3000)
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = "eval/output/shots";
fs.mkdirSync(OUT, { recursive: true });

const devices = [
  { name: "mobile", width: 390, height: 844, dpr: 3, mobile: true },
  { name: "desktop", width: 1280, height: 900, dpr: 1, mobile: false },
];
const pages = [
  { name: "home", path: "/" },
  { name: "batch", path: "/batch/" },
  { name: "guest", path: "/guest/" },
];

const browser = await chromium.launch();
for (const d of devices) {
  const ctx = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    deviceScaleFactor: d.dpr,
    isMobile: d.mobile,
    hasTouch: d.mobile,
  });
  for (const p of pages) {
    const page = await ctx.newPage();
    await page.goto(BASE + p.path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    const file = `${OUT}/${d.name}-${p.name}.png`;
    await page.screenshot({ path: file, fullPage: true });
    console.log("saved", file);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
