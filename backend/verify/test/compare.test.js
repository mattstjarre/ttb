"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const { compareMatch, compareRegulatory, parseAbv, parseVolumeMl, canonicalCountry, sanitizeAlcohol } = require("../lib/compare");

const field = (value, extra = {}) => ({ value, confidence: 0.9, ...extra });
const one = (fields, app) => compareMatch(fields, app)[0];

test("parseAbv: percent, proof, bare number, and non-ABV", () => {
  assert.equal(parseAbv("45% Alc./Vol. (90 Proof)"), 45);
  assert.equal(parseAbv("90 proof"), 45);
  assert.equal(parseAbv("45"), 45);
  assert.equal(parseAbv("750 mL"), null);
});

test("ABV matches NUMERICALLY despite different formatting (the reported bug)", () => {
  const fields = { alcoholContent: field("45% Alc./Vol. (90 Proof)", { abv: 45 }) };
  assert.equal(one(fields, { alcoholContent: "45%" }).status, "pass");
});

test("ABV genuine mismatch fails", () => {
  const fields = { alcoholContent: field("40% Alc./Vol.", { abv: 40 }) };
  assert.equal(one(fields, { alcoholContent: "45%" }).status, "fail");
});

test("sanitizeAlcohol: a volume mistaken for ABV is dropped (so it reads 'not on the label')", () => {
  const net = field("750 mL");
  // model put the net contents / a container size in the alcohol field
  assert.equal(sanitizeAlcohol(field("750 mL", { abv: 750 }), net).value, null);
  assert.equal(sanitizeAlcohol(field("75 cL", { abv: 75 }), net).value, null);
  assert.equal(sanitizeAlcohol(field("12 FL OZ"), field("12 FL OZ")).value, null);
  // identical to the extracted net contents
  assert.equal(sanitizeAlcohol(field("750 mL"), field("750 mL")).value, null);
  // implausible parsed strength (> 100)
  assert.equal(sanitizeAlcohol(field("200", { abv: 200 }), net).value, null);
});

test("sanitizeAlcohol: a real strength is kept; null stays null", () => {
  const net = field("750 mL");
  assert.equal(sanitizeAlcohol(field("40% Alc./Vol.", { abv: 40 }), net).value, "40% Alc./Vol.");
  assert.equal(sanitizeAlcohol(field("90 Proof", { abv: 45 }), net).value, "90 Proof");
  assert.equal(sanitizeAlcohol(field("151 Proof", { abv: 75.5 }), net).value, "151 Proof"); // overproof, still valid
  assert.equal(sanitizeAlcohol({ value: null, confidence: 0 }, net).value, null);
});

test("verify path: a label with no ABV but net contents present reports alcohol 'not found'", () => {
  // After sanitize, an application claiming an ABV sees the field as absent -> clean fail.
  const fields = { alcoholContent: sanitizeAlcohol(field("750 mL", { abv: 750 }), field("750 mL")) };
  const r = one(fields, { alcoholContent: "21%" });
  assert.equal(r.status, "fail");
  assert.match(r.reason, /not found on label/i);
});

test("net contents matches by VOLUME across units (forgetting/changing the unit)", () => {
  assert.equal(parseVolumeMl("750 mL"), 750);
  assert.ok(Math.abs(parseVolumeMl("0.75 L") - 750) < 0.01);
  assert.ok(Math.abs(parseVolumeMl("12 FL OZ") - 354.882) < 0.1);
  assert.equal(one({ netContents: field("750 mL") }, { netContents: "0.75 L" }).status, "pass");
  assert.equal(one({ netContents: field("355 mL") }, { netContents: "12 FL OZ" }).status, "pass");
  assert.equal(one({ netContents: field("750 mL") }, { netContents: "1 L" }).status, "fail");
});

test("country matches across aliases/codes (Mexico == MX, USA == United States)", () => {
  assert.equal(canonicalCountry("MX"), "mexico");
  assert.equal(canonicalCountry("Product of Mexico"), "mexico");
  assert.equal(canonicalCountry("USA"), "united states");
  assert.equal(one({ countryOfOrigin: field("Mexico") }, { countryOfOrigin: "MX" }).status, "pass");
  assert.equal(one({ countryOfOrigin: field("Product of France") }, { countryOfOrigin: "France" }).status, "pass");
});

test("structured net-contents values from the form parse to mL (authorized fills)", () => {
  assert.equal(parseVolumeMl("1.75 L"), 1750);
  assert.equal(parseVolumeMl("900 mL"), 900);
  assert.equal(parseVolumeMl("187 mL"), 187);
  assert.equal(parseVolumeMl("3 L"), 3000);
  assert.equal(one({ netContents: field("1.75 L") }, { netContents: "1.75 L" }).status, "pass");
});

test("structured ABV value from the form (\"40%\") matches the label", () => {
  const fields = { alcoholContent: field("40% Alc./Vol. (80 Proof)", { abv: 40 }) };
  assert.equal(one(fields, { alcoholContent: "40%" }).status, "pass");
});

test("country dropdown default \"United States\" matches a USA label", () => {
  assert.equal(canonicalCountry("United States"), "united states");
  assert.equal(one({ countryOfOrigin: field("USA") }, { countryOfOrigin: "United States" }).status, "pass");
});

test("brand: case/punctuation normalization passes (STONE'S THROW)", () => {
  const fields = { brandName: field("STONE'S THROW") };
  assert.equal(one(fields, { brandName: "Stone's Throw" }).status, "pass");
});

test("class/type: more-specific designation passes via containment (the reported bug)", () => {
  const fields = { classType: field("Kentucky Straight Bourbon Whiskey") };
  assert.equal(one(fields, { classType: "Straight Bourbon Whiskey" }).status, "pass");
});

test("class/type: genuine mismatch is escalated, not hard-failed", () => {
  const fields = { classType: field("Kentucky Straight Bourbon Whiskey") };
  assert.equal(one(fields, { classType: "London Dry Gin" }).needsJudgment, true);
});

test("ambiguous fields (producer/country) mismatch -> warn (review), not fail", () => {
  // Import label naming the foreign producer while the application claims the importer.
  const r1 = one({ producerName: field("Kaiyo Trg Ltd") }, { producerName: "Park Street Imports" });
  assert.equal(r1.status, "warn");
  const r2 = one({ countryOfOrigin: field("Japan") }, { countryOfOrigin: "France" });
  assert.equal(r2.status, "warn");
});

test("imported address matches the IMPORTER address, not the producer address (Espolòn bug)", () => {
  // The reported bug: a claimed importer address was compared against the label's
  // foreign producer address and mislabeled "Address of bottler/producer".
  const fields = {
    importerName: field("Campari America"),
    importerAddress: field("New York, N.Y."), // importer line (note the punctuation)
    producerAddress: field("Los Altos de Jalisco"), // foreign producer — must NOT be used
  };
  const r = one(fields, { imported: true, producerAddress: "New York, NY" });
  assert.equal(r.status, "pass"); // not "warn" against Jalisco
  assert.equal(r.label, "Importer address"); // not "Address of bottler/producer"
  assert.equal(r.extracted, "New York, N.Y."); // shows the importer address, not the producer's
});

test("imported address falls back to the importer NAME line when no separate address is read", () => {
  const fields = { importerName: field("Imported by Campari America, New York, NY") };
  assert.equal(one(fields, { imported: true, producerAddress: "New York, NY" }).status, "pass");
});

test("imported address mismatch is a soft review, not a hard fail", () => {
  const fields = { importerAddress: field("Miami, FL") };
  assert.equal(one(fields, { imported: true, producerAddress: "New York, NY" }).status, "warn");
});

test("domestic address compares against the PRODUCER address (unchanged behavior)", () => {
  const r = one({ producerAddress: field("Louisville, KY") }, { producerAddress: "Louisville, KY" });
  assert.equal(r.status, "pass");
  assert.equal(r.label, "Address of bottler/producer");
});

test("imported product: matches the IMPORTER line, not the foreign producer (the Kaiyō fix)", () => {
  // Label carries both: producer "Kaiyo Trg Ltd" (Japan) AND importer "Park Street Imports".
  const r = one(
    { producerName: field("Kaiyo Trg Ltd"), importerName: field("Park Street Imports") },
    { producerName: "Park Street Imports", imported: true }
  );
  assert.equal(r.status, "pass");
  assert.equal(r.label, "Importer / responsible party");
  assert.equal(r.extracted, "Park Street Imports");
  assert.match(r.reason, /producer "Kaiyo Trg Ltd"/); // foreign producer surfaced as context
});

test("imported product: no importer line read -> review (confirm importer on label)", () => {
  const r = one(
    { producerName: field("Kaiyo Trg Ltd") }, // only the producer was extracted
    { producerName: "Park Street Imports", imported: true }
  );
  assert.equal(r.status, "warn");
  assert.equal(r.label, "Importer / responsible party");
  assert.match(r.reason, /no U\.S\. importer line/i);
});

test("imported product: importer line differs from claim -> review", () => {
  const r = one(
    { importerName: field("Acme Beverage Imports") },
    { producerName: "Park Street Imports", imported: true }
  );
  assert.equal(r.status, "warn");
  assert.match(r.reason, /differs from claimed/i);
});

test("domestic product: producer keeps the bottler/producer label", () => {
  const r = one({ producerName: field("Old Tom Distillery") }, { producerName: "Old Tom Distillery" });
  assert.equal(r.status, "pass");
  assert.equal(r.label, "Name of bottler/producer");
});

test("missing extracted value fails the match", () => {
  const fields = { brandName: field(null) };
  assert.equal(one(fields, { brandName: "Old Tom Distillery" }).status, "fail");
});

test("no application -> no match results (regulatory-only)", () => {
  assert.deepEqual(compareMatch({ brandName: field("X") }, null), []);
});

test("regulatory: missing warning AND missing required ABV both fail for spirits", () => {
  const fields = {
    brandName: field("Old Tom"),
    classType: field("Bourbon"),
    netContents: field("750 mL"),
    producerName: field("Old Tom Distillery"),
    governmentWarning: { present: false },
  };
  const res = compareRegulatory(fields, "distilled_spirits");
  assert.equal(res.find((r) => r.field === "governmentWarning").status, "fail");
  assert.equal(res.find((r) => r.field === "alcoholContent").status, "fail");
});

test("regulatory does NOT re-report a field the application claims (no contradiction)", () => {
  const { CANONICAL_WARNING } = require("../lib/rules");
  // Model misread the brand (put the class in it); application claims a real brand.
  const fields = {
    brandName: field("Tequila Blanco"),
    classType: field("Tequila Blanco"),
    alcoholContent: field("40% Alc./Vol.", { abv: 40 }),
    netContents: field("750 mL"),
    producerName: field("Some Distillery"),
    governmentWarning: { present: true, text: CANONICAL_WARNING, headingAllCaps: true, appearsBold: true },
  };
  const app = { beverageType: "distilled_spirits", brandName: "Espolon", classType: "Tequila Blanco", alcoholContent: "40%", netContents: "750 mL", producerName: "Some Distillery" };
  const reg = compareRegulatory(fields, "distilled_spirits", app);
  // Brand is verified by the match dimension, so it must NOT appear in regulatory.
  assert.equal(reg.filter((r) => r.field === "brandName").length, 0);
  // The warning is always a regulatory check.
  assert.ok(reg.some((r) => r.field === "governmentWarning"));
});

test("regulatory: net contents is checked against authorized standards of fill", () => {
  const { CANONICAL_WARNING } = require("../lib/rules");
  const labelWith = (net) => ({
    brandName: field("Old Tom"),
    classType: field("Bourbon"),
    alcoholContent: field("45% Alc./Vol.", { abv: 45 }),
    netContents: field(net),
    producerName: field("Old Tom Distillery"),
    governmentWarning: { present: true, text: CANONICAL_WARNING, headingAllCaps: true, appearsBold: true },
  });
  const sof = (fields, bev) => compareRegulatory(fields, bev).find((r) => r.field === "standardOfFill");

  // 750 mL is an authorized spirits fill -> pass.
  assert.equal(sof(labelWith("750 mL"), "distilled_spirits").status, "pass");
  // 720 mL is NOT an authorized size -> warn (not a hard fail).
  assert.equal(sof(labelWith("720 mL"), "distilled_spirits").status, "warn");
  // Form-style "0.75 L" still parses to an authorized 750 mL -> pass.
  assert.equal(sof(labelWith("0.75 L"), "distilled_spirits").status, "pass");
  // 187 mL is an authorized WINE fill -> pass (different list than spirits).
  assert.equal(sof(labelWith("187 mL"), "wine").status, "pass");
  // Malt beverages are exempt -> no standard-of-fill row at all.
  assert.equal(sof(labelWith("12 FL OZ"), "beer"), undefined);
});

test("regulatory: complete compliant spirits label passes", () => {
  const { CANONICAL_WARNING } = require("../lib/rules");
  const fields = {
    brandName: field("Old Tom"),
    classType: field("Bourbon"),
    alcoholContent: field("45% Alc./Vol.", { abv: 45 }),
    netContents: field("750 mL"),
    producerName: field("Old Tom Distillery"),
    governmentWarning: { present: true, text: CANONICAL_WARNING, headingAllCaps: true, appearsBold: true },
  };
  const res = compareRegulatory(fields, "distilled_spirits");
  assert.ok(res.every((r) => r.status === "pass"));
});
