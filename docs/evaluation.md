# Evaluation

How the verification pipeline is measured, what the numbers are, and how to reproduce
them. The goal is to make the accuracy claims auditable rather than asserted — for an
AI system whose job is regulatory screening, "looks right on a demo" is not evidence.

## What is measured

The harness (`npm run eval`) scores a labeled fixture set on five axes, not just an
overall pass/fail rate:

1. **Per-field extraction accuracy** — brand, class/type, ABV, net contents, warning
   presence, and warning heading-case are each scored against ground truth, so a
   regression in one field is visible instead of being averaged away.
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

Synthetic fixtures are clean by construction. The harness also scores **real photos**
when hand-labeled ground truth is supplied:

```bash
# Qualitative (verdict + flags only — the honest default for unlabeled photos):
npm run eval -- --dir ./eval/samples/cola

# Scored: drop a labels.json next to the images and the same five-axis scoring runs.
#   labels.json: { "front.jpg": { groundTruth: {...}, application: {...}|null,
#                                  expect: { overall: "pass"|"warn"|"fail" } }, ... }
```

The committed numbers above are synthetic; a curated, hand-labeled real-photo set is the
clear next investment, and the scoring path for it already exists.

## Reproduce

```bash
npm test                      # unit-tests the scoring math + deterministic pipeline (no Bedrock)
npm run eval                  # score the synthetic set on the default extractor (Nova Lite)
npm run eval -- --bakeoff     # Nova Lite vs Claude Haiku, all five axes per model
```

Requires AWS credentials with Bedrock access (Nova Lite, Nova Micro, Claude Haiku) in
`us-east-1`. Reports are written to `eval/output/` (git-ignored; regenerable).
