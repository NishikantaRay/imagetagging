# 09 — The Confusion Matrix

*Part III — Measurement*

---

Metrics tell you *how much* your model gets wrong. The confusion matrix tells you **what**
it gets wrong — and that's what you can act on.

## Reading one

Rows are truth, columns are predictions. The diagonal is correct.

```
neckline                        PREDICTED
                  crew  v_neck  scoop  boat  collared  unknown
         crew      67      1      2      1       0        0
  T    v_neck       2     37      4      0       0        1
  R     scoop       3      9      14     1       0        0     ← problem
  U      boat       2      0       5    10       0        1     ← problem
  T  collared       0      0       0     0      30        1
  H   unknown       4      1       2     1       0       10
```

`scoop` is the worst row: 14 correct out of 27, with **9 misclassified as `v_neck`**. That's
not scattered error — it's one specific confusion, and it points at one specific cause.

An aggregate F1 of 0.80 would never have told you that.

## What different error patterns mean

This is the diagnostic skill. Each pattern has a characteristic cause and a different fix.

**Concentrated off-diagonal (two classes confused).** Either they genuinely look similar,
or your taxonomy boundary between them is fuzzy. Scoop and v-neck are both "open at the
front" — the distinction is the shape of the vertex. Check the definition before touching
the model.

**Scattered errors across a whole row.** The model has no signal for that class. Usually
too few training examples, or the attribute isn't reliably visible in your imagery.

**One column absorbing everything.** The model has collapsed onto the majority class.
Classic class imbalance — fix with class weighting or resampling, not more epochs.

**Errors toward `unknown`.** Often healthy. The model is abstaining rather than guessing,
which is exactly what you asked for. Only a problem if the rate is high on clearly visible
attributes.

**Errors *from* `unknown`.** Truth was unknown, model predicted a real value. The model
guesses when it shouldn't. Check that `unknown` is well represented in training — this is
usually an under-representation problem.

**Symmetric confusion (A→B and B→A equally).** Genuine ambiguity or a fuzzy boundary.

**Asymmetric confusion (A→B often, B→A rarely).** Interesting and informative. Usually
means B is over-represented and the model defaults to it under uncertainty, or that A is
systematically mislabeled as B in your training data. The asymmetry is the clue.

## Normalize by row

Raw counts are dominated by class frequency. Normalizing each row to sum to 1 gives you
per-class recall and makes patterns comparable across classes of different sizes:

```
         crew  v_neck  scoop  boat  collared  unknown
crew     0.96   0.01   0.03   0.01    0.00     0.00
v_neck   0.05   0.84   0.09   0.00    0.00     0.02
scoop    0.11   0.33   0.52   0.04    0.00     0.00
boat     0.11   0.00   0.28   0.56    0.00     0.06
```

Now `scoop → v_neck` at 0.33 is unmissable. Keep both views: normalized to see patterns,
raw to know whether a cell has enough examples to be meaningful.

## Then look at the actual images

**This is the most valuable debugging habit in applied ML and almost nobody does it.**

Pull the 9 images where truth was `scoop` and the model said `v_neck`. Open them. Look at
them side by side.

You will find one of these, and you'll usually know within a minute:

**The labels are wrong.** Several genuinely are v-necks, mislabeled. → Fix the labels. Your
model was right and your data was lying to you. This happens constantly.

**The boundary is undefined.** They're borderline, and you can't confidently call them
either. → Fix the taxonomy definition, then relabel that slice. The model cannot learn a
distinction you can't articulate.

**The images are unusable.** Folded flat lays, occluded, cropped. → They should have been
`unknown`. Improve your quality gating.

**The distinction is real and fine-grained.** They're clearly different to you and the model
is genuinely missing it. → *Now* it's a model problem. Crop to the region, raise resolution,
add training data for that pair, or consider fine-tuning.

Note the ordering. Only the fourth case justifies touching the model, and in practice it's
the least common. Most people assume it's the only case, skip straight to modeling, and
spend weeks on a labeling problem.

## Look at confident mistakes too

Sort test errors by predicted confidence, descending. The model was *sure* and *wrong*.

These are the most informative examples you have. They almost always reveal either a label
error or a systematic bias — never random noise, because random noise doesn't produce
confidence.

They're also the ones that will most damage customer trust, since they're the ones that
sail past your auto-accept threshold. A weekly scan of the top 20 confident mistakes is a
cheap, high-yield habit.

## Merge or split classes based on what you see

The matrix tells you when your taxonomy is wrong.

**Persistent, symmetric confusion between two classes that nobody downstream distinguishes**
→ merge them. If scoop and v-neck confuse constantly and shoppers filter by "open neckline"
anyway, merging gives you one accurate class instead of two unreliable ones. A coarser
taxonomy that's right beats a finer one that's wrong.

**One class with a huge, scattered row and a natural internal division** → split it. If
`unknown` is absorbing both "not visible" and "visible but not in our list," those are
different things with different fixes (Lesson 5's `unknown` vs `other`).

Taxonomy changes are expensive (Lesson 5) — but a taxonomy that doesn't match reality is
more expensive. The matrix is your evidence for making the call.

## Multi-label attributes

A standard confusion matrix doesn't apply to `cardinality: many` attributes. Instead:

- **Per-value 2×2** — for each value, a yes/no confusion matrix. Tells you which specific
  detailing values are unreliable.
- **Co-occurrence errors** — which values get predicted together that shouldn't be. If
  `sequins` and `embroidery` are frequently both predicted when only one is present, the
  model isn't separating them.

## Make it routine

Generate confusion matrices automatically, every eval run, for every attribute, saved to
disk. Not on demand — automatically. The friction of "I should look at that" is enough to
stop you doing it, and this is the single highest-yield artifact in your whole eval
pipeline.

Alongside them, dump the top 20 errors per attribute as a contact sheet of images with
predicted and true labels. Ten minutes looking at that sheet beats an hour of
hyperparameter tuning, reliably.

---

## Check yourself

1. What does a concentrated off-diagonal cell mean, and what should you check first?
2. Why normalize by row, and why keep the raw counts too?
3. You find 9 `scoop`→`v_neck` errors. Name the four possible causes in the order you'd
   check them.
4. Why are high-confidence errors more informative than low-confidence ones?
5. Under what circumstances should a persistent confusion make you *merge* two taxonomy
   values?

---

Previous: [08 — Metrics That Tell the Truth](08-metrics.md) · Next: [10 — Calibration](10-calibration.md)
