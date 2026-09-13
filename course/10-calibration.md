# 10 — Calibration

*Part III — Measurement*

---

Your entire product is "auto-accept above a threshold, send the rest to a human." That
sentence only means something if the confidence score is a real probability.

It usually isn't. This lesson is about fixing that.

## What calibration means

A model is calibrated if its confidence matches its accuracy.

Take every prediction where the model said 0.90. If the model is calibrated, about 90% of
those are correct. Take everything it said 0.60 on — about 60% correct.

That's it. Calibration is the property that **the number means what it says**.

## Why models aren't calibrated by default

Neural networks trained with cross-entropy are **systematically overconfident**. The loss
function rewards pushing probabilities toward 0 and 1, so a trained model routinely outputs
0.97 on things it gets right 80% of the time.

This isn't a bug you can train away — it's a consequence of the objective. It has to be
corrected afterward.

Two more sources specific to your system:

**Softmax forces a distribution.** The outputs must sum to 1, so even an image containing no
neckline at all produces a confident-looking distribution over necklines. The model has no
way to express "none of these."

**VLM self-reported confidence is not a probability.** If you ask Claude for a confidence
and it says 0.9, that's a token it generated, not a calibrated estimate. It's weakly
correlated with correctness and should never be used as a threshold directly. Treat it as a
feature, not a probability.

## Why this breaks your product specifically

Set auto-accept at 0.90 on an uncalibrated model. You believe you're accepting at 90%
precision. You're actually accepting at 78%.

So 22% of auto-accepted attributes are wrong, silently written into the customer's catalog.
Your dashboard shows high coverage and high confidence. The customer discovers the errors
weeks later, in production, in front of shoppers.

The threshold is your core product control. An uncalibrated threshold is a dial that isn't
connected to anything.

## Measuring it

**Reliability diagram.** Bin predictions by confidence, plot mean confidence (x) against
actual accuracy (y). Perfect calibration is the diagonal. Overconfidence bows below it.

```
  1.0 │                                    ╱
      │                                 ╱  ·
accu  │                              ╱ ·
racy  │                           ╱·
  0.5 │                        ╱·
      │                     ╱ ·
      │                  ╱·
  0.0 └──────────────────────────────────
      0.0          confidence          1.0

      ╱ = perfect      · = typical uncalibrated model
```

**ECE (Expected Calibration Error).** The reliability diagram as one number: the average
gap between confidence and accuracy, weighted by bin size.

```
ECE = Σ (|bin| / n) * |accuracy(bin) - confidence(bin)|
```

Below 0.05 is good. Above 0.15 means your thresholds are meaningless. Report it per
attribute — calibration varies a lot between them.

## Fixing it: temperature scaling

The standard fix, and it's almost embarrassingly simple. Divide the logits by a single
learned scalar T before the softmax:

```python
probs = softmax(logits / T)
```

- T > 1 softens the distribution → less confident
- T = 1 changes nothing
- T < 1 sharpens → more confident

You fit **one number** on the validation set, minimizing negative log-likelihood.

Two properties make it the right default:

**It doesn't change any prediction.** Dividing all logits by the same positive number
preserves their order, so the argmax is unchanged. Your accuracy, precision, recall, and
confusion matrix are all identical. Only the confidence values move. Calibration is
therefore free — it cannot hurt.

**One parameter can't overfit.** You can fit it reliably on a few hundred validation
examples.

```python
from scipy.optimize import minimize_scalar

def fit_temperature(logits_val, labels_val):
    def nll(T):
        p = softmax(logits_val / T, axis=1)
        return -np.log(p[np.arange(len(labels_val)), labels_val] + 1e-12).mean()
    return minimize_scalar(nll, bounds=(0.05, 10.0), method="bounded").x
```

Fit one T **per attribute**. They will differ, sometimes substantially.

## Isotonic regression

When temperature scaling isn't enough — miscalibration that isn't a uniform squashing —
isotonic regression fits an arbitrary monotonic mapping from raw confidence to calibrated
probability.

More flexible, but it has more parameters, so it needs more validation data (~1000+) and
can overfit on small sets. It can also change rankings within a class.

**Start with temperature. Move to isotonic only if ECE stays high afterward.**

## Fit on validation, measure on test

The rule from Lesson 7 applies here exactly.

Fit T on validation. Measure ECE on test. If you fit and measure on the same data, you'll
get an optimistic calibration number for the same reason you'd get an optimistic accuracy
number.

## Setting the threshold — the part that ships

Once calibrated, the threshold becomes a real business dial.

1. Sweep thresholds on validation
2. For each, compute precision and coverage
3. Pick the lowest threshold meeting your precision target
4. Verify on test

```
threshold   precision   coverage   → review volume per 10k
   0.50       0.83        0.96              400
   0.70       0.91        0.87            1,300
   0.85       0.95        0.78            2,200   ← ships
   0.95       0.98        0.52            4,800
```

That last column is what a customer actually feels: how many items land in their review
queue. Translating model confidence into staffing is the conversion that makes this sellable.

**Per-attribute thresholds.** `pattern` might hit 95% precision at 0.72 while `fit` needs
0.93. One global threshold either over-rejects the easy attributes or under-rejects the
hard ones. Store thresholds per attribute in config, with per-customer overrides.

## Abstention as a first-class output

Calibration lets you implement the abstain principle properly. Three zones:

```
confidence ≥ high_threshold   →  auto_accept
low ≤ confidence < high       →  needs_review
confidence < low_threshold    →  abstain   (return unknown, don't queue it)
```

The bottom zone matters. If the model is at 0.2, sending it to review wastes reviewer time
on something the model knows nothing about — the reviewer is just labeling from scratch.
Better to return `unknown` and leave the field empty, honestly.

This makes the review queue a *high-yield* queue: items where the model has genuine partial
information and a human confirmation is cheap. That's a much better use of the customer's
staff, and it's a real differentiator you can explain in a sales conversation.

## Recalibrate when things change

Calibration is fitted to a specific model on a specific data distribution. Refit T whenever:

- You retrain the heads (every time — it's seconds)
- You change the backbone
- You onboard a customer whose imagery differs from your training data

That last one is real. A customer shooting flat lays when you trained on on-model photos
will have different confidence behavior. Ideally you refit per customer on a small labeled
sample from their catalog — which doubles as a useful onboarding step, since it also tells
you their expected accuracy before you promise anything.

---

## Check yourself

1. What does it mean, concretely, for a model to be "calibrated"?
2. Why is temperature scaling safe to apply unconditionally?
3. You fit T on validation and measure ECE on validation. What's wrong with that number?
4. Why have a lower `abstain` threshold instead of sending everything below the accept
   threshold to human review?
5. A new customer's catalog is all flat-lay photography and you trained on on-model shots.
   What do you do before quoting them an accuracy figure?

---

Previous: [09 — The Confusion Matrix](09-confusion-matrix.md) · Next: [11 — The VLM Labeler](11-vlm-labeler.md)

*End of Part III — Measurement. Everything from here is building, and now you can tell
whether what you build works.*
