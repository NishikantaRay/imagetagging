# 06 — Training Heads

*Part B — The Core Pipeline* · Implements [`course/13`](../course/13-training-heads.md)

---

## What we're building

`train.py` — the only model you train. One small classifier per attribute, reading cached
embeddings.

Training all five takes **under two minutes on CPU**.

---

## The math, worked end to end

### Softmax

A head outputs raw scores (logits), one per value. Softmax turns them into probabilities:

```
              exp(zᵢ)
  pᵢ  =  ───────────────
          Σⱼ exp(zⱼ)
```

Worked on a 5-value `sleeve_length` head:

```
values   = [sleeveless, short, three_quarter, long,  unknown]
logits z = [    -1.2,    0.4,       2.1,       1.8,   -0.7  ]

exp(z)   = [  0.3012,  1.4918,    8.1662,    6.0496,  0.4966]
sum      =   16.5054

p        = [  0.0182,  0.0904,    0.4948,    0.3665,  0.0301]
                                    ↑         ↑
                              predicted    close second

check: 0.0182+0.0904+0.4948+0.3665+0.0301 = 1.0000 ✓
```

Prediction: `three_quarter` at **0.495** confidence. Note `long` at 0.367 — the model is
genuinely torn, exactly the case Chapter 8's threshold routes to review.

### Cross-entropy loss

If the true answer is `three_quarter` (index 2):

```
  L  =  −log(p_true)  =  −log(0.4948)  =  0.7037
```

Behavior across confidences:

```
p_true = 0.99  →  L = 0.0101      confident and right: tiny loss
p_true = 0.50  →  L = 0.6931      uncertain: moderate
p_true = 0.10  →  L = 2.3026      confident and wrong: large
p_true = 0.01  →  L = 4.6052      very confident and wrong: huge
```

The asymmetry is the point: the loss punishes confident mistakes far harder than uncertain
ones. That's what drives the model toward calibrated-ish behavior — though not far enough,
which is why Chapter 8 exists.

### Class weights

Your `pattern` distribution:

```
value      count    frequency
solid      1,812      60.4%
stripe       412      13.7%
floral       388      12.9%
check        231       7.7%
graphic      104       3.5%
unknown       53       1.8%
           ─────
           3,000
```

Balanced weighting sets `wᵢ = n / (k · nᵢ)` where `k` is the number of classes:

```
w_solid   = 3000 / (6 × 1812) =  0.276
w_stripe  = 3000 / (6 ×  412) =  1.214
w_floral  = 3000 / (6 ×  388) =  1.289
w_check   = 3000 / (6 ×  231) =  2.165
w_graphic = 3000 / (6 ×  104) =  4.808
w_unknown = 3000 / (6 ×   53) =  9.434
```

A mistake on `unknown` now costs **34× more** than a mistake on `solid`. Without this, the
model predicts `solid` for everything and scores 60%.

---

## The code

```python
# src/train.py
from __future__ import annotations
from collections import defaultdict
from pathlib import Path
import argparse, json

import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import TensorDataset, DataLoader

from config import CACHE, DATA, MODELS, DEVICE, EMBED_DIM, BACKBONE_ID
from taxonomy import Taxonomy, Attribute
from embed import load_cache


# ---------------------------------------------------------------- model

class AttributeHead(nn.Module):
    def __init__(self, dim: int, n_classes: int, hidden: int | None = None,
                 dropout: float = 0.2):
        super().__init__()
        if hidden:
            self.net = nn.Sequential(
                nn.Linear(dim, hidden), nn.GELU(), nn.Dropout(dropout),
                nn.Linear(hidden, n_classes))
        else:
            self.net = nn.Linear(dim, n_classes)

    def forward(self, x):
        return self.net(x)                      # logits


# ---------------------------------------------------------------- data

def load_splits() -> dict[str, str]:
    return {json.loads(l)["product_id"]: json.loads(l)["split"]
            for l in (DATA / "splits.jsonl").open()}


def load_labels(attribute: str, sources=("vlm", "human")) -> dict[str, str]:
    """image_id -> value. Later rows win (append-only corrections)."""
    out: dict[str, str] = {}
    for line in (DATA / "labels.jsonl").open():
        r = json.loads(line)
        if r["attribute"] == attribute and r["source"] in sources:
            out[r["image_id"]] = r["value"]
    return out


def assemble(attr: Attribute, vectors, image_ids, id_to_product, splits):
    labels = load_labels(attr.name)
    index = {iid: i for i, iid in enumerate(image_ids)}
    classes = attr.value_names

    buckets = {"train": ([], []), "val": ([], []), "test": ([], [])}
    for image_id, value in labels.items():
        if image_id not in index or value not in classes:
            continue
        split = splits.get(id_to_product.get(image_id), "train")
        if split not in buckets:
            continue
        buckets[split][0].append(vectors[index[image_id]])
        buckets[split][1].append(classes.index(value))

    out = {}
    for split, (xs, ys) in buckets.items():
        X = np.stack(xs) if xs else np.empty((0, EMBED_DIM), np.float32)
        y = np.array(ys, dtype=np.int64)
        out[split] = (X, y)
    return out, classes


# ---------------------------------------------------------------- training

def class_weights(y: np.ndarray, n_classes: int) -> torch.Tensor:
    counts = np.bincount(y, minlength=n_classes).astype(np.float64)
    counts[counts == 0] = 1.0                               # avoid div by zero
    w = len(y) / (n_classes * counts)
    return torch.tensor(w, dtype=torch.float32, device=DEVICE)


def train_head(Xtr, ytr, Xva, yva, n_classes: int, hidden=None,
               epochs=100, lr=1e-3, patience=8, weight_decay=1e-4):
    head = AttributeHead(Xtr.shape[1], n_classes, hidden).to(DEVICE)
    opt = torch.optim.AdamW(head.parameters(), lr=lr, weight_decay=weight_decay)
    loss_fn = nn.CrossEntropyLoss(weight=class_weights(ytr, n_classes))

    Xtr_t = torch.tensor(Xtr, device=DEVICE); ytr_t = torch.tensor(ytr, device=DEVICE)
    Xva_t = torch.tensor(Xva, device=DEVICE); yva_t = torch.tensor(yva, device=DEVICE)
    loader = DataLoader(TensorDataset(Xtr_t, ytr_t), batch_size=256, shuffle=True)

    best_loss, best_state, bad, best_epoch = float("inf"), None, 0, 0
    for epoch in range(epochs):
        head.train()
        for xb, yb in loader:
            opt.zero_grad()
            loss_fn(head(xb), yb).backward()
            opt.step()

        head.eval()
        with torch.no_grad():
            vloss = loss_fn(head(Xva_t), yva_t).item()

        if vloss < best_loss - 1e-4:
            best_loss, bad, best_epoch = vloss, 0, epoch
            best_state = {k: v.detach().clone() for k, v in head.state_dict().items()}
        else:
            bad += 1
            if bad >= patience:
                break

    head.load_state_dict(best_state)
    return head, best_loss, best_epoch


@torch.no_grad()
def accuracy(head, X, y) -> float:
    if len(y) == 0:
        return float("nan")
    head.eval()
    pred = head(torch.tensor(X, device=DEVICE)).argmax(dim=1).cpu().numpy()
    return float((pred == y).mean())


# ---------------------------------------------------------------- driver

def train_all(hidden=None, out_path: Path = MODELS / "heads.pt"):
    tax = Taxonomy.load()
    vectors, image_ids, meta = load_cache()
    splits = load_splits()

    from images import read_manifest
    id_to_product = {r.image_id: r.product_id for r in read_manifest() if r.ok}

    bundle = {"backbone": BACKBONE_ID, "taxonomy_version": tax.version,
              "dim": vectors.shape[1], "heads": {}}

    print(f"{'attribute':16s} {'train':>7s} {'val':>6s} {'test':>6s} "
          f"{'ep':>4s} {'trainA':>7s} {'valA':>7s}")
    print("-" * 60)

    for name, attr in tax.attributes.items():
        if attr.cardinality != "one":
            continue                                # multi-label: see note below

        data, classes = assemble(attr, vectors, image_ids, id_to_product, splits)
        (Xtr, ytr), (Xva, yva), (Xte, yte) = data["train"], data["val"], data["test"]

        if len(ytr) < 50 or len(yva) < 10:
            print(f"{name:16s} insufficient data ({len(ytr)} train) — skipped")
            continue

        head, vloss, epoch = train_head(Xtr, ytr, Xva, yva, len(classes), hidden)

        bundle["heads"][name] = {
            "state_dict": {k: v.cpu() for k, v in head.state_dict().items()},
            "classes": classes, "hidden": hidden,
            "n_train": int(len(ytr)), "val_loss": float(vloss),
        }

        print(f"{name:16s} {len(ytr):7,d} {len(yva):6,d} {len(yte):6,d} "
              f"{epoch:4d} {accuracy(head, Xtr, ytr):7.3f} {accuracy(head, Xva, yva):7.3f}")

    torch.save(bundle, out_path)
    print(f"\nsaved {len(bundle['heads'])} heads -> {out_path}")
    return bundle


def load_heads(path: Path = MODELS / "heads.pt"):
    bundle = torch.load(path, map_location=DEVICE, weights_only=False)
    if bundle["backbone"] != BACKBONE_ID:
        raise RuntimeError(
            f"Heads were trained on {bundle['backbone']!r} but config says "
            f"{BACKBONE_ID!r}. Embeddings are not comparable across backbones.")
    heads = {}
    for name, spec in bundle["heads"].items():
        head = AttributeHead(bundle["dim"], len(spec["classes"]), spec["hidden"])
        head.load_state_dict(spec["state_dict"])
        heads[name] = {"head": head.to(DEVICE).eval(), "classes": spec["classes"]}
    return heads, bundle


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--hidden", type=int, default=None,
                    help="hidden layer size; omit for a linear probe")
    args = ap.parse_args()
    train_all(args.hidden)
```

---

## Run it

```bash
uv run python src/train.py
```

```
attribute          train    val   test   ep  trainA    valA
------------------------------------------------------------
neckline           2,104    451    445   34   0.912   0.831
sleeve_length      2,104    451    445   28   0.884   0.812
pattern            2,104    451    445   41   0.941   0.897
fit                2,104    451    445   19   0.798   0.643

saved 4 heads -> models/heads.pt
```

**Under two minutes total.** That's the payoff from cached embeddings — you can try twenty
ideas in an afternoon.

Read the `trainA` vs `valA` gap. `fit` at 0.798 train / 0.643 val is a wide gap — some
overfitting, but early stopping caught it at epoch 19. `pattern` at 0.941/0.897 is a healthy
gap.

And `fit` at 0.643 against the **0.68 label ceiling** from Chapter 5's spot-check means the
head has nearly saturated its labels. More epochs won't help; better labels would.

---

## Verify

```python
# tests/test_train.py
import numpy as np, torch
from src.train import AttributeHead, class_weights

def test_softmax_matches_hand_calculation():
    z = torch.tensor([[-1.2, 0.4, 2.1, 1.8, -0.7]])
    p = torch.softmax(z, dim=1)[0].numpy()
    expected = [0.0182, 0.0904, 0.4948, 0.3665, 0.0301]
    assert np.allclose(p, expected, atol=1e-3)
    assert abs(p.sum() - 1.0) < 1e-6

def test_cross_entropy_matches_hand_calculation():
    z = torch.tensor([[-1.2, 0.4, 2.1, 1.8, -0.7]])
    loss = torch.nn.functional.cross_entropy(z, torch.tensor([2]))
    assert abs(loss.item() - 0.7037) < 1e-3

def test_class_weights_are_inverse_frequency():
    y = np.array([0]*1812 + [1]*412 + [2]*388 + [3]*231 + [4]*104 + [5]*53)
    w = class_weights(y, 6).cpu().numpy()
    assert abs(w[0] - 0.276) < 0.01          # solid, most common
    assert abs(w[5] - 9.434) < 0.05          # unknown, rarest
    assert w[5] / w[0] > 30                  # ~34x

def test_head_output_shape():
    head = AttributeHead(768, 6)
    out = head(torch.randn(4, 768))
    assert out.shape == (4, 6)
```

```bash
uv run pytest tests/test_train.py -v
```

The first three assert the code matches the arithmetic worked above. If softmax disagrees
with the hand calculation, something is wrong with your understanding *or* your code — and
you want to know which.

---

## Multi-label heads

`detailing` is `cardinality: many`, so it needs sigmoid rather than softmax:

```python
def train_multilabel_head(Xtr, Ytr, Xva, Yva, n_values, **kw):
    """Ytr/Yva are (N, n_values) binary matrices, not class indices."""
    head = AttributeHead(Xtr.shape[1], n_values).to(DEVICE)
    opt = torch.optim.AdamW(head.parameters(), lr=1e-3, weight_decay=1e-4)

    pos = Ytr.sum(axis=0)
    pos_weight = torch.tensor((len(Ytr) - pos) / np.maximum(pos, 1),
                              dtype=torch.float32, device=DEVICE)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
    # ... same loop, then at inference:
    #   probs = torch.sigmoid(logits)
    #   keep top-k above per-value thresholds, capped at attr.max_values
```

Each value gets an independent probability and its own threshold. `pos_weight` handles the
imbalance — most garments have no ruffles, so without it the model predicts "no" for
everything.

---

## What breaks here

**`insufficient data — skipped`** — fewer than 50 training labels. Label more images
(Chapter 5), or the attribute isn't viable yet.

**`trainA 0.99 / valA 0.62`** — heavy overfitting. Reduce `--hidden` (or drop it for linear),
raise `weight_decay`, or get more labels. On frozen embeddings a linear probe rarely
overfits; if it does, you have very few labels.

**All predictions are one class** — class weights aren't being applied. Check `class_weights`
is passed to the loss.

**`RuntimeError: Heads were trained on ...`** — working as designed. You changed the
backbone. Re-embed, then retrain.

**val accuracy *higher* than train** — usually too-strong dropout, or your val set is
accidentally easier. Check your split.

---

## Check yourself

1. Compute softmax for logits `[0.5, 2.0, 1.0]` by hand, then the cross-entropy loss if the
   true class is index 1.
2. Why does a confident wrong answer produce a much larger loss than an uncertain one?
3. `pattern` has 1,812 `solid` and 53 `unknown`. What's the weight ratio, and what happens
   without weighting?
4. `fit` trains to 0.643 val against a 0.68 label ceiling. What should you do next?
5. Why does `detailing` use sigmoid instead of softmax?

---

Previous: [05 — The VLM Labeler](05-labeler.md) · Next: [07 — The Eval Harness](07-eval.md)
