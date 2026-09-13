# 15 — When to Fine-Tune (and When Not To)

*Part V — Fine-Tuning*

---

Fine-tuning means updating the backbone's weights on your data, instead of only training a
head on top of frozen features.

It's the technique people reach for first. It should be close to last.

## The gate

Do not fine-tune until **all** of these are true:

1. **You have a hand-labeled eval set** and know your real per-attribute numbers
2. **You know your label ceiling** — self-agreement rate and VLM accuracy for this attribute
3. **You've looked at 30 misclassified images** and confirmed case (d): the model is
   genuinely missing a visible distinction
4. **You've tried the cheap fixes** — class weights, more boundary labels, region crops,
   higher-resolution backbone
5. **The attribute matters commercially** — a customer actually filters on it

If any of these is false, stop. The expected value of fine-tuning is negative and you'll
spend days learning that.

## Why the resistance

**It's usually not the bottleneck.** Lesson 14: roughly 70% of weak attributes are label or
taxonomy problems. Fine-tuning a model on bad labels produces a model that reproduces bad
labels more confidently.

**You lose the cached-embedding workflow.** This is the underrated cost. Right now every
experiment takes seconds because embeddings are cached. Fine-tune and every experiment
requires re-embedding your whole dataset. Your iteration loop goes from seconds to hours,
and slow iteration is what actually kills projects.

**It fragments your system.** Frozen backbone: one embedding serves twelve attributes.
Fine-tune per attribute and you need a separate forward pass each — twelve times the
inference cost, twelve models to version and deploy.

**It can make things worse.** Catastrophic forgetting is real. Fine-tune aggressively on
3,000 images and the backbone loses general visual knowledge. Your target attribute improves
two points; three others drop five.

**Hardware.** Full fine-tuning of SigLIP-base wants 24GB+ VRAM. Your 16GB M4 will struggle
or fail. That's a rented GPU and a real cost.

## When it's genuinely right

**A persistent fine-grained distinction across many attributes.** If several attributes all
depend on detail the frozen backbone averages away — and crops haven't fixed it — the
backbone genuinely isn't representing what you need.

**Domain shift.** Your customer's imagery is unlike SigLIP's training data: technical
flat-lay-only catalogs, unusual photographic conventions, a non-apparel vertical. Here the
backbone's priors genuinely don't fit and adapting it helps broadly.

**You have real labeled volume.** 20,000+ human-verified labels from the review loop. At
that scale fine-tuning has enough signal to justify itself.

**Accuracy is the product and you're at the frontier.** You've squeezed everything else,
you're at 0.84 on a commercially critical attribute, and 0.89 wins deals. Then it's a
business decision with a clear return.

Note that three of those four describe a company with customers and accumulated data — not
a project in week three.

## Ordered alternatives

Before fine-tuning, in increasing cost:

| Fix | Cost | Typical gain |
|---|---|---|
| Class weights | 1 line | 0–3 pts on rare classes |
| More labels at the boundary | Hours + $ | 2–8 pts |
| Fix taxonomy definitions, relabel | Days | 3–15 pts |
| Region cropping | Half a day | 5–12 pts on local attributes |
| Multi-crop concatenated embeddings | Half a day | 2–6 pts |
| Higher-res backbone | Hours, 3× inference | 2–5 pts |
| **Fine-tuning** | **Days + GPU** | **2–8 pts** |

Fine-tuning's gain is not larger than the alternatives. It's just far more expensive.

## The half-measure worth knowing

There's a middle option most people skip: **train a deeper head.**

Instead of a linear probe, use a 2–3 layer MLP with more capacity. Still trains on cached
embeddings in seconds. Still one forward pass through the backbone. No forgetting risk.

```python
nn.Sequential(
    nn.Linear(768, 512), nn.GELU(), nn.Dropout(0.3),
    nn.Linear(512, 256), nn.GELU(), nn.Dropout(0.3),
    nn.Linear(256, n_classes),
)
```

If the information *is* in the embedding but not linearly separable, this recovers it. If a
deeper head doesn't help, that's decent evidence the information genuinely isn't there —
which is the actual signal that fine-tuning might.

**Use it as a diagnostic.** Deeper head helps → the embedding had it, you just needed
capacity. Deeper head doesn't help → the backbone isn't capturing it, and fine-tuning is
now a reasonable hypothesis.

## Partial unfreezing

If you do proceed, don't fine-tune everything. Unfreeze only the **last few blocks**.

Early layers detect edges and textures — universal, already correct, and nothing in your
3,000 images will improve them. Late layers compose those into object-level concepts, and
that's where specialization lives.

Unfreezing the last 2–4 transformer blocks typically captures most of the available gain at
a fraction of the memory and a fraction of the forgetting risk.

Better still: **LoRA** (Lesson 17), which gets you adaptation with ~1% of the trainable
parameters and fits comfortably in 16GB.

## A decision procedure

```
Attribute underperforming
        │
        ├─ Do you know the label ceiling? ──── No ──► measure it first
        │                                              (Lesson 6, 11)
        ├─ Looked at 30 errors? ────────────── No ──► look at them
        │                                              (Lesson 14)
        ├─ Cause is (a)/(b)/(c)? ───────────── Yes ─► fix data or taxonomy
        │
        ├─ Tried crops + more labels? ──────── No ──► try those
        │
        ├─ Deeper head helps? ──────────────── Yes ─► ship it, done
        │
        ├─ 20k+ verified labels? ───────────── No ──► collect more first
        │
        ├─ Commercially critical? ──────────── No ──► accept current accuracy
        │
        └─────────────────────────────────────────► fine-tune (Lesson 16/17)
```

Most paths exit before the bottom. That's the point.

## What "accept current accuracy" means

It's a real option, not a failure.

`fit` at 0.68 doesn't mean you ship garbage. It means you set a high confidence threshold,
auto-accept the 40% of predictions the model is genuinely sure about, and route the rest to
review. The customer still gets 40% of an empty field filled at 95% precision, for free.

Lesson 10's coverage-at-threshold framing is what makes a mediocre model commercially
useful. **A calibrated 0.68 model is worth more than an uncalibrated 0.80 one**, because you
can make a promise about the first and not the second.

Don't fine-tune to fix a number that calibration already handled.

---

## Check yourself

1. List the five conditions that should hold before fine-tuning.
2. Why is losing cached embeddings a bigger practical cost than the GPU time?
3. How does a deeper head serve as a *diagnostic* for whether fine-tuning will help?
4. Why unfreeze only the last few blocks rather than the whole backbone?
5. An attribute sits at 0.68 and won't budge. Give a commercially viable response that
   isn't fine-tuning.

---

Previous: [14 — Diagnosing a Weak Attribute](14-diagnosis.md) · Next: [16 — How Fine-Tuning Works](16-finetuning.md)
