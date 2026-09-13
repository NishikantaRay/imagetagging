# 18 — The Cascade

*Part VI — Production*

---

The cascade is how the three model types compose in production. It's also where the business
model lives, so this lesson is as much about economics as engineering.

## The flow

```
image
  │
  ▼
quality gate ──── unusable ──► reject, don't charge
  │
  ▼
category classifier ──► determines which attributes apply
  │
  ▼
embed (SigLIP, frozen, ~30ms)
  │
  ▼
heads predict all attributes (~5ms total)
  │
  ├─ conf ≥ accept  ──────────────► auto_accept          (~70%)
  ├─ conf < abstain ──────────────► unknown, no queue    (~10%)
  └─ between ──► VLM (1-3s, $$)    (~20%)
                  │
                  ├─ VLM confident ──► accept
                  └─ VLM unsure ─────► human review queue (~3%)
                                          │
                                          ▼
                                     new label ──► retrain
```

Each stage is cheaper than the next and handles most of the volume. That's the whole design
principle: **spend expensive compute only on the hard cases.**

## Why the ordering matters

**Quality gate first.** Rejecting a size chart costs almost nothing; running it through a VLM
costs real money and produces garbage. Cheapest filter first.

**Category before attributes.** You can't ask for a neckline without knowing whether the
product has one. Get this wrong and every downstream attribute is wrong — which makes
category accuracy disproportionately important. Measure it separately and hold it to a higher
bar than any individual attribute.

**Heads before VLM.** The heads are 200× faster and effectively free. Every prediction they
handle confidently is money saved.

## The economics

Assume 100,000 images and $0.005 per VLM call.

**Pure VLM wrapper:**
```
100,000 × $0.005 = $500       every time, forever
```

**Cascade at launch (30% VLM):**
```
30,000 × $0.005 = $150
```

**Cascade after six months of corrections (8% VLM):**
```
8,000 × $0.005 = $40
```

Same output quality — better, actually, since the heads have improved. **92% cost reduction**
against the naive approach.

If you charge $0.02/image, your gross margin goes from 75% to 92% over that period, with no
price change. That's the flywheel expressed in money.

## Why this is the moat

A competitor wrapping a VLM ships in a weekend. They cannot follow you here, because:

**The labeled dataset is the asset, not the code.** Every correction is proprietary. After a
year you have hundreds of thousands of human-verified labels on real catalog imagery. That is
not purchasable.

**Their costs are structurally fixed.** No accumulating data means no improving heads means
permanent VLM pricing.

**Switching costs compound.** A customer's corrections improved *their* accuracy. Leaving
means starting over.

**You can undercut them profitably.** At 8% VLM routing you can price below their cost floor.

Publish your architecture if you like. The dataset is what they can't copy.

## Per-attribute routing

Don't route the whole image. Route per attribute.

```python
def route(prediction, thresholds):
    needs_vlm = [name for name, p in prediction.items()
                 if thresholds[name]["abstain"] <= p["confidence"] < thresholds[name]["accept"]]
    if not needs_vlm:
        return prediction

    vlm_result = call_vlm(image, attributes=needs_vlm)   # ask about these only
    for name in needs_vlm:
        prediction[name] = {**vlm_result[name], "source": "vlm"}
    return prediction
```

An image might be confident on `pattern` and `color` but uncertain on `fit`. Asking the VLM
about `fit` alone costs fewer tokens than asking about everything.

Keep `source` accurate per attribute. Provenance is per-value, not per-image.

## Batching the cascade

For batch jobs the cascade reshapes into stages over the whole set rather than per-image:

```python
def process_batch(image_paths):
    usable = quality_gate_batch(image_paths)          # cheap, parallel
    vectors = embed_batch(usable, batch_size=64)      # GPU-efficient
    preds = heads_predict_batch(vectors)              # vectorized, instant

    uncertain = [(i, attrs) for i, attrs in find_uncertain(preds)]
    vlm_results = vlm_batch_api(uncertain)            # one batch request, 50% cheaper
    return merge(preds, vlm_results)
```

Stage-wise beats per-image: each stage batches efficiently, and the VLM calls collapse into
one Batch API submission instead of thousands of individual requests.

## Confidence when sources disagree

When the VLM overrides a head, they may disagree. Rules that work:

**VLM wins on disagreement** — it's the more capable model, which is why you routed there.

**But flag strong disagreement for review.** If the head said `crew` at 0.82 and the VLM says
`halter`, something is wrong — a bad label in training, or an ambiguous image. These
disagreements are a free, high-yield source of review candidates.

**Log every disagreement.** The pattern of head-vs-VLM disagreement is one of your best
signals for where the heads are systematically weak — it's essentially free evaluation data
on unlabeled images.

## Monitoring in production

Track continuously, alert on drift:

| Metric | Why | Alert if |
|---|---|---|
| VLM routing rate | Cost driver | Rises >20% week over week |
| Auto-accept rate | Value delivered | Falls |
| Head-vs-VLM disagreement | Head quality | Rises |
| Confidence distribution | Drift detector | Shifts shape |
| Quality-gate rejection rate | Input health | Spikes |
| Cost per image | Margin | Rises |

**A rising VLM routing rate is your earliest drift signal.** It means the heads are seeing
imagery unlike their training data — a new customer, a seasonal shift, a changed
photographic style. It shows up before accuracy visibly degrades, which makes it the single
most useful number on the dashboard.

## Retraining cadence

**Weekly** is a good default. Cheap — heads train in minutes — and keeps the flywheel turning.

Trigger an off-cycle retrain when:
- 1,000+ new corrections accumulate
- VLM routing rate rises materially
- A new customer's catalog differs from training distribution

**Always evaluate before deploying.** A retrain can regress — bad corrections, a bad
distribution shift. Gate deployment on the eval set:

```python
new = evaluate(new_heads, eval_set)
cur = evaluate(current_heads, eval_set)
if new["macro_f1"] < cur["macro_f1"] - 0.01:
    alert("Retrain regressed; not deploying.")
else:
    deploy(new_heads)
```

Automated retraining without an automated quality gate is how you wake up to a silently
degraded model.

## Graceful degradation

Things fail. Decide in advance:

- **VLM API down** → serve head predictions only; lower the accept threshold slightly; mark
  results as degraded so they can be reprocessed
- **GPU unavailable** → fall back to CPU embedding (slower but works); queue batch jobs
- **Heads failing** → route everything to VLM; expensive but correct; alert loudly

Never silently return lower-quality results without marking them. A customer discovering
degraded data in their catalog weeks later is far worse than a visible temporary failure.

---

## Check yourself

1. Why does the quality gate run before anything else?
2. Why is category accuracy more important than any single attribute's accuracy?
3. Explain in one sentence why a VLM-wrapper competitor can't match your pricing at scale.
4. Why is the VLM routing rate the most useful early-warning metric?
5. What must be true before an automatically retrained model deploys?

---

Previous: [17 — LoRA and Efficient Tuning](17-lora.md) · Next: [19 — Serving and Scale](19-serving.md)
