# 17 — LoRA and Efficient Tuning

*Part V — Fine-Tuning*

---

LoRA gets you most of fine-tuning's benefit for about 1% of the trainable parameters. On
16GB hardware it's often the only fine-tuning you can actually run.

## The idea

Fine-tuning updates a weight matrix `W` by some amount `ΔW`. LoRA's observation: that update
is **low-rank** — it can be approximated by the product of two thin matrices.

```
Standard:  W_new = W + ΔW            ΔW is d × d        (768 × 768 = 589,824 params)

LoRA:      W_new = W + B·A           B is d × r
                                     A is r × d
                                     with r = 8:  768×8 + 8×768 = 12,288 params
```

**48× fewer parameters** for that layer. `W` itself stays frozen; only `A` and `B` train.

The intuition: adapting a model that already knows what garments look like doesn't require
rewriting its knowledge. It requires a small, structured nudge — and a low-rank matrix is
exactly a small structured nudge.

## Why it's the right tool here

**Memory.** Optimizer state (AdamW keeps two values per trainable parameter) dominates
fine-tuning memory. Cut trainable parameters 100× and that vanishes. SigLIP-base + LoRA
fits comfortably in 16GB.

**Speed.** Fewer gradients to compute and store. Noticeably faster per step.

**Forgetting resistance.** The original weights are *never modified*. Low-rank updates can
only nudge the representation, not overwrite it. Catastrophic forgetting is structurally
harder to trigger — a real advantage over full fine-tuning, not just a memory trick.

**Swappable adapters.** This is the one that matters commercially. A LoRA adapter is a few
megabytes. You can keep **one base model in memory and swap per-customer adapters at
request time.**

That last point is worth dwelling on, because it changes what you can sell.

## Per-customer adapters

Customer A shoots flat lays. Customer B shoots on-model with unusual lighting. Customer C
sells technical outerwear with its own vocabulary.

Full fine-tuning: three complete models, ~350MB each, three GPU loads. Impractical.

LoRA: one base model plus three ~5MB adapters, swapped per request.

```python
base_model = load_siglip()                       # loaded once

def predict_for(customer_id, image):
    adapter = load_adapter(f"adapters/{customer_id}.safetensors")   # ~5MB, cached
    with base_model.apply_adapter(adapter):
        return extract(image)
```

**"We fine-tune a model on your catalog"** becomes an achievable premium tier rather than an
infrastructure problem. That's a real product differentiator, and it's only practical because
adapters are small.

## Implementation

```python
from peft import LoraConfig, get_peft_model

config = LoraConfig(
    r=8,                                        # rank
    lora_alpha=16,                              # scaling (commonly 2×r)
    target_modules=["q_proj", "v_proj"],        # attention query & value
    lora_dropout=0.1,
    bias="none",
)

model = get_peft_model(base_model, config)
model.print_trainable_parameters()
# trainable: 294,912 || all: 86,192,640 || trainable%: 0.34
```

**`r` (rank)** — the capacity dial. 4–8 for small datasets, 16–32 for larger ones. Higher
rank means more capacity and more overfitting risk. **Start at 8.**

**`lora_alpha`** — scales the update by `alpha/r`. Convention is `alpha = 2r`. Leave it.

**`target_modules`** — which layers get adapters. `q_proj` and `v_proj` is the standard
minimal choice and usually sufficient. Adding `k_proj` and the MLP projections gives more
capacity at more cost; try only if rank 8 on q/v underperforms.

## Learning rate

Counter-intuitive but important: **LoRA uses a much higher learning rate than full
fine-tuning.**

| Approach | LR |
|---|---|
| Full fine-tuning | 1e-5 – 5e-5 |
| **LoRA** | **1e-4 – 1e-3** |

Because `A` and `B` are randomly initialized rather than pretrained, they need to learn from
scratch. And since the pretrained weights are frozen, there's no knowledge to damage — you
can move faster safely.

Start at 3e-4.

## Training

Otherwise identical to Lesson 16:

```python
optimizer = torch.optim.AdamW(
    [p for p in model.parameters() if p.requires_grad], lr=3e-4
)

for epoch in range(5):
    for xb, yb in dl:
        loss = sum(loss_fns[a](heads[a](model(xb)), yb[a]) for a in attributes)
        loss.backward()
        optimizer.step(); optimizer.zero_grad()
    validate_all_attributes()        # still check for regressions
```

Multi-task still applies. Early stopping still applies. Evaluating every attribute, not just
the target, still applies — LoRA resists forgetting, it doesn't eliminate it.

## Saving and loading

```python
model.save_pretrained("adapters/customer_a")     # only adapter weights, ~5MB

from peft import PeftModel
model = PeftModel.from_pretrained(base_model, "adapters/customer_a")
```

Version adapters alongside heads and taxonomy. An adapter is only valid for the exact base
model it was trained against — record the base model identifier in the adapter directory and
assert on it at load.

## Merging for inference

You can fold the adapter into the base weights, eliminating runtime overhead:

```python
merged = model.merge_and_unload()       # W += B·A, adapter gone
```

Faster inference, but you lose swappability — it's now a single specialized model.

**Merge for a dedicated single-tenant deployment. Keep unmerged for multi-tenant serving.**

## What to expect

Typical results on a few thousand labels:

```
                              fit     pattern   neckline   macro    trainable
frozen + linear               0.68      0.89      0.82      0.795          0
frozen + MLP                  0.71      0.89      0.83      0.808     ~400k
LoRA r=8 (multi-task)         0.75      0.89      0.84      0.827     ~295k
full FT last 2 blocks (MT)    0.75      0.88      0.83      0.818      ~14M
```

LoRA matches or beats full fine-tuning with 50× fewer trainable parameters. That's the
normal result at this data scale, not a fluke — with only a few thousand examples, extra
capacity mostly buys overfitting.

Note the gain over a frozen MLP head is about **2 points of macro F1**. Real, but modest.
Weigh it against losing cached embeddings and adding an adapter to version, deploy, and
debug.

## When even LoRA isn't worth it

Be honest about the tradeoff. LoRA is cheap *relative to full fine-tuning*, not cheap in
absolute terms. You still:

- Re-embed everything after every adapter change
- Lose the seconds-long iteration loop
- Add a component to version and deploy
- Need GPU time for training

If frozen embeddings plus a good head gets you to a shippable coverage-at-threshold number,
**ship that.** Revisit when you have 20k+ human-verified labels and a customer asking for
better on a specific attribute.

## Other efficient methods, briefly

**Adapters** — small bottleneck layers inserted between blocks. Predates LoRA, similar idea,
adds inference latency (LoRA can be merged; these can't).

**Prefix/prompt tuning** — learn input tokens instead of weights. Strong for language, weaker
for vision.

**BitFit** — train only bias terms. Extremely cheap, surprisingly decent, worth a try before
LoRA if you're very constrained.

**QLoRA** — quantize the base to 4-bit, then LoRA on top. Built for large language models.
Overkill for an 86M-parameter vision backbone.

LoRA is the right default for your case. The others are worth knowing, not worth trying
first.

---

## Check yourself

1. Why does LoRA use a *higher* learning rate than full fine-tuning?
2. Why does LoRA resist catastrophic forgetting structurally, rather than just incidentally?
3. What product capability do swappable adapters enable that full fine-tuning can't?
4. When should you merge an adapter, and what do you give up?
5. LoRA gives +2 macro F1 over a frozen MLP head. Name three costs to weigh against that.

---

Previous: [16 — How Fine-Tuning Works](16-finetuning.md) · Next: [18 — The Cascade](18-cascade.md)

*End of Part V — Fine-Tuning.*
