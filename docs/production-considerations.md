# Production Considerations (Not Built for This Prototype)

The brief is explicit that this is a standalone proof-of-concept and that nothing sensitive
is stored "for this exercise." This document records what a *production* deployment would
have to address — so the gap between prototype and production is a deliberate, understood
choice rather than an oversight.

## PII and data sensitivity

A finding worth stating plainly: **an alcohol label itself contains no PII.** Everything on
it — brand, class/type, alcohol content, net contents, bottler name/address, country of
origin, warning — is public commercial information printed on a product sold on a shelf.

PII, where it exists, lives in the **COLA application** (permittee contact, permit/registry
number, signature). This prototype does **not** integrate with COLA and defines its own
minimal application schema containing only the public label fields — so nothing it processes
or stores is sensitive.

Production, handling real COLA data, would need:

- Encryption at rest and in transit (the latter is already standard via CloudFront/HTTPS).
- A document-retention schedule aligned to federal records policy, not a convenience TTL.
- Access controls and audit logging on who viewed which application.

## Retention (prototype vs production)

- **Prototype:** images and results carry a short TTL (~7 days, S3 lifecycle + DynamoDB TTL),
  optimized for reviewer UX with automatic teardown — appropriate because nothing stored is
  sensitive.
- **Production:** retention driven by policy, not UX; explicit deletion workflows; legal hold.

## Security posture (what the prototype already does)

Security was treated as a build requirement, not a production deferral. The prototype ships with:

- **Private origin + OAC.** The frontend S3 bucket blocks all public access and is readable only
  by CloudFront through Origin Access Control with a least-privilege bucket policy; non-TLS access
  is denied at the bucket. There is no public website endpoint.
- **Security headers on every response** — HSTS (2-year max-age, `includeSubDomains`), a restrictive
  Content-Security-Policy (`default-src 'self'`, no framing, locked `base-uri`/`form-action`,
  `object-src 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and a strict
  referrer policy. Set via a CloudFront response-headers policy.
- **CORS that fails closed** — a configured allow-list is never widened to `*`; an unknown origin is
  refused a usable `Access-Control-Allow-Origin` (unit-tested).
- **Locked-down uploads** — the label-image bucket is block-all-public with a 7-day lifecycle; the
  results table carries a short TTL. Least-privilege IAM scopes each Lambda to exactly the Bedrock
  model ARNs, table, queue, and bucket it needs.

What a production rollout would add on top:

- **AWS WAF** in front of CloudFront/API Gateway (rate limiting, bot/abuse rules, geo controls).
- A **nonce- or hash-based CSP** to drop `'unsafe-inline'` for scripts/styles (the static export
  currently emits a small inline bootstrap), plus Subresource Integrity.
- **HSTS preload** registration once the parent domain is committed (the prototype sets
  `includeSubDomains` but not `preload`, to stay conservative on a shared domain).
- Centralized audit logging, alerting, and dependency/secret scanning in CI.

## Network and deployment constraints

The brief notes the agency's network blocks outbound traffic to many domains, and that the
prior vendor's ML features failed because the firewall blocked their endpoints.

- This prototype runs **all inference inside Amazon Bedrock** — no calls to third-party AI
  endpoints — which is the right shape for a locked-down network.
- A real deployment on the agency's stack (Azure, per the brief) would map to **Azure OpenAI
  / Azure AI** behind the same firewall, or a VPC-private inference endpoint.

## Compliance and certification

- FedRAMP authorization, ATO, and the associated paperwork are out of scope for a prototype
  but would gate any production rollout.
- No COLA integration: the brief explicitly excludes it ("a whole different beast with its
  own authorization requirements").

## Scale

- Real volume is ~150,000 applications/year. The architecture (stateless Lambda extraction,
  SQS-buffered batch) scales horizontally; the practical ceiling is the Bedrock account
  rate quota, which is a request-an-increase problem, not an architecture problem.
