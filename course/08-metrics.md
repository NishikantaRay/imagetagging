# 08 — Metrics That Tell the Truth

*Part III — Measurement*

---

## Why accuracy lies

Accuracy is the fraction you got right. It's the natural first metric and it's actively
misleading on data like yours.

Your `pattern` attribute is roughly 60% `solid`. A model that ignores the image entirely
and always answers `solid` scores **60% accuracy**. It has learned nothing. It would be
useless in production. And 60% sounds like a model that's working.

Worse, it gets *better* as the problem gets harder. Rare values — the ones a customer most
wants filled in, because they're the differentiating ones — contribute almost nothing to an
accuracy score. You can fail completely on `tie_dye` and `animal` and barely move the
number.

So: **never report a single accuracy figure.** Not internally, not to customers. It hides
exactly the failures that matter.

## Precision and recall

These are defined per class, and that's the point.

Take `v_neck`:

- **Precision** = of everything you *labeled* `v_neck`, what fraction actually was?
  → "When you say v-neck, how often should I believe you?"
- **Recall** = of everything that actually *was* `v_neck`, what fraction did you find?
  → "How much of my v-neck inventory did you successfully tag?"

```
                    actually v_neck    actually not
predicted v_neck         TP                 FP
predicted not            FN                 TN

precision = TP / (TP + FP)
recall    = TP / (TP + FN)
```

They trade off. Predict `v_neck` for everything and recall hits 100% while precision
collapses. Predict it only when overwhelmingly certain and precision approaches 100% while
recall drops. Where you sit on that curve is a threshold choice, and it's a business
decision — which brings us to the important part.

## For your product, precision dominates

Back to the abstain principle from Lesson 1.

**Low precision** means products tagged `v_neck` that aren't. A shopper filters v-neck,
gets crewnecks, stops trusting your filters. Worse, the bad data propagates into
recommendations and ad feeds. The damage is active and it spreads.

**Low recall** means v-neck products that didn't get tagged. They're missing from one
filter. The field stays empty — which is exactly the state the customer was already in
before hiring you. You've simply helped less than hoped.

These are not symmetric. A wrong attribute is worse than a missing one.

So you tune for high precision and accept lower recall, using the confidence threshold as
the dial. This is why **calibration** (Lesson 10) is load-bearing: the threshold is
meaningless if the confidence scores don't mean anything.

## F1 and when to use it

F1 is the harmonic mean of precision and recall:

```
F1 = 2 * (precision * recall) / (precision + recall)
```

Harmonic rather than arithmetic, so it punishes imbalance — 100% precision with 2% recall
gives F1 ≈ 0.04, not 0.51. It refuses to let one strong number hide one terrible one.

F1 is a good *single* number for comparing models during development. It is **not** the
number to optimize for deployment, because it weights precision and recall equally and your
product doesn't. Use F1 to pick between model variants; use precision-at-threshold to decide
what ships.

If you want a weighted version, F-beta lets you tilt toward precision (beta < 1). F0.5
weights precision twice as heavily as recall and is a reasonable fit for this product.

## Averaging across classes

Once you have per-class numbers, you need to summarize. How you average changes the story
entirely.

**Macro average** — compute the metric per class, then take the unweighted mean. Every
class counts equally, so `tie_dye` matters as much as `solid`. **This is your primary
metric**, because it exposes failures on rare values.

**Micro average** — pool all predictions, then compute. Dominated by frequent classes.
Close to accuracy. Mostly hides what you need to see.

**Weighted average** — per class, weighted by support. Between the two. Reasonable for
reporting expected performance on a real catalog, since it reflects the actual distribution.

Report macro-F1 as your headline development metric. Report weighted for
"what will this do to my catalog." Report micro basically never.

## What to actually report

For each attribute, a table like this:

```
neckline  (test n=200, taxonomy v0.1.0)

value          precision  recall   F1   support
crew              0.91     0.94   0.92     71
v_neck            0.88     0.85   0.86     44
scoop             0.72     0.61   0.66     23
boat              0.69     0.55   0.61     18
collared          0.94     0.96   0.95     31
turtleneck        0.90     0.82   0.86     11
halter                —        —      —      2   ← insufficient data
unknown           0.66     0.78   0.71     18

macro F1 (excl. insufficient):  0.80
weighted F1:                    0.85
```

This tells you everything the single number hid: `scoop` and `boat` are weak and probably
confused with each other, `halter` can't be measured, `collared` is solved. Now you know
where to spend effort.

## Coverage at threshold — the metric you sell

Internal metrics guide development. This one closes deals.

> **At 95% precision, what fraction of the catalog can we auto-fill?**

Concretely: "We filled 78% of your empty neckline fields at 95% precision, and flagged the
remaining 22% for review." That sentence is the product. It converts ML performance into a
business outcome — hours of human labor saved at a stated quality bar.

Compute it by sweeping the confidence threshold:

```
threshold   precision   coverage
   0.50       0.81        0.97
   0.70       0.89        0.88
   0.85       0.95        0.78     ← the operating point
   0.95       0.98        0.51
```

Each row is a product decision. A customer with a small review team picks high precision
and low coverage. One doing a bulk backfill accepts more review volume for more coverage.
**Expose this as a setting**, and you've made your confidence scores into a feature.

## Multi-label attributes

For `cardinality: many` attributes like `detailing`, each value is an independent yes/no
with its own threshold. Compute precision and recall per value.

Two extra metrics help here:

- **Exact match** — fraction of images where the predicted set exactly equals the true set.
  Harsh, but it's what a customer inspecting a product sees.
- **Jaccard** — intersection over union of the two sets. More forgiving, better for
  tracking incremental progress.

Watch for over-prediction. Multi-label models tend to say yes too often, which is why the
taxonomy's `max_values` cap exists.

## Slice your metrics

Aggregate numbers hide localized failures. Always compute metrics sliced by:

- **Category** — 88% on tops and 61% on outerwear is a completely different situation from
  a uniform 80%, and demands a different fix.
- **Confidence bucket** — verifies that high-confidence predictions really are more
  accurate. If they aren't, your calibration is broken and your threshold is a fiction.
- **Image type** — on-model vs flat-lay vs detail. Flat lays are usually much harder, and
  if a customer's catalog is mostly flat lays your headline number misleads them.

The pattern generalizes: **whenever a number looks fine, split it until it doesn't.** That's
where the real work is.

## The metrics-first habit

Write the evaluation script before the training script.

It feels backwards and it's right. It forces you to define success before you can be
seduced by a result, it means every experiment is immediately measurable, and it means your
first model — however bad — arrives with an honest number attached.

Teams that build evaluation last end up with models they can't assess and no idea whether
changes helped.

---

## Check yourself

1. Your `pattern` model reports 71% accuracy. Why is that number nearly uninterpretable?
2. Precision or recall — which matters more for this product, and why?
3. What's the difference between macro and weighted F1, and when do you use each?
4. Write the sentence you'd put in front of a customer to describe model quality.
5. High-confidence predictions score no better than low-confidence ones. What's broken?

---

Previous: [07 — Splitting Data Correctly](07-splits.md) · Next: [09 — The Confusion Matrix](09-confusion-matrix.md)
