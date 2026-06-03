# TTB Label Verification

AI-powered verification of alcohol beverage labels against application data and TTB
labeling requirements. Built as a take-home prototype: a standalone, single-purpose web
app that an agent can use to check a label image in a few seconds — and to batch-check
hundreds at once.

> **Status:** scaffolding in progress. Setup/run instructions below are filled in as the
> corresponding pieces land.

---

## What it does

A reviewer **pulls up an application** — its label artwork plus the values the applicant
claimed (pick one of the bundled sample applications, or upload a label of your own). The app:

1. **Extracts** the label's fields with a vision model (brand, class/type, alcohol content,
   net contents, bottler name/address, country of origin, government warning) — across **all** of
   the application's images (front/back/neck), merging them so a warning on the back is found.
2. **Verifies** along two independent dimensions:
   - **Match** — do the label's values match what was claimed in the application?
   - **Regulatory** — does the label satisfy TTB rules (the Government Health Warning is
     present, exact, and correctly formatted; required fields are present)?
3. **Returns** a recommended decision — *approve / agent review / return for correction* — with a
   per-field `pass` / `warn` / `fail` breakdown (extracted value, claimed value, confidence,
   reason), in about five seconds.

It also handles **batch triage** (hundreds of labels): clean labels are cleared automatically and
the ones needing a human rise to the top, with a cleared/needs-review summary and CSV export.

The functional spec, read straight from the brief, is in
[`docs/requirements.md`](docs/requirements.md).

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

Requires Node.js 24+ and AWS credentials with Amazon Bedrock access (Nova Lite, Nova Micro,
Claude Haiku) in `us-east-1`.

```bash
npm install                  # root tooling (sharp, for the eval harness)
( cd infra && npm install )  # CDK
( cd backend/verify && npm install )   # Lambda runtime deps (bundled at deploy time)
( cd frontend && npm install )         # Next.js app
```

## Run locally

```bash
# Backend pipeline smoke test (renders 2 labels, runs the full verify() pipeline):
npm run smoke

# Frontend dev server (point it at a deployed API, or run AUTH_MODE=open):
cd frontend && NEXT_PUBLIC_API_URL=<api-url> npm run dev
```

## Deploy

The CDK stack is parameterized by context. With no context it deploys standalone (default
CloudFront URL, no login). With a domain + shared table it deploys to a subdomain with the
platform auth pattern.

```bash
# Standalone (fresh account): default CloudFront URL, AUTH_MODE=open
npm run deploy:infra
npm run deploy:frontend

# Platform deploy (this project): ttb.stjarre.com on the *.stjarre.com cert,
# gated by the shared stjarre auth (magic-link/Google + guest token caps).
# Omit -c mainTableName/-c sessionsTableName to stay in open mode for evaluation.
cd infra && npx cdk deploy --require-approval never --outputs-file cdk-outputs.json \
  -c domainName=stjarre.com -c subdomain=ttb \
  -c certificateArn=arn:aws:acm:us-east-1:<account>:certificate/<id> \
  -c mainTableName=dashboard-main -c sessionsTableName=dashboard-sessions
cd .. && npm run deploy:frontend
npm run seed:tool   # register the "Label Verification" tool (one-time)
```

`deploy:frontend` reads `infra/cdk-outputs.json`, builds the SPA against the deployed API,
syncs to S3, and invalidates CloudFront.

**Live demo:** https://ttb.stjarre.com

## Testing & evaluation

```bash
npm run test    # unit tests — deterministic logic (normalize/compare/rules). No Bedrock, <1s.
npm run smoke   # 2 synthetic labels through the full pipeline (compliant + broken). Needs Bedrock.
npm run eval    # 13 ground-truthed synthetic labels; scores extraction + verdict accuracy.
npm run eval -- --bakeoff   # Nova Lite vs Claude Haiku comparison.
```

- **Unit tests** (`backend/verify/test/`) cover the judgment cases (STONE'S THROW family),
  warning-evasion detection (title-case / partial / reworded / missing), required-field logic,
  numeric ABV matching, and class/type containment — all free and CI-friendly.
- **Eval harness** (`eval/`) scores extraction accuracy and verdict correctness against ground
  truth, with a Nova-vs-Haiku bake-off and a `--dir` mode for real public COLA images. The
  fixtures include regression cases for issues found in hands-on testing (ABV hallucination on
  unlabeled bottles; over-strict class/type matching).

## License

MIT — see [LICENSE](LICENSE).
