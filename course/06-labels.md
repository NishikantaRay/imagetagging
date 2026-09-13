# 06 — Labels and Label Quality

*Part II — Data*

---

A label is the correct answer for one image. `image_00417.jpg` → `neckline: v_neck`.

Models learn from labels. **Your model's accuracy is bounded by your labels' accuracy** —
and this bound is invisible, because you measure the model against the same labels you
trained it on. If 15% of your labels are wrong, a perfect model scores 85% and you'll spend
weeks trying to "fix the model."

This lesson is about not doing that.

## Three sources of labels

**Hand labels — you, looking at images.** Highest quality when you're careful. Slow:
50–150 images/hour depending on how many attributes. Expensive in your time. **Required
for the eval set, no exceptions.**

**VLM labels — Claude, against your schema.** Fast and cheap: thousands per hour, ~$0.005
each. Quality is good but not perfect and *systematically* imperfect — it fails in
consistent ways, which matters below. This is your training data.

**Human corrections — from the review UI.** The best labels you'll get, because they're
real product data corrected by someone with domain knowledge. They arrive slowly, but
they're the flywheel.

## The rule that protects everything

**Never evaluate a model on labels produced by another model.**

If the VLM labels your eval set, then measuring your heads against it tells you how well
the heads *imitate the VLM* — including imitating its mistakes. A head that scores 95%
against VLM labels might be 78% correct in reality. You would have no way to know.

So: **the eval set is hand-labeled by you.** 200 images minimum. It's a day of tedious
work, and it's the highest-leverage day in the project, because every decision afterward
is measured against it. Without it you're flying blind while feeling informed, which is
worse than knowing you're blind.

## Building the eval set well

**Stratify by category.** 200 images that are 80% t-shirts tells you nothing about dresses.
Sample proportionally, or oversample rare categories deliberately.

**Include hard cases on purpose.** Poor lighting, unusual angles, flat lays, folded
garments, partial crops. If your eval set is all clean studio shots, your numbers will be
optimistic and your customers' catalogs will disappoint you.

**Label against the written definitions** from Lesson 5. If you find yourself unsure, don't
resolve it by instinct — fix the definition first, then label. You'll do this a lot early
on, and that's the process working.

**Use `unknown` freely.** If you can't see the neckline, say so. Forcing a guess here is
the same poison as forcing it anywhere else.

**Label attribute-by-attribute, not image-by-image.** Do all 200 necklines, then all 200
sleeve lengths. Staying in one mental frame is faster and dramatically more consistent than
context-switching across five attributes per image.

**Do it twice, a week apart, on 30 images.** Compare. Your disagreement rate with yourself
is your noise floor — no model will beat it. If you disagree with yourself 12% of the time
on `fit`, then `fit` accuracy above 88% is not achievable and not a goal.

That last measurement is worth real effort. Most people never do it and consequently chase
impossible targets.

## Getting good VLM labels

Your training labels come from the VLM, so their quality matters — just less critically,
because training is more robust to noise than evaluation is.

**Constrain the schema.** Force output through a tool/structured-output call generated from
your taxonomy. The model then *cannot* return `sleeve_length: "medium-ish"`. You get
schema-valid output or an error — never freeform text you have to parse and repair.

**Put the definitions in the prompt.** The same written rules from Lesson 5. The VLM applies
them if you give them, and invents its own if you don't.

**Explicitly permit `unknown`.** Tell it: if the attribute isn't clearly visible, return
`unknown`. Without this instruction models tend to guess, and each guess is a poisoned
label.

**Stratify the sample.** Same reasoning as the eval set. 3,000 images skewed to one category
teaches the heads nothing about the others.

**Cache by image hash.** Re-running the labeler should never re-pay for images already done.
You will re-run it more than you expect.

**Use the batch API.** ~50% cheaper for work that isn't latency-sensitive. Labeling is
exactly that.

**Spot-check 50 against your own judgment.** You need a rough sense of VLM label accuracy
per attribute. If it's 70% on `fit`, heads trained on those labels will be worse, and you
now know why before you waste a week on it.

## How label noise actually hurts

Not all noise is equal, which is useful to know.

**Random noise is survivable.** If 5% of labels are wrong in random directions, the model
mostly averages through it. Accuracy drops somewhat. Not fatal.

**Systematic noise is poison.** If the VLM *consistently* calls three-quarter sleeves
"long," the model learns that mapping faithfully. It will confidently reproduce the error,
and no amount of extra data fixes it — more data makes it *more* confident in the wrong
answer.

This is the main reason to hand-label your eval set. Systematic VLM errors are invisible
when you evaluate against VLM labels, because the eval data contains the same bias. Only an
independent hand-labeled set exposes them.

**Ambiguous-class noise is a taxonomy signal.** If labels are inconsistent specifically at
the mini/midi boundary, that's not noise — that's your definition being underspecified.
Fix the taxonomy, then relabel that slice.

Distinguishing these three is a real diagnostic skill. Lesson 9's confusion matrix is how
you tell them apart.

## How many labels do you need?

Rough guidance for classifier heads on frozen embeddings:

| Situation | Labels per value |
|---|---|
| Easy, visually distinct (solid vs floral) | 50–100 |
| Moderate (most necklines) | 100–300 |
| Hard, fine-grained (three_quarter vs long) | 300–1000+ |

Note it's **per value**, not per attribute. An attribute with 8 values needs roughly 8×
the data of one with 2 — and this is where class imbalance bites: your catalog might have
2,000 `solid` examples and 30 `tie_dye`, so the rare value is starved even though the
attribute total looks healthy.

For a first pass: 3,000 stratified VLM labels across a five-attribute taxonomy is a
reasonable starting budget. Roughly $15–40. Measure, then decide where to spend more.

## Label storage

Keep labels separate from images and separate from predictions. A simple, durable shape:

```jsonl
{"image_id": "img_00417", "product_id": "p_2291", "attribute": "neckline",
 "value": "v_neck", "source": "human", "labeler": "nishikanta",
 "taxonomy_version": "0.1.0", "ts": "2026-09-13T10:22:00Z"}
```

Why each field earns its place:

- **`product_id`** — required for correct splitting. Lesson 7 explains why this is
  non-negotiable.
- **`source`** — lets you filter to hand labels only for eval, or weight human corrections
  higher during training.
- **`taxonomy_version`** — when a definition changes, you need to know which labels predate
  it and are now suspect.
- **One row per attribute** — so a correction to one attribute doesn't rewrite the others,
  and so you can track per-attribute provenance.

Append-only. Never overwrite a label — write a new row with a later timestamp and take the
most recent. You'll want the history when you're debugging why a model regressed.

---

## Check yourself

1. Why can't you use VLM labels for your eval set?
2. You label 30 images twice, a week apart, and disagree with yourself on 9 of them for
   `fit`. What does that tell you, and what should you *not* do next?
3. Explain why systematic label noise is worse than random label noise.
4. Your `pattern` attribute has 2,000 `solid` labels and 30 `tie_dye`. Is that enough data?
   For what?
5. Why store labels append-only with a timestamp instead of updating in place?

---

Previous: [05 — Taxonomy Design](05-taxonomy.md) · Next: [07 — Splitting Data Correctly](07-splits.md)
