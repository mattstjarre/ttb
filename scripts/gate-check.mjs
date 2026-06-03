// Verify the access gate in a real browser: no cookie -> sign-in card;
// shared .stjarre.com session cookie -> in the app. TTB_TOKEN = a valid session.
import { chromium } from "playwright";

const token = process.env.TTB_TOKEN || "";
const browser = await chromium.launch();
const ctx = await browser.newContext();

let page = await ctx.newPage();
await page.goto("https://ttb.stjarre.com/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
const noAuth = await page.locator("body").innerText();
console.log("NO COOKIE   ->", /Sign in required/i.test(noAuth) ? "Sign-in card shown ✓" : "UNEXPECTED: " + noAuth.slice(0, 80));
await page.close();

if (token) {
  await ctx.addCookies([
    { name: "session_token", value: token, domain: ".stjarre.com", path: "/", secure: true, sameSite: "Lax" },
  ]);
  page = await ctx.newPage();
  await page.goto("https://ttb.stjarre.com/", { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);
  const authed = await page.locator("body").innerText();
  const inApp = /Verify a label/i.test(authed) && !/Sign in required/i.test(authed);
  console.log("WITH COOKIE ->", inApp ? "In the app ✓" : "UNEXPECTED (still gated)");
  console.log("            ->", (authed.match(/Signed in as[^\n]*/) || ["(no signed-in line)"])[0]);
}
await browser.close();
