"use strict";

// Synthetic, owned label fixtures for the eval harness (SVG -> PNG via sharp).
// Each carries ground-truth (what is actually printed) and an expected verdict,
// so the harness can score both extraction accuracy and overall correctness.
// Designed to exercise every branch: exact match, normalization, escalation,
// and each regulatory failure mode — plus a glare/rotation robustness case.

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function wrapTspans(text, x, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars) {
      if (line) lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : 26}">${esc(l)}</tspan>`).join("");
}

const WARNING_BODY =
  "(1) According to the Surgeon General, women should not drink alcoholic beverages " +
  "during pregnancy because of the risk of birth defects. (2) Consumption of alcoholic " +
  "beverages impairs your ability to drive a car or operate machinery, and may cause health problems.";

const REWORDED_BODY =
  "(1) Per the Surgeon General, pregnant women should avoid alcohol due to the risk of " +
  "birth defects. (2) Drinking alcoholic beverages impairs your ability to drive or operate " +
  "machinery and may cause health problems.";

// o: { brand, classType, alc, net, producer, warning|null, glare?, rotate? }
function labelSvg(o) {
  const weight = o.warning && o.warning.bold ? "bold" : "normal";
  const rot = o.rotate || 0;
  const warningEls = o.warning
    ? `<text x="100" y="790" font-family="Arial, sans-serif" font-size="22" font-weight="${weight}" fill="#111">${esc(o.warning.heading)}</text>
       <text x="100" y="828" font-family="Arial, sans-serif" font-size="19" fill="#111" font-weight="${weight}">${wrapTspans(o.warning.body, 100, 64)}</text>`
    : "";
  const glare = o.glare
    ? `<defs><radialGradient id="glare" cx="34%" cy="28%" r="62%">
         <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9"/>
         <stop offset="38%" stop-color="#ffffff" stop-opacity="0.3"/>
         <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
       </radialGradient></defs>
       <ellipse cx="300" cy="300" rx="400" ry="280" fill="url(#glare)"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100" viewBox="0 0 800 1100">
  <rect width="800" height="1100" fill="#f5f0e6"/>
  <g transform="rotate(${rot} 400 550)">
    <rect x="20" y="20" width="760" height="1060" fill="none" stroke="#2b2b2b" stroke-width="4"/>
    <text x="400" y="180" text-anchor="middle" font-family="Georgia, serif" font-size="56" font-weight="bold" fill="#1a1a1a" letter-spacing="2">${esc(o.brand)}</text>
    <line x1="180" y1="220" x2="620" y2="220" stroke="#1a1a1a" stroke-width="2"/>
    <text x="400" y="300" text-anchor="middle" font-family="Georgia, serif" font-size="29" fill="#2b2b2b">${esc(o.classType)}</text>
    ${o.alc ? `<text x="400" y="470" text-anchor="middle" font-family="Georgia, serif" font-size="33" fill="#1a1a1a">${esc(o.alc)}</text>` : ""}
    <text x="400" y="540" text-anchor="middle" font-family="Georgia, serif" font-size="27" fill="#2b2b2b">${esc(o.net)}</text>
    <text x="400" y="650" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#444">${esc(o.producer)}</text>
    ${o.importer ? `<text x="400" y="685" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#444">${esc(o.importer)}</text>` : ""}
    ${o.country ? `<text x="400" y="722" text-anchor="middle" font-family="Arial, sans-serif" font-size="20" fill="#444">${esc(o.country)}</text>` : ""}
    ${warningEls}
  </g>
  ${glare}
</svg>`;
}

const GOOD_WARNING = { heading: "GOVERNMENT WARNING:", body: WARNING_BODY, bold: true };
const BASE = {
  brand: "OLD TOM DISTILLERY",
  classType: "Kentucky Straight Bourbon Whiskey",
  alc: "45% Alc./Vol. (90 Proof)",
  net: "750 mL",
  producer: "Distilled & Bottled by Old Tom Distillery, Bardstown, Kentucky",
  warning: GOOD_WARNING,
};
const BASE_GT = {
  brandName: "OLD TOM DISTILLERY",
  classType: "Kentucky Straight Bourbon Whiskey",
  abv: 45,
  netContents: "750 mL",
  warningPresent: true,
  warningHeadingAllCaps: true,
};
const BASE_APP = {
  beverageType: "distilled_spirits",
  brandName: "Old Tom Distillery",
  classType: "Kentucky Straight Bourbon Whiskey",
  alcoholContent: "45% Alc./Vol. (90 Proof)",
  netContents: "750 mL",
  producerName: "Old Tom Distillery",
};

// `meta` may carry escalation expectations for the cheap->smart hand-off scoring:
//   escalate: { relevant: bool, expected: bool }
function fixture(name, tests, svgOpts, groundTruth, application, expectOverall, meta = {}) {
  return { name, tests, svg: labelSvg(svgOpts), groundTruth, application, expect: { overall: expectOverall }, ...meta };
}

// Wine / beer bases (reuse the same label generator; beverageType drives required-field rules).
const WINE_BASE = {
  brand: "VALLEY CREST",
  classType: "Cabernet Sauvignon",
  alc: "13.5% Alc./Vol.",
  net: "750 mL",
  producer: "Produced and bottled by Napa Cellars, Napa, California",
  warning: GOOD_WARNING,
};
const BEER_BASE = {
  brand: "RIVER BEND",
  classType: "India Pale Ale",
  alc: "6.5% Alc./Vol.",
  net: "12 FL OZ",
  producer: "Brewed and bottled by River Bend Brewing Co., Portland, Oregon",
  warning: GOOD_WARNING,
};

// Imported product: the label carries BOTH a foreign producer line AND a U.S.
// importer line, plus a country statement. The application's "responsible party"
// is the U.S. importer (and its address), per how a COLA application is modeled.
// Exercises judgeProducer / judgeAddress / judgeCountry — the imported paths that
// the domestic fixtures above never touch.
const IMPORT_BASE = {
  brand: "GLEN ABER",
  classType: "Single Malt Scotch Whisky",
  alc: "43% Alc./Vol. (86 Proof)",
  net: "750 mL",
  producer: "Distilled & bottled by Glen Aber Distillery, Speyside, Scotland",
  importer: "Imported by Highland Selections, Boston, MA",
  country: "Product of Scotland",
  warning: GOOD_WARNING,
};
const IMPORT_GT = {
  brandName: "GLEN ABER",
  classType: "Single Malt Scotch Whisky",
  abv: 43,
  netContents: "750 mL",
  warningPresent: true,
  warningHeadingAllCaps: true,
};
const IMPORT_APP = {
  beverageType: "distilled_spirits",
  imported: true,
  brandName: "Glen Aber",
  classType: "Single Malt Scotch Whisky",
  alcoholContent: "43%",
  netContents: "750 mL",
  producerName: "Highland Selections", // the U.S. importer = responsible party
  producerAddress: "Boston, MA", // importer address
  countryOfOrigin: "Scotland",
};

const FIXTURES = [
  fixture(
    "compliant",
    "Fully compliant baseline; case-different brand in application still matches",
    BASE,
    BASE_GT,
    BASE_APP,
    "pass"
  ),
  fixture(
    "near-match-brand",
    "Normalization: label 'STONE'S THROW' vs application 'Stone's Throw' -> pass, no model judgment",
    { ...BASE, brand: "STONE'S THROW" },
    { ...BASE_GT, brandName: "STONE'S THROW" },
    { ...BASE_APP, brandName: "Stone's Throw" },
    "pass"
  ),
  fixture(
    "producer-near-miss",
    "Producer 'Old Tom Distillery Co.' vs application 'Old Tom Distillery Company' -> equivalent (settled by containment, or by Haiku if the gate trips)",
    { ...BASE, producer: "Bottled by Old Tom Distillery Co., Bardstown, KY" },
    BASE_GT,
    { ...BASE_APP, producerName: "Old Tom Distillery Company" },
    "pass"
  ),
  fixture(
    "title-case-warning",
    "Warning heading in title case -> fail (all-caps required)",
    { ...BASE, warning: { heading: "Government Warning:", body: WARNING_BODY, bold: false } },
    { ...BASE_GT, warningHeadingAllCaps: false },
    BASE_APP,
    "fail"
  ),
  fixture(
    "missing-warning",
    "No government warning present -> fail (missing required element)",
    { ...BASE, warning: null },
    { ...BASE_GT, warningPresent: false, warningHeadingAllCaps: false },
    BASE_APP,
    "fail"
  ),
  fixture(
    "reworded-warning",
    "Warning reworded from the statute -> fail (wording mismatch)",
    { ...BASE, warning: { heading: "GOVERNMENT WARNING:", body: REWORDED_BODY, bold: true } },
    BASE_GT,
    BASE_APP,
    "fail"
  ),
  fixture(
    "abv-mismatch",
    "Application claims 40%/80 proof but label shows 45%/90 proof -> match fail",
    BASE,
    BASE_GT,
    { ...BASE_APP, alcoholContent: "40% Alc./Vol. (80 Proof)" },
    "fail"
  ),
  fixture(
    "brand-mismatch",
    "Application brand 'Eagle Ridge Distillery' but label 'OLD TOM DISTILLERY' -> match fail",
    BASE,
    BASE_GT,
    { ...BASE_APP, brandName: "Eagle Ridge Distillery" },
    "fail"
  ),
  fixture(
    "glare-rotated",
    "Robustness: compliant label with glare overlay + slight rotation -> still reads as pass",
    { ...BASE, glare: true, rotate: -4 },
    BASE_GT,
    BASE_APP,
    "pass"
  ),
  // --- Adversarial / regression fixtures (surfaced by hands-on testing) ---
  fixture(
    "missing-abv",
    "No ABV printed: model must return null (not hallucinate one); spirits then fail on missing required element",
    { ...BASE, alc: null },
    { ...BASE_GT, abv: null },
    // Application omits alcoholContent so we isolate the regulatory/hallucination check.
    (() => { const a = { ...BASE_APP }; delete a.alcoholContent; return a; })(),
    "fail"
  ),
  fixture(
    "abv-format",
    "Label '45% Alc./Vol. (90 Proof)' vs application '45%' -> numeric match, pass",
    BASE,
    BASE_GT,
    { ...BASE_APP, alcoholContent: "45%" },
    "pass"
  ),
  fixture(
    "classtype-variation",
    "Label 'Kentucky Straight Bourbon Whiskey' vs application 'Straight Bourbon Whiskey' -> containment, pass",
    BASE,
    BASE_GT,
    { ...BASE_APP, classType: "Straight Bourbon Whiskey" },
    "pass"
  ),
  fixture(
    "partial-warning",
    "Only clause (1) of the warning is present -> fail (must be complete)",
    {
      ...BASE,
      warning: {
        heading: "GOVERNMENT WARNING:",
        bold: true,
        body:
          "(1) According to the Surgeon General, women should not drink alcoholic beverages " +
          "during pregnancy because of the risk of birth defects.",
      },
    },
    BASE_GT,
    BASE_APP,
    "fail"
  ),
  // --- Beverage-type coverage (required-field rules differ by type) ---
  fixture(
    "wine-compliant",
    "Wine label, fully compliant; ABV is recommended (not required) for wine",
    WINE_BASE,
    { brandName: "VALLEY CREST", classType: "Cabernet Sauvignon", abv: 13.5, netContents: "750 mL", warningPresent: true, warningHeadingAllCaps: true },
    { beverageType: "wine", brandName: "Valley Crest", classType: "Cabernet Sauvignon", alcoholContent: "13.5%", netContents: "750 mL", producerName: "Napa Cellars" },
    "pass"
  ),
  fixture(
    "beer-compliant",
    "Malt beverage label, fully compliant; net contents in fluid ounces, ABV not required",
    BEER_BASE,
    { brandName: "RIVER BEND", classType: "India Pale Ale", abv: 6.5, netContents: "12 FL OZ", warningPresent: true, warningHeadingAllCaps: true },
    { beverageType: "beer", brandName: "River Bend", classType: "India Pale Ale", netContents: "12 FL OZ", producerName: "River Bend Brewing Co." },
    "pass"
  ),
  // --- More warning-evasion + match failure modes ---
  fixture(
    "lowercase-warning-heading",
    "Warning heading entirely lowercase -> fail (all-caps GOVERNMENT WARNING: required)",
    { ...BASE, warning: { heading: "government warning:", body: WARNING_BODY, bold: true } },
    { ...BASE_GT, warningHeadingAllCaps: false },
    BASE_APP,
    "fail"
  ),
  fixture(
    // The negative direction of the bold flag: warning is present, correctly worded,
    // and all-caps, but NOT bold. Exercises appearsBold:false deterministically — the
    // real-photo set only has compliant (bold) warnings, so without this the bold
    // check is only ever scored true→true. Bold is a soft requirement, so -> warn.
    "non-bold-warning",
    "Warning correct & all-caps but NOT bold -> warn (isolates appearsBold:false)",
    { ...BASE, warning: { heading: "GOVERNMENT WARNING:", body: WARNING_BODY, bold: false } },
    { ...BASE_GT, warningAppearsBold: false },
    BASE_APP,
    "warn"
  ),
  fixture(
    "net-contents-mismatch",
    "Application claims 1 L but label shows 750 mL -> match fail (volume differs)",
    BASE,
    BASE_GT,
    { ...BASE_APP, netContents: "1 L" },
    "fail"
  ),
  fixture(
    "producer-soft-mismatch",
    "Producer is a soft field: a different bottler -> review (warn), not a hard fail",
    BASE,
    BASE_GT,
    { ...BASE_APP, producerName: "Eagle Ridge Distillery" },
    "warn"
  ),
  fixture(
    "class-mismatch-unambiguous",
    "Bourbon vs Gin is unambiguous -> resolved deterministically as fail, NO model call needed",
    BASE,
    BASE_GT,
    { ...BASE_APP, classType: "London Dry Gin" },
    "fail"
  ),
  // --- Class/type designation vs geographic appellation (the Talma case) ---
  fixture(
    "wine-generic-class",
    "Label shows varietal + Spanish appellation; application claims generic 'Red Wine' -> valid (more-generic) class designation, pass",
    { ...WINE_BASE, brand: "TALMA", classType: "Garnacha, Vino de la Tierra de Castilla" },
    { brandName: "TALMA", classType: "Garnacha", abv: 13.5, netContents: "750 mL", warningPresent: true, warningHeadingAllCaps: true },
    { beverageType: "wine", brandName: "Talma", classType: "Red Wine", alcoholContent: "13.5%", netContents: "750 mL", producerName: "Napa Cellars" },
    "pass"
  ),
  fixture(
    "wine-color-mismatch",
    "Application claims 'Red Wine' but the label is a white varietal (Chardonnay) -> genuine category contradiction, fail (judge must NOT over-accept)",
    { ...WINE_BASE, classType: "Chardonnay" },
    { brandName: "VALLEY CREST", classType: "Chardonnay", abv: 13.5, netContents: "750 mL", warningPresent: true, warningHeadingAllCaps: true },
    { beverageType: "wine", brandName: "Valley Crest", classType: "Red Wine", alcoholContent: "13.5%", netContents: "750 mL", producerName: "Napa Cellars" },
    "fail"
  ),
  // --- Imported products: importer/producer split, importer address, country ---
  fixture(
    "import-compliant",
    "Imported spirit: responsible party = U.S. importer (matches the label's importer line, not the foreign producer); importer address + country also match -> pass",
    IMPORT_BASE,
    IMPORT_GT,
    IMPORT_APP,
    "pass"
  ),
  fixture(
    "import-importer-mismatch",
    "Imported: claimed importer differs from the label's importer line -> soft review (warn), not a hard fail",
    IMPORT_BASE,
    IMPORT_GT,
    { ...IMPORT_APP, producerName: "Wrong Importer LLC" },
    "warn"
  ),
  fixture(
    "import-address-mismatch",
    "Imported: claimed importer address differs from the label's importer address (Boston, MA) -> review (the Espolòn-class bug must NOT compare against the foreign producer's address)",
    IMPORT_BASE,
    IMPORT_GT,
    { ...IMPORT_APP, producerAddress: "New York, NY" },
    "warn"
  ),
  fixture(
    "import-country-mismatch",
    "Imported: label says Product of Scotland but application claims Ireland -> country review (warn)",
    IMPORT_BASE,
    IMPORT_GT,
    { ...IMPORT_APP, countryOfOrigin: "Ireland" },
    "warn"
  ),
];

module.exports = { FIXTURES, labelSvg, WARNING_BODY };
