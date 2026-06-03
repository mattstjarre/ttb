// Single source of truth for the demo "applications" — each is a label image
// (artwork) paired with the values the applicant claimed on the application,
// mirroring how a real COLA application arrives (form data + artwork together).
// Consumed by gen-samples.mjs (renders PNGs + the frontend manifest) and
// test-samples.mjs (verifies expected verdicts).

import labelsCjs from "../eval/labels.js";
const { labelSvg, WARNING_BODY } = labelsCjs;

const GOOD = { heading: "GOVERNMENT WARNING:", body: WARNING_BODY, bold: true };

export const SAMPLES = [
  {
    id: "old-tom",
    name: "Old Tom Distillery — Bourbon",
    beverageType: "distilled_spirits",
    svg: labelSvg({
      brand: "OLD TOM DISTILLERY",
      classType: "Kentucky Straight Bourbon Whiskey",
      alc: "45% Alc./Vol. (90 Proof)",
      net: "750 mL",
      producer: "Distilled & Bottled by Old Tom Distillery, Bardstown, KY",
      warning: GOOD,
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
    note: "Distilled spirits — everything matches.",
  },
  {
    id: "stones-throw",
    name: "Stone's Throw — Gin",
    beverageType: "distilled_spirits",
    svg: labelSvg({
      brand: "STONE'S THROW",
      classType: "London Dry Gin",
      alc: "47% Alc./Vol. (94 Proof)",
      net: "750 mL",
      producer: "Bottled by Stone's Throw Distillers, Portland, OR",
      warning: GOOD,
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
    svg: labelSvg({
      brand: "RIDGELINE RESERVE",
      classType: "Napa Valley Cabernet Sauvignon",
      alc: "13.5% Alc./Vol.",
      net: "750 mL",
      producer: "Produced & Bottled by Ridgeline Cellars, Napa, CA",
      warning: GOOD,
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
    note: "Wine — all required elements present.",
  },
  {
    id: "north-peak-ipa",
    name: "North Peak — IPA",
    beverageType: "beer",
    svg: labelSvg({
      brand: "NORTH PEAK",
      classType: "India Pale Ale",
      alc: "6.8% Alc./Vol.",
      net: "12 FL OZ",
      producer: "Brewed & Bottled by North Peak Brewing Co., Traverse City, MI",
      warning: GOOD,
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
    svg: labelSvg({
      brand: "EAGLE RIDGE",
      classType: "Premium Vodka",
      alc: "45% Alc./Vol. (90 Proof)",
      net: "1 L",
      producer: "Distilled by Eagle Ridge Spirits, Austin, TX",
      warning: GOOD,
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
    svg: labelSvg({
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
];
