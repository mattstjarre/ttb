# Evaluation

How the verification pipeline is measured, what the numbers are, and how to reproduce
them. The goal is to make the accuracy claims auditable rather than asserted — for an
AI system whose job is regulatory screening, "looks right on a demo" is not evidence.

## What is measured

The harness (`npm run eval`) scores a labeled fixture set on five axes, not just an
overall pass/fail rate:

1. **Per-field extraction accuracy** — brand, class/type, ABV, net contents, warning
   presence, warning heading-case, and (on real photos) warning **bold emphasis** are
   each scored against ground truth, so a regression in one field is visible instead of
   being averaged away.
2. **Verdict confusion matrix** — a 3×3 `pass / warn / fail` matrix with per-class
   precision, recall, and F1 (plus macro-F1). This distinguishes the costly error
   (a non-compliant label waved through, i.e. a missed `fail`) from the cheap one
   (a clean label sent for human review).
3. **Government-Warning detection** — treated as a binary classifier (the highest-
   stakes single check) with its own precision / recall / F1.
4. **Confidence calibration** — the model emits a confidence per field; the harness
   bins those and computes **Expected Calibration Error (ECE)**, asking "when the
   model says 0.9, is it right ~90% of the time?". Calibration is what makes the
   `warn`-on-low-confidence behavior trustworthy.
5. **Escalation correctness** — not merely *that* the cheap→smart hand-off fired, but
   **whether the verdict was correct when it did**, plus the share of labels resolved
   in deterministic code with no model call (the cost lever).

The scoring math lives in `eval/score.js` and is **unit-tested directly**
(`eval/score.test.js`, part of `npm test`) so the metrics themselves are verified
without spending a Bedrock call.

## Fixtures

19 owned synthetic labels (`eval/labels.js`), rendered SVG→PNG, each carrying ground
truth and an expected verdict. They are designed to exercise every branch, not to
inflate a number:

- compliant baselines for **spirits, wine, and beer** (required-field rules differ by type);
- normalization (`STONE'S THROW` vs `Stone's Throw`), numeric ABV (`45% (90 Proof)` vs `45%`),
  unit-aware net contents (`1 L` vs `750 mL`), class containment (`Kentucky Straight Bourbon`
  vs `Straight Bourbon`);
- every warning-evasion mode: title-case heading, lowercase heading, reworded, partial
  (clause 1 only), and missing;
- match failures (brand, ABV, net contents) and a soft-field mismatch (producer → `warn`, not `fail`);
- a **glare + rotation** robustness case;
- the **ABV-hallucination** regression (no ABV printed → the model must return null, not invent one).

## Results (representative run)

Bake-off on the 19-fixture set, `npm run eval -- --bakeoff` (the regenerable machine
artifact is written to `eval/output/eval-report.md`):

| Extractor | Verdict accuracy | Field extraction | Macro-F1 | Warning F1 | ECE | Avg cost / label | Avg latency |
|---|---|---|---|---|---|---|---|
| **Nova Lite** (default) | **100%** (19/19) | **100%** (114/114) | 1.000 | 1.000 | 0.059 | **$0.00030** | 3.06s |
| Claude Haiku | 89.5% (17/19) | 99.1% (113/114) | 0.825 | 1.000 | 0.048 | $0.00455 (~15×) | 3.78s |

**Reading the result.** On the earlier, smaller fixture set the two models tied at
100%. Expanding and hardening the set *separated* them: Claude Haiku misread the brand
on the **glare-rotated** label, and that single extraction error cascaded — a brand
mismatch (`pass`→`fail`) plus a producer near-miss resolved to `warn` instead of `pass`.
Nova Lite read all 19 cleanly. So the expanded eval makes the architecture decision
**stronger**, not weaker: the cheap, fast extractor is also the more robust one here, at
~1/15th the cost, and Haiku is held in reserve for genuine ambiguity rather than used as
the default.

**Escalation.** 89% of labels were resolved entirely in deterministic code; the
hand-off fired on only the genuinely ambiguous ~11%, and every verdict it produced was
correct (judgment accuracy 1.000). That is the "judgment without paying for it" design
showing up as a measured number.

**Calibration.** ECE ≈ 0.06. On clean synthetic art the model is uniformly high-
confidence, so calibration is necessarily coarse here — it becomes far more informative
on degraded real photography, which is exactly where the low-confidence→`warn` path
earns its keep.

## Real photographs

Synthetic fixtures validate the pipeline *logic* but say little about the question that
actually matters here: can the extractor read glare, angle, low contrast, and decorative
artwork? So the same five-axis scoring runs on a curated set of **real label photos**.

```bash
node eval/fetch-real-photos.mjs                 # pull the images (S3-hosted; not in the repo)
node eval/run.js --dir ./eval/samples/real-photos
```

**Ground-truth method.** The photos are real product labels (rotated, glare on curved
glass, low-contrast dark-on-dark, decorative wrap). For each, the objective fields —
ABV, net contents, class/type, importer/producer, country — were **independently verified
against authoritative web sources**, not just read off the pixels, so the ground truth is
not merely a second model's transcription (which would launder shared errors into a
falsely-high score). The label artwork is a sample submission stored in S3, so only the
text ground truth (`eval/samples/real-photos/labels.json`) is committed; the images are
fetched on demand. Each image is downscaled to a 1024px max edge before scoring — the
exact transform the production client applies — so the eval reads what the deployed app
sends.

**Results** (5 real photos, Nova Lite):

| Field extraction | Verdict | Warning present / caps / **bold** | Warning F1 | ECE | Avg cost | Avg latency |
|---|---|---|---|---|---|---|
| **94.1%** (32/34) | **100%** (5/5) | **5/5 · 5/5 · 5/5** | 1.000 | 0.040 | $0.00028 | 4.2s |

Per-field: brand 4/4, ABV 5/5, net contents 5/5, warning present/caps/bold 5/5 each;
class/type 3/5 (the soft spot — see below).

**What this measured — and what it found.**

- **The regulatory keystone holds under degradation.** On glare, curved glass, and
  low-contrast photos, the extractor flagged the Government Warning present, all-caps,
  *and bold* correctly every time — the `headingAllCaps`/`appearsBold` flags a small VLM
  is theoretically weakest on. *Caveat:* all five warnings are compliant, so this is a
  true-positive rate, not a false-negative rate; we do not yet have a **real** photo of a
  genuine title-case violation (that case remains synthetic). Bold is also still a model
  self-report — we now *measure* its reliability but do not *independently verify* it
  pixel-by-pixel; an independent verifier is noted as future work, not built.
- **The ABV-hallucination guard holds on a real photo.** On the di Amore back label,
  whose true 21% ABV is printed on a *different* face, the model correctly returned
  `null` rather than inferring the known value.
- **Brand-not-present is handled.** On the Espolòn decorative wrap (class text only, no
  brand wordmark), the model did not hallucinate a brand or promote the class into the
  brand slot; the missing-brand verdict was flagged correctly.
- **Class/type extraction on degraded labels is the measured soft spot** (3/5 exact).
  On the low-contrast Talma label the model tends to read the prominent "Vino Tinto /
  Red Wine" line rather than the small "Garnacha" varietal. This is *why* the pipeline
  treats class/type with containment + escalation downstream rather than exact match — so
  it no longer cascades to a wrong verdict (Talma now resolves to a correct `pass`). The
  per-field exact-match number stays honest about the underlying read.
- **It surfaced — and drove the fix of — a real import-modeling gap.** Auditing the
  samples against the labels (web-verified) showed the address comparison was only
  half-import-aware: a claimed *importer* address was being compared against the label's
  foreign *producer* address and mislabeled "Address of bottler/producer". Extraction now
  captures `importerAddress` separately and the comparison is import-aware (Espolòn's
  "New York, N.Y." importer line now matches the claim and is labeled "Importer address").
  The sample ground truth was also corrected — for imported products the responsible party
  is the U.S. importer, and wine class/type carries the appellation (e.g. "Garnacha, Vino
  de la Tierra de Castilla").
- **Calibration is now informative.** On real photos confidence spreads out, and ECE is
  ≈0.038 — Nova is well-calibrated here (states ~0.95, achieves ~0.94), which is what
  makes the low-confidence→`warn` path trustworthy on the inputs that matter.

**Limitation — sample size.** n = 5 is a foundation, not a verdict. Scaling to 15–20
web-verified real photos (including a real title-case-violation warning to make the
caps/bold test two-sided) is the next increment; the harness, ground-truth format, and
fetch path now support it directly.

## Reproduce

```bash
npm test                      # unit-tests the scoring math + deterministic pipeline (no Bedrock)
npm run eval                  # score the synthetic set on the default extractor (Nova Lite)
npm run eval -- --bakeoff     # Nova Lite vs Claude Haiku, all five axes per model
```

Requires AWS credentials with Bedrock access (Nova Lite, Nova Micro, Claude Haiku) in
`us-east-1`. Reports are written to `eval/output/` (git-ignored; regenerable).
