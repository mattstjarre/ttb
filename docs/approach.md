# Approach, Tools, and Trade-offs

This document explains how the prototype works, why each major decision was made, and where
the boundaries are. It is written for a reviewer evaluating engineering and product judgment,
not just whether the app runs.

## 1. The problem, as scoped from the brief

The brief frames the job through stakeholder interviews. The signals that drove the design:

- **Speed is the make-or-break feature.** A previous scanning vendor was abandoned because it
  took 30–40s per label; agents could do five by eye in that time. Target: **~5s per label.**
- **The core task is matching** the label artwork against the application — "is the number on
  the form the same as the number on the label."
- **But it needs judgment**, not blind pattern-matching: "STONE'S THROW" on the label vs
  "Stone's Throw" in the application is obviously the same thing.
- **The Government Health Warning must be exact** — word-for-word, with `GOVERNMENT WARNING:`
  in all caps, not buried or reworded.
- **Batch matters** — importers submit 200–300 applications at once during peak season.
- **The users are not power users** — half the team is 50+; the UI must be obvious.
- **It is a standalone proof-of-concept** — no COLA integration, nothing sensitive stored.

## 2. Verification model

Two independent dimensions (application data is optional):

- **Match** — label values vs. the supplied application values.
- **Regulatory** — label vs. fixed TTB rules (warning presence/exactness/format; required
  fields present per beverage type).

Per-field result: `{ field, status: pass | warn | fail, extracted, expected, confidence, reason }`.

- `pass` — exact or normalized-equal.
- `warn` — normalized-equal with a visible difference, or low extraction confidence (a human
  should glance).
- `fail` — mismatch, or a required field missing/malformed.

## 3. The extract → compare → escalate pipeline

Only the **extract** step calls a vision model. Everything else is deterministic.

1. **Extract** (`backend/verify/lib/extract.js`) — Amazon Nova Lite reads the label image into
   structured JSON: each field's printed value + confidence, and a formatting assessment of the
   warning (`headingAllCaps`, `appearsBold`) plus an `imageQuality` note.
2. **Compare** (`compare.js`, `normalize.js`) — free and auditable. Normalization (NFKC, quote/case
   folding, whitespace) settles the "obviously the same" cases in code — `"STONE'S THROW"` vs
   `"Stone's Throw"` never reaches a model. Two dimensions are produced: **match** (label vs the
   supplied application) and **regulatory** (label vs `rules.js`: verbatim 27 CFR 16.21 warning,
   all-caps heading, required elements by beverage type).
3. **Escalate** (`escalate.js`) — only a match-dimension mismatch that still looks plausibly
   equivalent (high similarity) goes to Claude Haiku for a yes/no judgment (e.g. `"Co."` vs
   `"Company"`). Confirmed-equivalent is treated as a pass, not a flag — honoring the agents'
   request not to flag obvious equivalents.

Result shape per field: `{ field, status: pass | warn | fail, extracted, expected, confidence, reason }`;
the overall verdict is the worst field status.

## 4. Model and cost choices — measured

The default extractor is **Amazon Nova Lite**; the escalation judge is **Claude Haiku 4.5**. Both
run inside **Amazon Bedrock with no outbound calls** to third-party AI endpoints — the right shape
for the agency's locked-down network (the brief notes their firewall blocked the prior vendor's ML
endpoints) and it keeps everything in one AWS account.

The eval harness (`npm run eval`) backs the choice with numbers. On the synthetic set
(`npm run eval -- --bakeoff`):

| Extractor | Verdict accuracy | Field extraction | Avg cost / label | Avg latency |
|---|---|---|---|---|
| **Nova Lite** | 100% | 100% | **$0.0003** | 2.9s |
| Claude Haiku | 100% | 100% | $0.0039 (~13×) | 3.9s |

Nova Lite matches Haiku's accuracy here at ~1/13th the cost and lower latency — so it is the
default, with Haiku held in reserve for genuinely ambiguous cases (and as an optional
"high-accuracy re-check" toggle). Dedicated OCR (Textract / Mistral OCR / Azure DI) was rejected:
it returns unstructured text with no field semantics and weak bold/format detection, so it would
need an LLM mapping step anyway — at which point a single cheap VLM call is simpler, more robust on
imperfect photos, and roughly the same price.

Full pipeline: **~3s per label, well inside the 5-second requirement** the brief makes a hard
constraint (the prior vendor was abandoned at 30–40s).

## 5. Batch processing

A single label runs synchronously (`POST /verify`, <5s). Batch is a throughput problem, not a
latency one — agents submit a set and come back — so:

- **The UI** orchestrates the sync endpoint with a small client-side concurrency pool (3 at a
  time), streaming results in as they finish and sorting flagged labels first, with CSV export.
  Simple, works identically locally and deployed.
- **For production scale** (the 200–300-label peak-season dumps), the stack also provisions the
  async path — S3 → SQS → concurrency-capped worker Lambdas writing to DynamoDB — which decouples
  throughput from any single request and smooths load against the Bedrock account rate quota (the
  real ceiling, not Lambda). The worker reuses the exact same `verify()` core.

Cost/latency levers: Nova Lite by default (not Haiku); client-side image resize to ~1024px (~40%
fewer image tokens); worker concurrency cap + SQS retries/backoff. Prompt caching of the static
instruction + warning-reference block is a clear next optimization for large batches (not yet
enabled).

## 6. Assumptions

- **The brief provides no application schema**, only a label-field example and the TTB required-
  elements list. We defined a minimal application object (brand, class/type, alcohol content, net
  contents, producer, country of origin, beverage type) standing in for the COLA form data — all
  public label fields, no permittee PII.
- **The unit of work is an *application*, not a loose image.** The UI has the agent *pull up an
  application* — its claimed fields and label artwork bundled together (a set of realistic sample
  applications, or upload-your-own) — mirroring how a real COLA application arrives, rather than
  hand-keying values. Since there is no COLA feed to read from (out of scope), the samples stand in
  for that source. Batch is framed as **triage**: clean labels clear automatically, exceptions rise
  to the top. See [`requirements.md`](requirements.md) for the full derivation.
- **Multi-image applications (front/back/neck).** An application can carry several label images. Each
  is extracted in parallel and the fields are **merged** — a value found on *any* image counts — so a
  Government Warning printed on the back label is found even though the front omits it. The result
  notes which image each field came from. (Verifying the front alone would wrongly flag the warning
  missing; the merge is what makes it correct.)
- **Application data is optional.** With it: match + regulatory. Without it: regulatory-only — so a
  label can be checked even with nothing to match against.
- Required-element sets vary by beverage type; ABV is treated as a hard requirement for spirits and
  a soft (warn) one for wine/beer, reflecting the federal exceptions.
- The Government Warning is checked verbatim against 27 CFR 16.21, with the all-caps heading and
  bold emphasis assessed by the vision model.

## 7. Limitations and trade-offs

- **The eval set is synthetic and clean.** Nova Lite and Haiku tie at 100% here; on degraded real
  photography (glare, angle, stylized fonts) they would likely separate — which is exactly what the
  escalation path and the optional high-accuracy toggle are for. A real-image spot-check
  (`fetch-cola-samples.js` + `--dir`) is included; it has no ground truth, so it is qualitative.
- **Hardened against issues found in hands-on testing.** Two real failure modes were fixed and
  regression-tested: the model hallucinating an ABV when none is printed (now forbidden in the
  extraction prompt; the model returns null), and over-strict class/type matching (now numeric for
  ABV and containment-aware + escalated for class/type). Unreadable images return a friendly result
  rather than a 500. The deterministic logic has a unit-test suite (`npm run test`, no Bedrock).
- **Prompt caching is not yet enabled** — the biggest remaining batch cost lever.
- **PDF handling renders the first page only.**
- The result UI shows extracted vs expected values, not bounding-box overlays on the image
  (a noted enhancement).
- Out of scope by design (documented, not built): standards-of-fill, type-size/placement point
  rules, appellation/varietal logic, and any COLA integration.
- Platform authentication (magic-link/Google + guest token caps) is wired separately from the core
  app; the deployed prototype runs in open mode for evaluation.
