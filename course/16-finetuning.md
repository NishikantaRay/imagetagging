# 16 — How Fine-Tuning Works

*Part V — Fine-Tuning*

---

You've passed the gate in Lesson 15. Here's the mechanism and the practice.

## What actually changes

Frozen backbone: gradients flow only into the head. Backbone weights never move.

```
image → [backbone: frozen] → embedding → [head: training] → prediction
                  ▲                             ▲
            no gradient                    gradient
```

Fine-tuning: gradients flow into some or all of the backbone too.

```
image → [backbone: last blocks training] → embedding → [head: training] → prediction
                  ▲                                          ▲
            gradient                                    gradient
```

The backbone now adapts its *representation* to your task, rather than just having its
fixed representation read out.

## Learning rate — the parameter that matters most

Get this wrong and nothing else saves you.

| Setting | LR |
|---|---|
| Fresh head on frozen features | 1e-3 |
| Backbone fine-tuning | **1e-5 to 5e-5** |

The backbone's weights encode knowledge from billions of images. Large updates destroy that
faster than 3,000 examples can rebuild it. **Two orders of magnitude smaller than the head's
learning rate** is the right instinct.

### Discriminative learning rates

Head and backbone are at different stages — the head is random, the backbone is expert. Give
them different rates:

```python
optimizer = torch.optim.AdamW([
    {"params": head.parameters(),            "lr": 1e-3},
    {"params": backbone_last_blocks.params(), "lr": 2e-5},
], weight_decay=0.01)
```

Some practitioners go further — layer-wise decay, where each deeper block gets a slightly
smaller rate than the one above it. Marginal benefit; skip it initially.

## Freezing selectively

```python
def unfreeze_last_n_blocks(model, n=2):
    for p in model.parameters():
        p.requires_grad = False                      # freeze everything

    blocks = model.visual.transformer.resblocks      # naming varies by library
    for block in blocks[-n:]:
        for p in block.parameters():
            p.requires_grad = True

    for p in model.visual.ln_post.parameters():      # final layernorm
        p.requires_grad = True

    trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
    total = sum(p.numel() for p in model.parameters())
    print(f"trainable: {trainable:,} / {total:,} ({100*trainable/total:.1f}%)")
```

Start with `n=2`. Print the parameter count — if it's above ~15% of total, you're
unfreezing too much for this data scale.

## Warmup

Start at a near-zero learning rate and ramp up over the first few hundred steps.

Without warmup, the first gradients come from a randomly initialized head. Those gradients
are large and meaningless, and they propagate straight into your carefully pretrained
backbone. Warmup lets the head become sane before the backbone starts moving.

```python
from torch.optim.lr_scheduler import LambdaLR

def warmup_cosine(optimizer, warmup_steps, total_steps):
    def fn(step):
        if step < warmup_steps:
            return step / max(1, warmup_steps)
        progress = (step - warmup_steps) / max(1, total_steps - warmup_steps)
        return 0.5 * (1 + math.cos(math.pi * progress))
    return LambdaLR(optimizer, fn)
```

Warmup for ~10% of total steps, then cosine decay. This is a solid default; don't overthink
the schedule.

An even simpler alternative that works well: **freeze the backbone for the first epoch**,
training only the head, then unfreeze. Same protective effect, less machinery.

## Epochs — fewer than you think

**3 to 5.** Sometimes 2.

Fine-tuning a pretrained model on a few thousand images overfits fast. The model has enormous
capacity relative to your data. By epoch 8 it has memorized your training set and your
validation loss is climbing.

Early stopping on validation loss, patience of 1–2. Save the best checkpoint.

## Catastrophic forgetting

The specific failure mode of fine-tuning: the model improves on your target and loses general
capability.

You fine-tune for `fit`. `fit` goes 0.68 → 0.74. You're pleased. Then you check the others:
`pattern` dropped 0.89 → 0.81, `neckline` 0.82 → 0.76. Net loss.

This happens because the backbone's weights are shared across everything. Specializing them
for one attribute degrades the representation for others.

**Guard against it:**

- **Always evaluate all attributes after fine-tuning, not just the target.** This is the
  step people skip and it's the one that catches the problem.
- Low learning rate, few epochs, few unfrozen blocks — all reduce the effect.
- **Train multi-task**: one backbone, all attribute heads, summed loss. The backbone must
  stay useful for everything, which structurally prevents narrow specialization.

```python
loss = sum(loss_fns[a](heads[a](features), labels[a]) for a in attributes)
```

Multi-task is the right default when fine-tuning. It's also more efficient — one backbone
pass serves every head, preserving the property that made the frozen approach attractive.

## Augmentation — carefully

Augmentation creates synthetic variety. It also creates label noise if you're careless.

**Generally safe:** small random resized crop (0.85–1.0 scale), slight rotation (±5°), mild
brightness/contrast jitter.

**Dangerous for this domain:**

- **Horizontal flip** — safe for most apparel attributes, but breaks anything side-dependent
  (asymmetric necklines, side slits, wrap direction). Check your taxonomy before enabling.
- **Color jitter** — directly corrupts `color_family` labels. Disable it for any color
  attribute, or exclude that head from augmented batches.
- **Aggressive cropping** — can crop out the hem, which destroys `length` labels. An image
  labeled `maxi` cropped to the knees is now a `midi` image with a `maxi` label.

The principle: **augmentation must preserve the label.** Any transform that could change the
correct answer is generating poison.

## Memory on limited hardware

SigLIP-base fine-tuning wants ~24GB. On 16GB:

**Gradient accumulation** — simulate a large batch with small ones:

```python
accum = 4
for i, (xb, yb) in enumerate(dl):
    loss = loss_fn(model(xb), yb) / accum
    loss.backward()
    if (i + 1) % accum == 0:
        optimizer.step()
        optimizer.zero_grad()
```

Batch 8 with accumulation 4 behaves like batch 32, at batch-8 memory.

**Mixed precision** — roughly halves activation memory:

```python
scaler = torch.cuda.amp.GradScaler()
with torch.cuda.amp.autocast():
    loss = loss_fn(model(xb), yb)
scaler.scale(loss).backward()
scaler.step(optimizer); scaler.update()
```

**Gradient checkpointing** — recompute activations instead of storing them. ~30% slower,
large memory saving.

**Or use LoRA** (Lesson 17) and sidestep most of this.

## Always compare against frozen

Run both. Report both.

```
                              fit     pattern   neckline   sleeve   macro
frozen + linear head         0.68      0.89      0.82      0.79     0.795
frozen + MLP head            0.71      0.89      0.83      0.80     0.808
fine-tuned (2 blocks)        0.74      0.81      0.76      0.77     0.770   ← worse overall
fine-tuned (2 blocks, MT)    0.75      0.88      0.83      0.81     0.818
```

Read that table. The third row is what naive single-attribute fine-tuning gets you: the
target improved, everything else regressed, and overall performance *fell*. Only the
multi-task version is an actual win, and it's a modest one for substantial added cost.

This table is why Lesson 15 pushes back so hard. Produce it before you commit.

## Serving a fine-tuned model

Practical consequences to plan for:

- **Re-embed everything.** Your entire cached embedding store is invalid. Budget the time.
- **Version the backbone.** Embeddings from different backbones are incomparable and fail
  silently. Assert on it at load.
- **Migrate gradually.** Run old and new in parallel, compare on a sample, then switch.
- **Expect the fast iteration loop to be gone.** This is the ongoing tax, and it's the one
  you'll feel every day.

---

## Check yourself

1. Why is the backbone's learning rate ~100× smaller than the head's?
2. What does warmup protect against, and what's a simpler substitute?
3. Explain catastrophic forgetting and the one evaluation step that catches it.
4. Why is multi-task fine-tuning structurally safer than single-attribute?
5. Name three augmentations that are dangerous for this specific domain, and why.

---

Previous: [15 — When to Fine-Tune](15-when-to-finetune.md) · Next: [17 — LoRA and Efficient Tuning](17-lora.md)
