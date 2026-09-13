# 20 — The Human Loop

*Part VI — Production*

---

The review UI looks like a support feature. It's the engine of the business. Every
correction is a training label, and the accumulated labels are the asset a competitor
can't copy.

Build it well and it pays for itself twice — once in customer trust, once in model quality.

## Order the queue by information value

The obvious ordering is worst-first. The right ordering is **most-informative-first**, and
they're different.

Three zones from Lesson 10:

```
conf ≥ 0.85   auto_accept     never queued
0.40 – 0.85   needs_review    ← queue these, highest value at the bottom of the range
conf < 0.40   abstain         don't queue — the model knows nothing,
                                the human would label from scratch
```

The `abstain` exclusion matters more than it looks. Queueing a 0.15-confidence prediction
wastes the reviewer's time — they get no assistance from the model and are just doing manual
labeling. You've built an expensive labeling tool instead of a review tool.

Queue the middle band, where the model has real partial information and a human confirmation
takes two seconds. That's what makes review *fast*, which is what makes it viable.

## Sort within the band

Not just by confidence. By value:

**Uncertainty** — closest to the decision boundary. Classic active learning: these examples
are the most informative to label.

**Disagreement** — head and VLM disagree (Lesson 18). Nearly always reveals something —
a bad label, an ambiguous image, a taxonomy gap.

**Rare classes** — a possible `tie_dye` is worth more than another `solid`. You have 2,000
solids and 30 tie-dyes; the marginal label value is wildly different.

**Business impact** — high-traffic or high-margin products first.

A reasonable composite:

```python
priority = (
    2.0 * uncertainty(pred)
  + 1.5 * disagreement(pred)
  + 1.0 * rarity_weight(pred.value)
  + 0.5 * product_importance(product_id)
)
```

Tune the weights against how much each source actually improves the model. Start here.

## Make review fast

Reviewer throughput is the constraint. Design for keystrokes, not clicks.

**One attribute at a time.** All 200 necklines, then all 200 sleeve lengths. Staying in one
mental frame is roughly 3× faster than switching context per image, and produces more
consistent labels — the same reason Lesson 6 recommends it for your own labeling.

**Keyboard only.** Number keys select values, `Enter` accepts, `Space` skips, `U` marks
unknown. A good reviewer should hit 300–600 items/hour.

**Prediction pre-selected.** Most predictions are right. `Enter` to confirm should be the
common case.

**Show similar examples.** Three confirmed `v_neck` images beside the current one. Resolves
borderline calls fast and keeps labeling consistent across reviewers.

**Bulk operations.** "All 40 low-confidence `floral` predictions" reviewed as a grid, with
one button to accept all correct ones. Grids beat single-item review for visually obvious
attributes.

**Show confidence.** Reviewers calibrate their own attention to it.

## Capture more than the correction

Every review writes a label — but the metadata is what makes it useful later.

```jsonl
{"image_id": "img_00417", "product_id": "p_2291", "attribute": "neckline",
 "value": "scoop", "source": "human", "reviewer": "alice",
 "predicted": "v_neck", "predicted_confidence": 0.61,
 "review_ms": 1840, "taxonomy_version": "0.1.0",
 "ts": "2026-09-13T14:22:00Z"}
```

- **`predicted` + `predicted_confidence`** — lets you measure real-world accuracy on live
  data, continuously, for free
- **`review_ms`** — slow reviews mean ambiguous images or unclear definitions. A rising
  average on one attribute is a taxonomy smell
- **`reviewer`** — needed for agreement measurement below

## Measure your reviewers

Human labels are not automatically correct.

**Overlap sampling.** Route 5% of items to two reviewers. Measure agreement (Cohen's kappa).

- **κ > 0.8** — strong. Trust the labels.
- **κ 0.6–0.8** — moderate. Usually a definition problem.
- **κ < 0.6** — your taxonomy is broken for this attribute. Fix the definition before
  collecting more labels, or you're buying noise.

**Track per reviewer.** One person disagreeing with everyone else needs training, or has
spotted something the definitions got wrong. Both are worth knowing.

**This doubles as your noise floor.** If reviewers agree 88% of the time on `fit`, no model
will exceed ~88%. Stop optimizing past it. This is the same measurement as Lesson 6's
self-agreement check, at production scale.

## Weight human labels in training

Human corrections are better than VLM labels. Say so in the loss:

```python
weights = torch.tensor([
    3.0 if src == "human" else 1.0
    for src in labels_df["source"]
]).to(DEVICE)

loss = (per_sample_loss * weights).mean()
```

But keep the VLM labels. Volume still matters — 3,000 VLM labels plus 500 human ones beats
500 human ones alone. Weight, don't discard.

Also: **human corrections are biased toward hard cases**, since that's what got queued.
Training on corrections alone teaches the model that everything is hard. Mixing in
confidently-correct examples keeps the distribution honest.

## The loop, closed

```
predict → uncertain → review → correct → retrain → predict better → fewer uncertain
```

Each turn: more labels, better heads, higher auto-accept rate, less review volume, lower VLM
cost.

Measure the loop itself:

| Metric | Direction |
|---|---|
| Auto-accept rate | ↑ |
| Review queue depth | ↓ |
| Corrections per 1,000 images | ↓ |
| Model accuracy on eval set | ↑ |
| VLM routing rate | ↓ |
| Cost per image | ↓ |

If these aren't moving after a few cycles, the loop is broken. Usually: corrections aren't
reaching training, or the eval set is stale, or reviewers are correcting inconsistently.

## Don't let the eval set rot

**Never add reviewed items to your eval set.** They're selected for difficulty — your eval
set would drift harder over time and your numbers would fall for reasons unrelated to model
quality.

Keep the hand-labeled eval set frozen and separate. Refresh it deliberately, occasionally,
with a *random* sample — not a reviewed one.

## Show customers the loop

This is a selling point, not an implementation detail. A dashboard showing:

```
Week 1:   auto-accepted 61%    reviewed 2,400 items
Week 4:   auto-accepted 73%    reviewed 1,100 items
Week 8:   auto-accepted 81%    reviewed   620 items
```

That's the product improving in front of them, from their own work. It justifies a
subscription rather than a one-off batch fee, it makes switching costly, and it turns the
review queue from a chore into visible progress.

Most catalog tools get worse as data grows. Yours gets better. Make sure the customer sees
it.

---

## Check yourself

1. Why exclude very-low-confidence predictions from the review queue?
2. Name three signals besides raw confidence that should affect queue priority.
3. Reviewers agree only 58% of the time on `fit`. What do you do, and what do you *not* do?
4. Why weight human labels higher rather than discarding VLM labels entirely?
5. Why must reviewed items never be added to the eval set?

---

Previous: [19 — Serving and Scale](19-serving.md) · Next: [A — Glossary](A-glossary.md)

*End of Part VI — Production. You've reached the end of the course.*
