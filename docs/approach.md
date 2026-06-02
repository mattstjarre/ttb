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

> _TBD — implementation notes added with the backend._

Only the **extract** step calls a model. Comparison is deterministic and auditable;
escalation to a stronger model happens only for ambiguous or low-confidence cases.

## 4. Model and cost choices

> _TBD — Nova Lite vs Haiku rationale, per-label cost math, and the in-Bedrock /
> no-outbound decision. Backed by the eval harness bake-off._

## 5. Batch processing

> _TBD — sync path for single labels, async S3 → SQS → worker fan-out for batches, and how
> cost/latency are kept in check (Haiku-free by default, prompt caching, image resize)._

## 6. Assumptions

> _TBD — including the self-defined application schema (the brief provides none)._

## 7. Limitations and trade-offs

> _TBD — what was intentionally left out and why._
