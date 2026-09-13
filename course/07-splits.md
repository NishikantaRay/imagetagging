# 07 — Splitting Data Correctly

*Part II — Data*

---

This lesson is short and it prevents the most common serious mistake in applied ML. If you
get this wrong, **every number you report for the rest of the project is fiction** — and it
fails silently, looking like success.

## The three sets

**Train** — the model fits on this. Typically 70%.

**Validation** — you make decisions with this: which model, which hyperparameters, where to
set thresholds, when to stop training. Typically 15%.

**Test** — you touch this **once, at the very end**, to report a final number. Typically 15%.

## Why three and not two

The train/test distinction is obvious: measure on data the model hasn't fit.

Validation is subtler and people skip it. Here's why you can't.

Suppose you try 20 model variants and pick whichever scores best on your test set. You've
just used the test set to *make a decision* — which means you've fit your choices to it.
Your reported number is optimistic, and the more variants you tried, the more optimistic it
is. This is overfitting, just one level up: you're the optimizer and the test set is your
training data.

Validation exists to absorb that. Make all decisions against validation. Test stays sealed.

**Practical discipline:** write the test evaluation as a separate script you run rarely.
Making it slightly inconvenient is a feature — it stops you peeking.

## The mistake that will bite you

**Split by product, never by image.**

A product has 3–8 photographs. Front, back, detail, on-model, flat lay. If you split
randomly by image, photos of the *same dress* land in both train and test.

Your model then sees the front view at training time and the back view at test time. Those
images are near-identical in embedding space — same garment, same fabric, same color. The
model doesn't need to generalize. It effectively memorizes and looks brilliant.

Real numbers from this mistake: 94% on a broken split, 79% on a correct one. Same model,
same data. The 94% is the one you'd report, act on, and build pricing around — and it would
be wrong by fifteen points.

```python
# WRONG — inflates every metric, silently
train, test = train_test_split(images, test_size=0.15)

# RIGHT — split the products, then take their images
products = df["product_id"].unique()
train_p, test_p = train_test_split(products, test_size=0.15, random_state=42)
train = df[df["product_id"].isin(train_p)]
test  = df[df["product_id"].isin(test_p)]
```

This is called **leakage**: information from the test set reaching the model during
training. Product-level splitting is the fix, and it's why `product_id` was in the label
schema in Lesson 6.

## Other leakage to watch for

**Near-duplicates across products.** Real catalogs list the same garment as separate SKUs
in different colorways, sometimes with identical or near-identical photos. Different
`product_id`, effectively the same image. Catch these with cosine similarity above ~0.98
before splitting, and group them.

**Preprocessing fit on everything.** If you compute a normalization statistic, or fit a
dimensionality reduction, across the full dataset before splitting, test-set information
has leaked into your pipeline. Fit on train, apply to validation and test.

**Temporal leakage.** If your catalog spans years and styles shift, a random split lets the
model train on 2026 items and test on 2024 items — easier than reality, where you predict
forward. If you care about future performance, split by date.

**Same photoshoot, different products.** A brand shoots twenty items in one session: same
model, same lighting, same background. These share strong incidental signal. If the split
separates them, the model may be exploiting photoshoot cues rather than garment features.
Grouping by shoot is ideal when you have that metadata; usually you don't, so just be aware
it can inflate results.

## Stratify the split

With imbalanced classes, a random split can leave you with two `tie_dye` examples in test.
Your measured accuracy on that value is then essentially random noise.

Stratify so each set holds a similar class distribution. With multiple attributes you can't
stratify on all simultaneously — stratify on the most imbalanced one, or on category, and
verify afterward that every value has a usable count in every set.

**If a value has fewer than ~20 test examples, don't report a number for it.** Say
"insufficient data." A number computed from 6 examples is not a measurement, and reporting
it is how you end up confidently wrong.

## Freeze the split

Compute the split once. Save it. Use it forever.

```jsonl
{"product_id": "p_2291", "split": "train"}
{"product_id": "p_0417", "split": "test"}
```

Reasons:

- **Comparability.** Two models measured on different test sets aren't comparable. If the
  split shifts between experiments, you can't tell improvement from noise.
- **Reproducibility.** You need last month's numbers to still mean something.
- **Growth safety.** When you add 5,000 new labels, *existing* products keep their
  assignment and only new ones get assigned. Otherwise a product silently moves from train
  to test and your test set is now partly contaminated with things an older model trained
  on.

Keep the split file in git alongside the taxonomy. It's part of your experimental setup,
not a scratch artifact.

## A note on cross-validation

You'll see cross-validation recommended — split into k folds, train k times, average.

It's a good technique when data is scarce, and it's usually unnecessary here. With a few
thousand labels and models that train in under a minute, a single well-constructed split is
sufficient and much simpler to reason about. If you do use it, the folds must still be
grouped by product — scikit-learn's `GroupKFold` does this.

Don't reach for it early. A clean, frozen, product-grouped split will serve you better than
a sophisticated resampling scheme applied to a leaky one.

---

## Check yourself

1. Explain, in terms of what the model actually sees, why image-level splitting inflates
   accuracy.
2. Why do you need a validation set at all, if you already have a test set?
3. You add 5,000 new labeled products. How do you extend your split, and what would go
   wrong if you just recomputed it from scratch?
4. Your test set contains 6 examples of `tie_dye` and your model gets 5 right. What should
   you report?
5. Name two forms of leakage that product-level splitting does *not* protect against.

---

Previous: [06 — Labels and Label Quality](06-labels.md) · Next: [08 — Metrics That Tell the Truth](08-metrics.md)

*End of Part II — Data.*
