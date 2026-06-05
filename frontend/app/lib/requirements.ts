import type { Application } from "./types";

// Required application fields by beverage type — mirrors backend rules.js
// (REQUIRED_FIELDS). ABV is required for spirits, recommended (not required)
// for wine/beer. Country of origin is added when the product is imported.
export const REQUIRED_BY_TYPE: Record<string, (keyof Application)[]> = {
  distilled_spirits: ["brandName", "classType", "alcoholContent", "netContents", "producerName"],
  wine: ["brandName", "classType", "netContents", "producerName"],
  beer: ["brandName", "classType", "netContents", "producerName"],
};

const MATCH_FIELDS: (keyof Application)[] = [
  "brandName",
  "classType",
  "alcoholContent",
  "netContents",
  "producerName",
  "producerAddress",
  "countryOfOrigin",
];

export const FIELD_LABELS: Record<string, string> = {
  brandName: "Brand name",
  classType: "Class/type",
  alcoholContent: "Alcohol content",
  netContents: "Net contents",
  producerName: "Bottler/producer",
  countryOfOrigin: "Country of origin",
};

const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

// Numeric ABV parsed from the form value ("45%" -> 45). Null when not a number.
// Used by ApplicationForm to flag an out-of-range percentage inline (a non-blocking
// hint — verification is never gated on it).
export function parseAbvPct(v?: string): number | null {
  if (!filled(v)) return null;
  const m = String(v).match(/\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

export function requiredFor(a: Application): (keyof Application)[] {
  const base = REQUIRED_BY_TYPE[a.beverageType || "distilled_spirits"] || REQUIRED_BY_TYPE.distilled_spirits;
  return a.imported ? [...base, "countryOfOrigin"] : base;
}

// Is the agent providing an application at all (vs. a blank, regulatory-only check)?
export function isProvidingApplication(a: Application): boolean {
  return MATCH_FIELDS.some((k) => filled(a[k] as string));
}

// Required fields still empty for the chosen beverage type / import status.
export function missingRequired(a: Application): (keyof Application)[] {
  return requiredFor(a).filter((k) => !filled(a[k] as string));
}

