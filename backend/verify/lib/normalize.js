"use strict";

// Deterministic, auditable text normalization. This is where most of the
// "judgment" lives without paying a model: "STONE'S THROW" vs "Stone's Throw"
// collapse to the same string here, so they never get flagged as a mismatch.

function normalizeText(input) {
  if (input == null) return "";
  return String(input)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "") // strip diacritics/accents (Kaiyō -> kaiyo, Espolòn -> espolon)
    .replace(/[‘’ʼ‛`]/g, "'") // curly/odd apostrophes -> '
    .replace(/[“”]/g, '"') // curly quotes -> "
    .replace(/[–—]/g, "-") // en/em dash -> hyphen
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'".%/()-]/gu, " ") // drop stray symbols, keep meaningful ones
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/g, ""); // trailing period/space
}

// Levenshtein distance (small strings; iterative two-row).
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

// 0..1 similarity on normalized strings.
function similarity(a, b) {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na && !nb) return 1;
  if (!na || !nb) return 0;
  const dist = levenshtein(na, nb);
  return 1 - dist / Math.max(na.length, nb.length);
}

// Exact-after-normalization equality.
function normalizedEqual(a, b) {
  return normalizeText(a) === normalizeText(b);
}

module.exports = { normalizeText, similarity, normalizedEqual, levenshtein };
