"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const { mergeFields } = require("../lib/verify");

const f = (value, conf = 0.9, extra = {}) => ({ value, confidence: conf, ...extra });

test("mergeFields: brand stuffed with a class designation is dropped, fuller class recovered (Espolòn)", () => {
  // Stylized label: the model couldn't read "Espolòn", so it put the class in the
  // brand slot ("TEQUILA BLANCO") and a shorter class ("TEQUILA").
  const { merged } = mergeFields([
    { brandName: f("TEQUILA BLANCO"), classType: f("TEQUILA") },
  ]);
  assert.equal(merged.brandName.value, null); // bogus brand dropped -> match flags "brand not found"
  assert.equal(merged.classType.value, "TEQUILA BLANCO"); // fuller designation recovered as class
});

test("mergeFields: a real brand that contains a class word is kept", () => {
  const { merged } = mergeFields([
    { brandName: f("Tequila Ocho"), classType: f("Tequila Blanco") },
  ]);
  assert.equal(merged.brandName.value, "Tequila Ocho"); // distinctive brand survives
});

test("mergeFields: a brand with a number is kept", () => {
  const { merged } = mergeFields([{ brandName: f("1800"), classType: f("Tequila") }]);
  assert.equal(merged.brandName.value, "1800");
});

test("mergeFields: importer line merges across images (front has none, back has it)", () => {
  const { merged } = mergeFields([
    { brandName: f("Kaiyō"), classType: f("Whisky") }, // front, no importer
    { importerName: f("Park Street Imports"), producerName: f("Kaiyo Trg Ltd") }, // back
  ]);
  assert.equal(merged.importerName.value, "Park Street Imports");
  assert.equal(merged.producerName.value, "Kaiyo Trg Ltd");
  assert.equal(merged.brandName.value, "Kaiyō");
});
