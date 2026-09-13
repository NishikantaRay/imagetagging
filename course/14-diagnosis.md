# 14 — Diagnosing a Weak Attribute

*Part IV — Building*

---

`fit` comes back at 0.61 macro-F1. What now?

The instinct is to reach for the model — more layers, more epochs, different learning rate.
**That instinct is wrong most of the time**, and following it is how people lose weeks.

This lesson is a checklist, in cost order. Work down it. Stop when you find the cause.

## Step 0 — Is it actually weak?

Before diagnosing, check the ceiling.

From Lesson 6 you labeled 30 images twice, a week apart. If you disagreed with yourself 15%
of the time on `fit`, **your noise floor is ~85%** and nothing will exceed it.

From Lesson 11 you hand-checked 50 VLM labels. If the VLM was 68% on `fit`, heads trained
on those labels are bounded near 68%.

So 0.61 against a 68% ceiling isn't a model failure — it's a *data* failure, and you already
know where to spend.

**If you skipped those two measurements, do them now.** You cannot diagnose against an
unknown ceiling, and you'll optimize toward a number that doesn't exist.

## Step 1 — Look at the confusion matrix

From Lesson 9. Which specific pairs confuse?

```
fit                    PREDICTED
              slim  regular  relaxed  oversized  unknown
     slim      31      22        2         0        3     ← bleeding into regular
  regular      18      44        9         1        4
  relaxed       1      14       26         8        2
oversized       0       2       11        19        1
  unknown       4       9        3         1        7
```

This is an **ordinal** confusion pattern — errors cluster on adjacent categories. slim↔
regular, relaxed↔oversized. The model has the right general idea and is missing the
boundaries.

That's a very different situation from scattered errors, and it points somewhere specific:
the boundaries are probably ill-defined.

## Step 2 — Look at 30 misclassified images

**The highest-value ten minutes in the whole project.** Pull the images where truth was
`slim` and prediction was `regular`. Open them side by side.

You'll find one of four things:

**(a) The labels are wrong.** Several are clearly regular fit, mislabeled slim. → It's a
label problem. The model was right.

**(b) You can't tell either.** They're genuinely borderline; you'd have labeled them either
way. → It's a taxonomy problem.

**(c) The images don't show it.** Flat lays, close crops, seated poses. → It's a data
quality problem. These should be `unknown`.

**(d) They're obviously different and the model missed it.** → *Now* it's a model problem.

In my experience the split is roughly: (a) 30%, (b) 40%, (c) 20%, (d) 10%.

**Model problems are the rare case.** Which is why jumping straight to hyperparameters is
usually a week wasted.

## Step 3 — Fix by cause

### (a) Label problems

Relabel the affected slice. Focus on the confused pair — you don't need to redo everything.

If VLM labels are systematically wrong for this attribute, improve the prompt: sharper
definitions, explicit boundary rules, maybe a few-shot example or two. Re-label, retrain,
re-measure. This loop is fast because everything downstream is cached.

### (b) Taxonomy problems

Go back to Lesson 5 and write a real definition.

```yaml
fit:
  values:
    slim:
      definition: "Garment follows the body closely with minimal ease."
      boundary: "If fabric drapes away from the torso at the waist, it is not slim."
    regular:
      definition: "Standard ease. Skims the body without clinging or draping loosely."
```

Or consider **merging**. If slim and regular confuse persistently, and shoppers don't
meaningfully distinguish them, merge into `fitted` vs `relaxed` vs `oversized`. Three
accurate classes beat four unreliable ones — and the customer gets a filter that works.

This is a legitimate, often correct outcome. Don't treat taxonomy simplification as defeat.

### (c) Data quality problems

Those images should be `unknown`. Two fixes, and do both:

1. Strengthen the `unknown` instruction in the labeling prompt
2. Build the quality gate (`FEATURES.md` §2.4) — detect flat lays and crops and route them
   away from attributes they can't support

A model that says "I can't tell from a folded flat lay" is behaving correctly. Measure it
only on images where the attribute is visible, and report coverage separately.

### (d) Genuine model problems

Only now, and in this order of increasing cost:

**More labeled data for the confused pair.** Cheapest. Target the boundary specifically —
500 more slim/regular examples beats 2,000 random ones.

**Crop to the relevant region.** Fit is about the torso. Detect the person, crop to the
torso, embed *that*. You've just increased effective resolution on the thing that matters
by several times. This is often dramatically effective and costs no training.

```python
# rough shape
box = detect_person(image)                    # any lightweight detector
torso = crop_region(image, box, region="torso")
vector = embed(torso)
```

**Higher-resolution backbone.** SigLIP-large, or a 384px variant. ~3× slower, needs more
memory, typically a few points on fine-grained attributes.

**Multi-crop embedding.** Embed the full image *and* two or three region crops, concatenate
the vectors. Head input becomes 768×4. More signal, still no fine-tuning.

**Fine-tuning.** Part V. The last resort, not the first.

## Step 4 — Verify with an ablation

Change one thing. Re-measure. Keep it only if it helped.

```
baseline (linear head, full image)         fit macro-F1: 0.61
+ class weights                            fit macro-F1: 0.64   keep
+ hidden layer (256)                       fit macro-F1: 0.64   drop (no gain, more complexity)
+ torso crop                               fit macro-F1: 0.73   keep
+ 500 more boundary labels                 fit macro-F1: 0.78   keep
+ SigLIP-large                             fit macro-F1: 0.80   maybe (3x slower — worth it?)
```

Change one variable at a time. If you change three and the number moves, you've learned
nothing about which mattered.

That last row is a real product decision, not a modeling one: is two points of F1 worth
tripling inference cost? Often no.

## A worked example

`sleeve_length` at 0.70, specifically `three_quarter` → `long` confusion.

1. **Ceiling check** — VLM was 84% on this attribute. Room to improve. Continue.
2. **Confusion matrix** — heavily concentrated, asymmetric: three_quarter→long often, the
   reverse rarely. Asymmetry suggests the model defaults to the majority class under
   uncertainty.
3. **Look at 30 images** — mostly case (d). The difference is genuinely visible — a few
   centimeters at the wrist — and the model is missing it. Also some case (a): a few
   genuinely long sleeves labeled three_quarter.
4. **Fix:**
   - Relabel the ~6 wrong ones (quick)
   - Class weights, since `long` dominates (one line)
   - Crop to the arm region and embed that as an additional vector
5. **Result:** 0.70 → 0.81.

No fine-tuning. No architecture changes. A crop, a loss weight, and six corrected labels.

## What not to do

**Don't add layers first.** On good embeddings, deeper heads rarely help. If a linear probe
can't separate the classes, the information probably isn't in the embedding — and more
capacity on top of missing information does nothing.

**Don't tune hyperparameters before checking data.** Learning rate sweeps are satisfying and
almost never the answer at this scale.

**Don't chase the aggregate number.** Look at per-class metrics. Improving `solid` from 0.94
to 0.95 moves the average and helps nobody.

**Don't optimize against the test set.** Every diagnostic in this lesson runs on
**validation**. Test stays sealed until you're done.

## The habit

Every eval run should produce, automatically:

- Per-attribute metrics table
- Confusion matrix per attribute (raw and row-normalized)
- Top 20 errors per attribute, as a contact sheet with predicted and true labels
- Reliability diagram and ECE per attribute

Generate them without asking. The friction of "I should go look at that" is exactly enough
to stop you, and looking at images is the thing that most reliably tells you what's wrong.

---

## Check yourself

1. An attribute scores 0.61. What two numbers do you need before you can call that bad?
2. What are the four causes of a confused pair, and roughly how often is it genuinely the
   model?
3. What does an *asymmetric* confusion pattern suggest?
4. Why does cropping to a region often beat fine-tuning for fine-grained attributes?
5. Why must all of this be done on validation rather than test?

---

Previous: [13 — Training Classifier Heads](13-training-heads.md) · Next: [15 — When to Fine-Tune](15-when-to-finetune.md)

*End of Part IV — Building.*
