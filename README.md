# TTB Label Verification

AI-powered verification of alcohol beverage labels against application data and TTB
labeling requirements. Built as a take-home prototype: a standalone, single-purpose web
app that an agent can use to check a label image in a few seconds — and to batch-check
hundreds at once.

> **Status:** scaffolding in progress. Setup/run instructions below are filled in as the
> corresponding pieces land.

---

## What it does

A reviewer uploads a label image (and, optionally, the claimed application values). The app:

1. **Extracts** the label's fields with a vision model (brand, class/type, alcohol content,
   net contents, bottler name/address, country of origin, government warning).
2. **Verifies** along two independent dimensions:
   - **Match** — do the label's values match what was claimed in the application?
   - **Regulatory** — does the label satisfy TTB rules (the Government Health Warning is
     present, exact, and correctly formatted; required fields are present)?
3. **Returns** a per-field result — `pass` / `warn` / `fail` with the extracted value, the
   expected value, a confidence score, and a one-line reason — in about five seconds.

It also handles **batch uploads** (hundreds of labels), surfacing flagged labels first and
exporting results to CSV.

## Why these choices (short version)

- **~5s response is a hard requirement** (a prior vendor pilot was abandoned at 30–40s), so
  the default extractor is a fast, cheap vision model with deterministic comparison logic.
- **Cheap by default, smart when needed:** Amazon Nova Lite (vision) extracts every label;
  genuinely hard or low-confidence cases escalate to Claude Haiku. All inference runs inside
  Amazon Bedrock — no outbound calls to third-party AI endpoints.
- **Judgment without paying for it:** exact and normalized matches ("STONE'S THROW" vs
  "Stone's Throw") are settled in deterministic, auditable code; the model is only asked to
  judge genuinely ambiguous cases.

Full reasoning, trade-offs, and limitations live in [`docs/approach.md`](docs/approach.md).
The production posture (PII, retention, FedRAMP, network constraints) — intentionally *not*
built for this prototype — is in [`docs/production-considerations.md`](docs/production-considerations.md).

## Architecture

| Layer | Technology |
|---|---|
| Infrastructure | AWS CDK (TypeScript) — parameterized, self-contained stack |
| AI | Amazon Bedrock — Nova Lite (extract) + Haiku 4.5 (escalation) |
| Backend | AWS Lambda (Node.js 24, JavaScript) |
| Batch | S3 → SQS → concurrency-capped worker Lambdas |
| Frontend | Next.js 16 (React 19), static export |
| Hosting | S3 + CloudFront |
| Data | DynamoDB (results / batch jobs), short-TTL |

```
ttb/
├── frontend/   Next.js upload + results UI (static export)
├── backend/    verification Lambda (extract → compare → escalate) + batch worker
├── infra/      parameterized AWS CDK stack
├── eval/       accuracy harness + synthetic/real test labels
└── docs/       approach + production considerations
```

## Setup

> _TBD — added with the infra and app code._

```bash
npm install
```

## Run locally

> _TBD — added with the frontend. Local mode runs without auth (`AUTH_MODE=open`)._

## Deploy

> _TBD — added with the infra. `npm run deploy` provisions the stack; a deployed URL is
> provided for evaluation._

## Evaluation harness

> _TBD — added with `eval/`. Scores extraction accuracy against ground-truth labels and
> compares Nova Lite vs Haiku._

## License

MIT — see [LICENSE](LICENSE).
