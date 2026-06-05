# TTB Label Verification

AI-powered verification of alcohol beverage labels against application data and TTB
labeling requirements. Built as a take-home prototype: a standalone, single-purpose web
app that an agent can use to check a label image in a few seconds — and to batch-check
hundreds at once.

**Live demo:** https://ttb.stjarre.com — sign-in gated. Evaluators are sent a no-sign-in
**guest link** directly; it opens a capped session. The link is intentionally kept out of
this public README so the shared token budget isn't drained before reviewers use it.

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

## Screenshots

| 1. Pull up an application | 2. Application + label | 3. Verified result |
|---|---|---|
| ![Pick a sample application or upload your own](docs/screenshots/01-pull-up-application.png) | ![Structured claimed-values form beside the label artwork](docs/screenshots/02-review.png) | ![Per-field pass/warn/fail with a recommended decision](docs/screenshots/03-result.png) |

The reviewer pulls up an application — label artwork plus the claimed values — and gets a
recommended decision (*approve / agent review / return for correction*) with a per-field
breakdown of label-vs-application match and TTB requirements, in ~3 seconds.

## Documentation

| Doc | Read it for |
|---|---|
| [`docs/requirements.md`](docs/requirements.md) | The functional spec, derived line-by-line from the brief's stakeholder interviews. |
| [`docs/approach.md`](docs/approach.md) | How it works and **why** — model/cost choices, the extract→compare→escalate pipeline, assumptions, trade-offs, and the security/accessibility hardening. |
| [`docs/evaluation.md`](docs/evaluation.md) | How accuracy is measured (five axes) and the current numbers. |
| [`docs/production-considerations.md`](docs/production-considerations.md) | What a real production deployment would add (PII, retention, FedRAMP, scale) — deliberately not built here. |

The rest of this README is the quick start: what it does (above), architecture, and how to
run, test, and deploy it.

## Why these choices (short version)

- **~5s response is a hard requirement** (a prior vendor pilot was abandoned at 30–40s), so
  the default extractor is a fast, cheap vision model with deterministic comparison logic.
- **Cheap by default, smart when needed:** Amazon Nova Lite (vision) extracts every label;
  genuinely hard or low-confidence cases escalate to Claude Haiku. All inference runs inside
  Amazon Bedrock — no outbound calls to third-party AI endpoints.
- **Judgment without paying for it:** exact and normalized matches ("STONE'S THROW" vs
  "Stone's Throw") are settled in deterministic, auditable code; the model is only asked to
  judge genuinely ambiguous cases.

The full reasoning, trade-offs, and limitations are in [`docs/approach.md`](docs/approach.md).

## Architecture

| Layer | Technology |
|---|---|
| Infrastructure | AWS CDK (TypeScript) — parameterized, self-contained stack |
| AI | Amazon Bedrock — Nova Lite (extract) + Haiku 4.5 (escalation) |
| Backend | AWS Lambda (Node.js 24, JavaScript) |
| Batch | S3 → SQS → concurrency-capped worker Lambdas |
| Frontend | Next.js 16 (React 19), static export |
| Hosting | Private S3 + CloudFront (OAC, security-headers policy: HSTS/CSP/nosniff/frame/referrer) |
| Data | DynamoDB (results / batch jobs), short-TTL |

```
ttb/
├── frontend/   Next.js upload + results UI (static export)
├── backend/    verification Lambda (extract → compare → escalate) + batch worker
├── infra/      parameterized AWS CDK stack
├── eval/       accuracy harness + synthetic/real test labels
└── docs/       requirements · approach · evaluation · production considerations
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

**Deployment is automated and `main`-only.** The `deploy` job in
[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs CDK + frontend deploys on every
push to `main` (and on manual dispatch), but **only after the test and build gates pass**.
There are no manual production deploys — the live site always reflects `main`.

One-time setup (repo Settings → Secrets and variables → Actions):

| Kind | Name | Value |
|---|---|---|
| Variable | `DEPLOY_ENABLED` | `true` (the deploy job is skipped until this is set) |
| Variable | `DOMAIN_NAME` / `SUBDOMAIN` | `stjarre.com` / `ttb` (omit `DOMAIN_NAME` for a standalone deploy) |
| Variable | `MAIN_TABLE` / `SESSIONS_TABLE` | `dashboard-main` / `dashboard-sessions` |
| Variable | `AWS_REGION` | `us-east-1` |
| Secret | `AWS_DEPLOY_ROLE_ARN` | IAM role assumed via GitHub OIDC (no static keys); trust policy scoped to this repo's `main`, permissions to deploy the stack |
| Secret | `CERTIFICATE_ARN` | the ACM certificate ARN (a secret so the account id never lands in the workflow file or logs) |

The CDK stack is parameterized by context: with the domain vars set it deploys the platform
configuration (`ttb.stjarre.com`, shared auth); with them omitted it deploys standalone
(default CloudFront URL, `AUTH_MODE=open`).

The same npm scripts the job runs (`cdk deploy …`, `node scripts/deploy-frontend.mjs`,
`npm run seed:tool` for the one-time tool registration) remain available for local/standalone
use, but production deploys go through the workflow.

**Live demo:** https://ttb.stjarre.com — evaluators receive a no-sign-in guest link separately
(kept out of this public repo).

## Testing & evaluation

```bash
npm run test    # unit tests — deterministic logic + eval scoring math. No Bedrock, <1s.
npm run smoke   # 2 synthetic labels through the full pipeline (compliant + broken). Needs Bedrock.
npm run eval    # 19 ground-truthed synthetic labels; five-axis scoring. Needs Bedrock.
npm run eval -- --bakeoff   # Nova Lite vs Claude Haiku, scored on every axis.
```

- **Unit tests** (`backend/verify/test/` + `eval/`) cover the judgment cases (STONE'S THROW family),
  warning-evasion detection (title-case / lowercase / partial / reworded / missing), required-field
  logic, numeric ABV matching, class/type containment, brand/class misassignment, the CORS
  fail-closed rule, and the eval scoring math itself — all free and CI-friendly (53 tests).
- **Eval harness** (`eval/`) scores **per-field extraction accuracy, a pass/warn/fail confusion
  matrix, Government-Warning precision/recall, confidence calibration (ECE), and escalation
  correctness**, with a Nova-vs-Haiku bake-off and a `--dir` mode that scores real photos when
  hand-labeled ground truth is supplied. Methodology and current numbers (Nova Lite **100%/100%**,
  macro-F1 1.000) are in [`docs/evaluation.md`](docs/evaluation.md).

## Security & accessibility

Treated as requirements, not polish (both are explicit in the brief). Private S3 + CloudFront OAC,
a CSP/HSTS security-headers policy, fail-closed CORS, and bounded client requests; skip link,
keyboard focus rings, ARIA-wired forms, and scoped tables on a USWDS-derived high-contrast UI.
Details in [`docs/approach.md`](docs/approach.md) §8 and
[`docs/production-considerations.md`](docs/production-considerations.md).

## License

MIT — see [LICENSE](LICENSE).
