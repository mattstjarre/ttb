import type { Application } from "./types";

// Required application fields by beverage type — mirrors backend rules.js
// (REQUIRED_FIELDS). ABV is required for spirits, recommended (not required)
// for wine/beer.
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

export function requiredFor(bev?: string): (keyof Application)[] {
  return REQUIRED_BY_TYPE[bev || "distilled_spirits"] || REQUIRED_BY_TYPE.distilled_spirits;
}

// Is the agent providing an application at all (vs. a blank, regulatory-only check)?
export function isProvidingApplication(a: Application): boolean {
  return MATCH_FIELDS.some((k) => filled(a[k]));
}

// Required fields still empty for the chosen beverage type.
export function missingRequired(a: Application): (keyof Application)[] {
  return requiredFor(a.beverageType).filter((k) => !filled(a[k]));
}
