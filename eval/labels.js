"use strict";

// Synthetic label generator (SVG -> PNG via sharp). These owned, generated
// labels seed the eval set. Each label ships with ground-truth so the harness
// can score extraction accuracy. (The formal eval set + real public COLA
// samples are expanded in step 5.)

// Escape XML special characters in interpolated label text.
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Wrap text into lines of ~maxChars, returned as <tspan> rows. (sharp's SVG
// rasterizer does not support <foreignObject>, so we lay out text natively.)
function wrapTspans(text, x, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars) {
      if (line) lines.push(line);
      line = w;
    } else {
      line = (line + " " + w).trim();
    }
  }
  if (line) lines.push(line);
  return lines
    .map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : 26}">${esc(l)}</tspan>`)
    .join("");
}

function labelSvg({ brand, classType, alc, net, producer, warningHeading, warningBold, warningBody }) {
  const weight = warningBold ? "bold" : "normal";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100" viewBox="0 0 800 1100">
  <rect width="800" height="1100" fill="#f5f0e6"/>
  <rect x="20" y="20" width="760" height="1060" fill="none" stroke="#2b2b2b" stroke-width="4"/>
  <text x="400" y="180" text-anchor="middle" font-family="Georgia, serif" font-size="58" font-weight="bold" fill="#1a1a1a" letter-spacing="2">${esc(brand)}</text>
  <line x1="180" y1="220" x2="620" y2="220" stroke="#1a1a1a" stroke-width="2"/>
  <text x="400" y="300" text-anchor="middle" font-family="Georgia, serif" font-size="30" fill="#2b2b2b">${esc(classType)}</text>
  <text x="400" y="470" text-anchor="middle" font-family="Georgia, serif" font-size="34" fill="#1a1a1a">${esc(alc)}</text>
  <text x="400" y="540" text-anchor="middle" font-family="Georgia, serif" font-size="28" fill="#2b2b2b">${esc(net)}</text>
  <text x="400" y="650" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#444">${esc(producer)}</text>
  <text x="100" y="790" font-family="Arial, sans-serif" font-size="22" font-weight="bold" fill="#111">${esc(warningHeading)}</text>
  <text x="100" y="828" font-family="Arial, sans-serif" font-size="19" fill="#111" font-weight="${weight}">${wrapTspans(warningBody, 100, 64)}</text>
</svg>`;
}

// Standard statutory warning body (the heading is rendered separately so we can
// vary its casing for the non-compliant fixture).
const WARNING_BODY =
  "(1) According to the Surgeon General, women should not drink alcoholic beverages " +
  "during pregnancy because of the risk of birth defects. (2) Consumption of alcoholic " +
  "beverages impairs your ability to drive a car or operate machinery, and may cause health problems.";

const FIXTURES = [
  {
    name: "old-tom-compliant",
    expectCompliant: true,
    svg: labelSvg({
      brand: "OLD TOM DISTILLERY",
      classType: "Kentucky Straight Bourbon Whiskey",
      alc: "45% Alc./Vol. (90 Proof)",
      net: "750 mL",
      producer: "Distilled & Bottled by Old Tom Distillery, Bardstown, Kentucky",
      warningHeading: "GOVERNMENT WARNING:",
      warningBold: true,
      warningBody: WARNING_BODY,
    }),
    application: {
      beverageType: "distilled_spirits",
      brandName: "Old Tom Distillery", // intentionally different case -> should still PASS
      classType: "Kentucky Straight Bourbon Whiskey",
      alcoholContent: "45% Alc./Vol. (90 Proof)",
      netContents: "750 mL",
      producerName: "Old Tom Distillery",
    },
  },
  {
    name: "title-case-warning",
    expectCompliant: false,
    svg: labelSvg({
      brand: "OLD TOM DISTILLERY",
      classType: "Kentucky Straight Bourbon Whiskey",
      alc: "45% Alc./Vol. (90 Proof)",
      net: "750 mL",
      producer: "Distilled & Bottled by Old Tom Distillery, Bardstown, Kentucky",
      warningHeading: "Government Warning:", // title case -> should FAIL (Jenny's case)
      warningBold: false,
      warningBody: WARNING_BODY,
    }),
    application: {
      beverageType: "distilled_spirits",
      brandName: "Old Tom Distillery",
      classType: "Kentucky Straight Bourbon Whiskey",
      alcoholContent: "45% Alc./Vol. (90 Proof)",
      netContents: "750 mL",
      producerName: "Old Tom Distillery",
    },
  },
];

module.exports = { FIXTURES, labelSvg, WARNING_BODY };
