// Screenshot the authenticated app flow: pick -> review -> result.
// Requires TTB_TOKEN (a valid session) in env.
import { chromium } from "playwright";
import fs from "node:fs";

const token = process.env.TTB_TOKEN;
const OUT = "eval/output/shots";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
await ctx.addCookies([{ name: "session_token", value: token, domain: ".stjarre.com", path: "/", secure: true, sameSite: "Lax" }]);
const page = await ctx.newPage();

await page.goto("https://ttb.stjarre.com/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/app-pick.png`, fullPage: true });
console.log("pick mode captured");

const cardText = process.env.SHOT_CARD;
await (cardText ? page.locator(".sample-card", { hasText: cardText }).first() : page.locator(".sample-card").first()).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/app-review.png`, fullPage: true });
console.log("review mode captured");

await page.getByRole("button", { name: /Verify against application/i }).click();
await page.waitForTimeout(8000);
await page.screenshot({ path: `${OUT}/app-result.png`, fullPage: true });
console.log("result captured");

await browser.close();
