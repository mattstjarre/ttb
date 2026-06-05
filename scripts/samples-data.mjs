// Single source of truth for the demo "applications". Each is one or more label
// images (front/back/neck artwork) paired with the values the applicant claimed
// on the application — mirroring how a real COLA application arrives (form data
// + artwork together). Consumed by gen-samples.mjs and test-samples.mjs.

import labelsCjs from "../eval/labels.js";
const { labelSvg, WARNING_BODY } = labelsCjs;

const GOOD = { heading: "GOVERNMENT WARNING:", body: WARNING_BODY, bold: true };

// Single front label that carries everything including the warning.
function single(o) {
  return [labelSvg({ ...o, warning: o.warning ?? GOOD })];
}
// Two-image application: front (brand/class/ABV/net, NO warning) + back
// (producer + the government warning). Verifying the front alone would flag the
// warning missing; merging across both images is what makes it pass.
function frontBack(o) {
  return [
    labelSvg({ brand: o.brand, classType: o.classType, alc: o.alc, net: o.net, producer: "", warning: null }),
    labelSvg({ brand: "", classType: "", alc: null, net: "", producer: o.producer, warning: GOOD }),
  ];
}

export const SAMPLES = [
  {
    id: "old-tom",
    name: "Old Tom Distillery — Bourbon",
    beverageType: "distilled_spirits",
    svgs: frontBack({
      brand: "OLD TOM DISTILLERY",
      classType: "Kentucky Straight Bourbon Whiskey",
      alc: "45% Alc./Vol. (90 Proof)",
      net: "750 mL",
      producer: "Distilled & Bottled by Old Tom Distillery, Bardstown, KY",
    }),
    application: {
      beverageType: "distilled_spirits",
      brandName: "Old Tom Distillery",
      classType: "Kentucky Straight Bourbon Whiskey",
      alcoholContent: "45% Alc./Vol. (90 Proof)",
      netContents: "750 mL",
      producerName: "Old Tom Distillery",
    },
    expect: "pass",
    note: "Two-image application — the government warning is on the back label.",
  },
  {
    id: "stones-throw",
    name: "Stone's Throw — Gin",
    beverageType: "distilled_spirits",
    svgs: single({
      brand: "STONE'S THROW",
      classType: "London Dry Gin",
      alc: "47% Alc./Vol. (94 Proof)",
      net: "750 mL",
      producer: "Bottled by Stone's Throw Distillers, Portland, OR",
    }),
    application: {
      beverageType: "distilled_spirits",
      brandName: "Stone's Throw",
      classType: "London Dry Gin",
      alcoholContent: "47% Alc./Vol. (94 Proof)",
      netContents: "750 mL",
      producerName: "Stone's Throw Distillers",
    },
    expect: "pass",
    note: "Brand is ALL CAPS on the label, title case on the application — should still match.",
  },
  {
    id: "ridgeline-cab",
    name: "Ridgeline Reserve — Cabernet",
    beverageType: "wine",
    svgs: frontBack({
      brand: "RIDGELINE RESERVE",
      classType: "Napa Valley Cabernet Sauvignon",
      alc: "13.5% Alc./Vol.",
      net: "750 mL",
      producer: "Produced & Bottled by Ridgeline Cellars, Napa, CA",
    }),
    application: {
      beverageType: "wine",
      brandName: "Ridgeline Reserve",
      classType: "Napa Valley Cabernet Sauvignon",
      alcoholContent: "13.5% Alc./Vol.",
      netContents: "750 mL",
      producerName: "Ridgeline Cellars",
    },
    expect: "pass",
    note: "Two-image wine application — front label plus a separate back with the warning.",
  },
  {
    id: "north-peak-ipa",
    name: "North Peak — IPA",
    beverageType: "beer",
    svgs: single({
      brand: "NORTH PEAK",
      classType: "India Pale Ale",
      alc: "6.8% Alc./Vol.",
      net: "12 FL OZ",
      producer: "Brewed & Bottled by North Peak Brewing Co., Traverse City, MI",
    }),
    application: {
      beverageType: "beer",
      brandName: "North Peak",
      classType: "India Pale Ale",
      alcoholContent: "6.8% Alc./Vol.",
      netContents: "12 FL OZ",
      producerName: "North Peak Brewing Co.",
    },
    expect: "pass",
    note: "Malt beverage — all elements present.",
  },
  {
    id: "eagle-ridge-abv",
    name: "Eagle Ridge — Vodka",
    beverageType: "distilled_spirits",
    svgs: single({
      brand: "EAGLE RIDGE",
      classType: "Premium Vodka",
      alc: "45% Alc./Vol. (90 Proof)",
      net: "1 L",
      producer: "Distilled by Eagle Ridge Spirits, Austin, TX",
    }),
    application: {
      beverageType: "distilled_spirits",
      brandName: "Eagle Ridge",
      classType: "Premium Vodka",
      alcoholContent: "40% Alc./Vol. (80 Proof)",
      netContents: "1 L",
      producerName: "Eagle Ridge Spirits",
    },
    expect: "fail",
    note: "Application claims 40% ABV but the label prints 45% — mismatch.",
  },
  {
    id: "silver-fox-warning",
    name: "Silver Fox — Rye",
    beverageType: "distilled_spirits",
    svgs: single({
      brand: "SILVER FOX",
      classType: "Straight Rye Whiskey",
      alc: "50% Alc./Vol. (100 Proof)",
      net: "750 mL",
      producer: "Distilled & Bottled by Silver Fox Distillery, Louisville, KY",
      warning: { heading: "Government Warning:", body: WARNING_BODY, bold: false },
    }),
    application: {
      beverageType: "distilled_spirits",
      brandName: "Silver Fox",
      classType: "Straight Rye Whiskey",
      alcoholContent: "50% Alc./Vol. (100 Proof)",
      netContents: "750 mL",
      producerName: "Silver Fox Distillery",
    },
    expect: "fail",
    note: "Government warning is title case, not all caps — non-compliant.",
  },
  {
    id: "glen-aber",
    name: "Glen Aber — Single Malt Scotch (imported)",
    beverageType: "distilled_spirits",
    svgs: single({
      brand: "GLEN ABER",
      classType: "Single Malt Scotch Whisky",
      alc: "43% Alc./Vol. (86 Proof)",
      net: "750 mL",
      producer: "Distilled & bottled by Glen Aber Distillery, Speyside, Scotland",
      importer: "Imported by Highland Selections, Boston, MA",
      country: "Product of Scotland",
    }),
    application: {
      beverageType: "distilled_spirits",
      imported: true,
      brandName: "Glen Aber",
      classType: "Single Malt Scotch Whisky",
      alcoholContent: "43% Alc./Vol. (86 Proof)",
      netContents: "750 mL",
      producerName: "Highland Selections",
      producerAddress: "Boston, MA",
      countryOfOrigin: "Scotland",
    },
    expect: "pass",
    note: "Imported spirit — responsible party is the U.S. importer (Highland Selections, Boston MA); the label also names the Scottish producer and the country of origin.",
  },
  {
    id: "chateau-laurent",
    name: "Château Laurent — Bordeaux (imported)",
    beverageType: "wine",
    svgs: single({
      brand: "CHÂTEAU LAURENT",
      classType: "Bordeaux",
      alc: "13% Alc./Vol.",
      net: "750 mL",
      producer: "Mis en bouteille au château, Bordeaux, France",
      importer: "Imported by Vine & Cask Selections, Napa, CA",
      country: "Product of France",
    }),
    application: {
      beverageType: "wine",
      imported: true,
      brandName: "Château Laurent",
      classType: "Bordeaux",
      alcoholContent: "13% Alc./Vol.",
      netContents: "750 mL",
      producerName: "Vine & Cask Selections",
      producerAddress: "Napa, CA",
      countryOfOrigin: "France",
    },
    expect: "pass",
    note: "Imported wine with a French appellation (Bordeaux); the responsible party is the U.S. importer (Vine & Cask Selections).",
  },
];

// Real-world labels (phone photos provided by the operator). The image files
// live in frontend/public/samples/real/ and are referenced, not generated —
// gen-samples.mjs includes any whose file is present. These are real third-party
// back labels: a qualitative test of the pipeline on imperfect photos (glare,
// angle, curved glass, decorative fonts) — Jenny's "images that aren't perfectly
// shot" case. No hard-asserted verdict (real-photo extraction varies).
export const REAL = [
  {
    id: "aviana",
    name: "Aviana — Cabernet (real photo)",
    beverageType: "wine",
    file: "aviana.jpg",
    application: {
      beverageType: "wine",
      imported: true,
      brandName: "Aviana",
      classType: "Cabernet Sauvignon, Vin de France",
      alcoholContent: "13.5% Alc./Vol.",
      netContents: "750 mL",
      producerName: "C. Mondavi & Family",
      producerAddress: "St Helena, CA",
      countryOfOrigin: "France",
    },
    note: "Real photo (rotated) — imported French wine back label. Responsible party is the U.S. importer, C. Mondavi & Family.",
  },
  {
    id: "kaiyo",
    name: "Kaiyō — Japanese Whisky (real photo)",
    beverageType: "distilled_spirits",
    file: "kaiyo.jpg",
    application: {
      beverageType: "distilled_spirits",
      imported: true,
      brandName: "Kaiyō",
      classType: "Whisky",
      alcoholContent: "48% Alc./Vol.",
      netContents: "750 mL",
      producerName: "Park Street Imports",
      producerAddress: "Miami, FL",
      countryOfOrigin: "Japan",
    },
    note: "Real photo — boxed warning on curved glass with glare.",
  },
  {
    id: "diamore",
    name: "di Amore — Amaretto (real photo)",
    beverageType: "distilled_spirits",
    file: "diamore.jpg",
    application: {
      beverageType: "distilled_spirits",
      brandName: "di Amore",
      classType: "Amaretto",
      alcoholContent: "21% Alc./Vol. (42 Proof)",
      netContents: "750 mL",
      producerName: "Barton Distilling Company",
      producerAddress: "Louisville, KY",
    },
    note: "Real photo — foil glare on a curved dome. Domestic liqueur; the back face shown omits the alcohol content, so the claimed 21% can't be confirmed on this image (it's printed on the front).",
  },
  {
    id: "talma",
    name: "Talma — Garnacha (real photo)",
    beverageType: "wine",
    file: "talma.jpg",
    application: {
      beverageType: "wine",
      imported: true,
      brandName: "Talma",
      classType: "Garnacha, Vino de la Tierra de Castilla",
      alcoholContent: "13% Alc./Vol.",
      netContents: "750 mL",
      producerName: "Saranty Imports",
      producerAddress: "Stamford, CT",
      countryOfOrigin: "Spain",
    },
    note: "Real photo — low-contrast dark-on-dark Spanish wine label at an angle. Imported: the responsible party is the U.S. importer (Saranty Imports); the label also names the producer, Bodegas Bastida.",
  },
  {
    id: "espolon",
    name: "Espolòn — Tequila Blanco (real photo)",
    beverageType: "distilled_spirits",
    file: "espolon.jpg",
    application: {
      beverageType: "distilled_spirits",
      imported: true,
      brandName: "Espolòn",
      classType: "Tequila Blanco",
      alcoholContent: "40% Alc./Vol. (80 Proof)",
      netContents: "750 mL",
      producerName: "Campari America",
      producerAddress: "New York, NY",
      countryOfOrigin: "Mexico",
    },
    note: "Real photo — decorative artwork; the brand is on the front, so it's correctly flagged. Imported: the responsible party is the U.S. importer (Campari America), while the label names the Mexican producer.",
  },
];

