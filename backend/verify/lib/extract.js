"use strict";

// Extraction step — the only part of the pipeline that calls a vision model.
// Amazon Nova Lite reads the label image and returns structured fields plus a
// formatting assessment of the Government Warning. Comparison and judgment are
// done downstream in code (compare.js / escalate.js).

const { converse, parseJsonObject, imageFormatFor } = require("./bedrock");

const EXTRACT_MODEL = process.env.EXTRACT_MODEL || "us.amazon.nova-lite-v1:0";

const SYSTEM = `You are a TTB (Alcohol and Tobacco Tax and Trade Bureau) label-reading assistant.
You read an alcohol beverage label image and transcribe exactly what is printed — you do not
correct, infer, or "clean up" values. Report only what is visually present.`;

const INSTRUCTIONS = `Extract the following from the label image and respond with ONLY a JSON object
(no prose, no markdown fence) matching this schema:

{
  "brandName":        { "value": string|null, "confidence": 0.0-1.0 },
  "classType":        { "value": string|null, "confidence": 0.0-1.0 },
  "alcoholContent":   { "value": string|null, "abv": number|null, "proof": number|null, "confidence": 0.0-1.0 },
  "netContents":      { "value": string|null, "confidence": 0.0-1.0 },
  "producerName":     { "value": string|null, "confidence": 0.0-1.0 },
  "importerName":     { "value": string|null, "confidence": 0.0-1.0 },
  "producerAddress":  { "value": string|null, "confidence": 0.0-1.0 },
  "importerAddress":  { "value": string|null, "confidence": 0.0-1.0 },
  "countryOfOrigin":  { "value": string|null, "confidence": 0.0-1.0 },
  "beverageTypeGuess": "distilled_spirits"|"wine"|"beer"|"unknown",
  "governmentWarning": {
    "present": boolean,
    "text": string|null,            // transcribe the FULL warning VERBATIM, including "GOVERNMENT WARNING:"
    "headingAllCaps": boolean,       // is the literal text "GOVERNMENT WARNING:" printed in ALL CAPITALS?
    "appearsBold": boolean,          // does the warning appear bold / heavier weight than surrounding text?
    "confidence": 0.0-1.0
  },
  "imageQuality": { "legible": boolean, "issues": string[] }  // e.g. ["glare","angle","blur","low_resolution"]
}

Rules:
- "value" is the literal printed text. Use null (not "") when a field is absent.
- Assign each value to the CORRECT field. Never put one field's information into another, and never
  reuse the same text for two different fields.
- brandName is the product's DISTINCT BRAND NAME only — not the class/type designation, the beverage
  type, the country, or the producer/importer/distillery name. If no distinct brand name is visibly
  printed on this image, return null for brandName (do not substitute the class/type or maker).
- For classType, capture the class/type designation — what the product IS. For wine that is the
  grape varietal (e.g. "Cabernet Sauvignon", "Garnacha") or a generic class ("Red Wine", "White
  Wine", "Rosé Wine"); for spirits the full class (e.g. "Kentucky Straight Bourbon Whiskey",
  "Tequila Blanco"). Do NOT use a geographic appellation or region of origin (e.g. "Vino de la
  Tierra de Castilla", "Napa Valley", "Rioja", "Vin de France") as the class/type — an appellation
  states WHERE the wine is from, which is a separate label element, not what class it is. If the
  label shows both a class/varietal and an appellation, return the class/varietal, not the appellation.
- producerName is the party that MADE the product — the bottler/distiller/producer
  ("Produced by …", "Distilled & Bottled by …", "Bottled by …"). On an imported product
  this is frequently the FOREIGN producer (e.g. "Produced by Kaiyo Trg Ltd, Osaka, Japan").
- importerName is the U.S. importer / responsible party, captured SEPARATELY whenever the
  label names one ("Imported by …", "Sole US Importer …", "Imported & Bottled by …"). Keep it
  distinct from producerName — never put the same line in both. Return null when the label has
  no importer statement (a domestic product usually won't have one).
- producerAddress is the PRODUCER's address (city/State or city/country on the producer line).
  importerAddress is the U.S. IMPORTER's address — the city and State on the "Imported by …"
  line (e.g. "New York, NY"), captured separately from producerAddress. On an imported product
  the two are different places (a foreign producer address and a U.S. importer address); never
  reuse one for the other. Return null for importerAddress when no importer line is present.
- For countryOfOrigin, the stated country of origin (e.g. "Product of France"); if there is no explicit
  statement but the producer/importer address names a foreign country, use that country.
- CRITICAL — do not invent or infer. Only report what is VISIBLY PRINTED on the label. If a field
  is not printed, return null. Never guess, calculate, or fill in a plausible value.
- For alcoholContent: only report abv/proof if they are actually printed. Do NOT derive ABV from
  proof, or proof from ABV, or estimate either from the class/type. alcoholContent is the alcohol
  STRENGTH only (e.g. "40% Alc./Vol.", "90 Proof") — it is NEVER the net contents or container size.
  Do not put a volume such as "750 mL", "75 cL", or "12 FL OZ" in alcoholContent. If no alcohol
  strength is printed, set value, abv, and proof all to null — do not make one up.
- Transcribe governmentWarning.text exactly as printed, preserving wording. Set headingAllCaps
  to false if the heading is title-case or lowercase (e.g. "Government Warning:"). If only part of the
  statutory warning is present, transcribe exactly what is there (do not complete it).
- confidence reflects how clearly you could read that field; use a low value when unsure or guessing.`;

async function extract(imageBytes, mimeType, modelId = EXTRACT_MODEL) {
  const format = imageFormatFor(mimeType);
  const { text, usage, costUsd, latencyMs } = await converse({
    modelId,
    system: SYSTEM,
    content: [
      { text: INSTRUCTIONS },
      { image: { format, source: { bytes: imageBytes } } },
    ],
    maxTokens: 1200,
    temperature: 0,
  });

  const parsed = parseJsonObject(text);
  if (!parsed) {
    const err = new Error("Extraction did not return parseable JSON");
    err.raw = text;
    throw err;
  }
  return {
    fields: parsed,
    model: modelId,
    usage,
    costUsd,
    latencyMs,
  };
}

module.exports = { extract, EXTRACT_MODEL };
