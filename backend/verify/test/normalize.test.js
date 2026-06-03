"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const { normalizeText, normalizedEqual, similarity } = require("../lib/normalize");

test("normalizedEqual: case + curly apostrophes (Dave's STONE'S THROW case)", () => {
  assert.ok(normalizedEqual("STONE'S THROW", "Stone's Throw"));
  assert.ok(normalizedEqual("Stone’s Throw", "Stone's Throw")); // curly apostrophe
});

test("normalizedEqual: diacritics/accents are folded (Kaiyō, Espolòn)", () => {
  assert.ok(normalizedEqual("KAIYŌ", "Kaiyo"));
  assert.ok(normalizedEqual("Espolòn", "Espolon"));
});

test("normalizedEqual: whitespace, units, trailing period", () => {
  assert.ok(normalizedEqual("750 mL", " 750   ml "));
  assert.ok(normalizedEqual("Old Tom Distillery.", "old tom distillery"));
});

test("normalizedEqual: genuinely different values are not equal", () => {
  assert.ok(!normalizedEqual("Old Tom Distillery", "Eagle Ridge Distillery"));
  assert.ok(!normalizedEqual("Vodka", "Bourbon"));
});

test("similarity: bounds and ordering", () => {
  assert.equal(similarity("abc", "abc"), 1);
  assert.equal(similarity("", ""), 1);
  assert.ok(similarity("Bourbon Whiskey", "Bourbon Whisky") > 0.85); // typo
  assert.ok(similarity("Vodka", "Bourbon") < 0.5);
});

test("normalizeText: strips diacritics-insensitively and collapses", () => {
  assert.equal(normalizeText("  Hello,   WORLD!! "), "hello world");
});
