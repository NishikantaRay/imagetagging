# 13 — Training Classifier Heads

*Part IV — Building*

---

This is the only model you train. It's small, it trains in under a minute on CPU, and it's
what serves production traffic.

## Start with zero-shot — it's free

Before training anything, get a baseline that requires no labels at all.

SigLIP embeds images *and text* into the same space. So you can compare an image vector to
the vector of the phrase "a photo of a v-neck top."

```python
def zero_shot(vectors, attribute, taxonomy, templates=None):
    templates = templates or ["a photo of a garment with a {} neckline"]
    values = [v for v in taxonomy["attributes"][attribute]["values"] if v != "unknown"]

    text_vecs = []
    for v in values:
        phrases = [t.format(v.replace("_", " ")) for t in templates]
        toks = tokenizer(phrases).to(DEVICE)
        with torch.no_grad():
            tv = model.encode_text(toks)
        tv = tv / tv.norm(dim=-1, keepdim=True)
        text_vecs.append(tv.mean(0))              # average over templates

    text_matrix = torch.stack(text_vecs).cpu().numpy()
    text_matrix /= np.linalg.norm(text_matrix, axis=1, keepdims=True)

    scores = vectors @ text_matrix.T              # (N, num_values)
    return values, scores
```

Run this first. It costs nothing and tells you which attributes are easy — `pattern` will
likely do well, `fit` poorly. That's your difficulty map before you spend anything on
labels.

Averaging several templates ("a photo of a {}", "a product photo of a {} top", "{} neckline
garment") reliably beats a single one. Cheap win.

**Zero-shot is a baseline, not a product.** If a trained head can't beat it, something is
wrong with your labels or your training — investigate rather than shipping the head.

## The trained head

```python
import torch.nn as nn

class AttributeHead(nn.Module):
    def __init__(self, dim=768, n_classes=9, hidden=None, dropout=0.2):
        super().__init__()
        if hidden:
            self.net = nn.Sequential(
                nn.Linear(dim, hidden), nn.ReLU(), nn.Dropout(dropout),
                nn.Linear(hidden, n_classes),
            )
        else:
            self.net = nn.Linear(dim, n_classes)    # start here

    def forward(self, x):
        return self.net(x)                          # logits, not probabilities
```

**Start with the linear version.** On good embeddings it's often within a point or two of
anything fancier, it can't overfit meaningfully, and it trains in seconds. Add a hidden
layer only if you measure a gain.

Return **logits**, not softmax output. You need raw logits for temperature scaling in
Lesson 10.

## Training loop

```python
from torch.utils.data import TensorDataset, DataLoader

def train_head(X_train, y_train, X_val, y_val, n_classes,
               epochs=50, lr=1e-3, class_weights=None, patience=5):
    head = AttributeHead(X_train.shape[1], n_classes).to(DEVICE)
    opt = torch.optim.AdamW(head.parameters(), lr=lr, weight_decay=1e-4)
    loss_fn = nn.CrossEntropyLoss(weight=class_weights)

    Xtr = torch.tensor(X_train).to(DEVICE); ytr = torch.tensor(y_train).to(DEVICE)
    Xva = torch.tensor(X_val).to(DEVICE);   yva = torch.tensor(y_val).to(DEVICE)
    dl = DataLoader(TensorDataset(Xtr, ytr), batch_size=256, shuffle=True)

    best, best_state, bad = float("inf"), None, 0
    for epoch in range(epochs):
        head.train()
        for xb, yb in dl:
            opt.zero_grad()
            loss_fn(head(xb), yb).backward()
            opt.step()

        head.eval()
        with torch.no_grad():
            vloss = loss_fn(head(Xva), yva).item()

        if vloss < best - 1e-4:
            best, best_state, bad = vloss, {k: v.clone() for k, v in head.state_dict().items()}, 0
        else:
            bad += 1
            if bad >= patience:
                break                                # early stopping

    head.load_state_dict(best_state)
    return head
```

**Early stopping on validation loss** is the whole regularization story here. When
validation loss starts rising, the model is memorizing train data. Stop and keep the best
weights.

Note the entire dataset fits on the device as one tensor — a few thousand × 768 floats is
nothing. This is why training takes seconds.

## Class imbalance

Your catalog is 60% `solid`. Without correction the model learns to always say `solid`.

```python
from sklearn.utils.class_weight import compute_class_weight

weights = compute_class_weight("balanced", classes=np.arange(n_classes), y=y_train)
class_weights = torch.tensor(weights, dtype=torch.float32).to(DEVICE)
```

This weights the loss inversely to class frequency, so a `tie_dye` mistake costs more than a
`solid` mistake. It's the simplest effective fix and usually sufficient.

Alternatives if it isn't: oversample rare classes, or focal loss. Try class weights first —
they're one line and they don't distort your data distribution.

## Multi-label attributes

For `cardinality: many`, each value is an independent yes/no. Two changes:

```python
loss_fn = nn.BCEWithLogitsLoss(pos_weight=pos_weights)   # not CrossEntropy

# y is now a (N, n_values) binary matrix, not class indices
# at inference:
probs = torch.sigmoid(logits)
predicted = [values[i] for i, p in enumerate(probs) if p > thresholds[i]]
```

Sigmoid per value, not softmax across values. Each gets its own threshold, tuned
independently. And enforce the taxonomy's `max_values` cap — take the top-k by probability
— because multi-label models over-predict.

## Handling `unknown`

Two options, and the choice matters.

**Treat it as a class.** Simple. The model learns to predict `unknown` when the embedding
resembles other unknowns. Works reasonably when `unknown` means "image doesn't show it" —
because those images genuinely do look alike (folded, cropped, dark).

**Exclude it and rely on confidence.** Train only on known values, then return `unknown`
when max probability falls below the abstain threshold. More principled, ties directly into
calibration, but requires good calibration to work.

**Do both.** Include `unknown` as a class *and* apply the abstain threshold. They catch
different cases: the class catches "this image type typically shows nothing," the threshold
catches "this specific prediction is uncertain."

## Train all attributes at once

```python
def train_all(embeddings, labels_df, taxonomy, splits):
    heads = {}
    for attr_name, attr in taxonomy["attributes"].items():
        sub = labels_df[labels_df.attribute == attr_name]
        X, y, classes = assemble(sub, embeddings, attr)

        tr, va, te = apply_splits(sub, splits)          # product-level, from Lesson 7
        head = train_head(X[tr], y[tr], X[va], y[va], len(classes))
        T = fit_temperature(head(X[va]), y[va])         # from Lesson 10

        heads[attr_name] = {"head": head, "temperature": T, "classes": classes}
        print(f"{attr_name}: trained, T={T:.2f}")
    return heads
```

Ten attributes, ten heads, a few minutes total. All reading the same cached embeddings.

This is the payoff from Lesson 3: the expensive step happened once, and every attribute
after it is nearly free.

## Inference

```python
@torch.no_grad()
def predict(vector, heads, thresholds):
    out = {}
    for name, h in heads.items():
        logits = h["head"](torch.tensor(vector).unsqueeze(0).to(DEVICE))
        probs = torch.softmax(logits / h["temperature"], dim=-1)[0]   # calibrated
        conf, idx = probs.max(0)
        conf, value = conf.item(), h["classes"][idx.item()]

        hi, lo = thresholds[name]["accept"], thresholds[name]["abstain"]
        status = "auto_accept" if conf >= hi else ("abstain" if conf < lo else "needs_review")

        out[name] = {"value": value if status != "abstain" else "unknown",
                     "confidence": conf, "status": status, "source": "classifier"}
    return out
```

Three zones, per Lesson 10. Note `source: "classifier"` — provenance from
`FEATURES.md` §2.1, so a customer can audit where each value came from.

## Versioning

Save everything needed to reproduce a prediction:

```python
torch.save({
    "heads": {k: v["head"].state_dict() for k, v in heads.items()},
    "temperatures": {k: v["temperature"] for k, v in heads.items()},
    "classes": {k: v["classes"] for k, v in heads.items()},
    "backbone": "ViT-B-16-SigLIP/webli",
    "taxonomy_version": taxonomy["version"],
    "trained_at": datetime.utcnow().isoformat(),
    "train_label_count": len(labels_df),
}, f"models/heads_v{version}.pt")
```

`backbone` is critical. Heads trained on SigLIP embeddings are meaningless applied to CLIP
embeddings — and the failure is silent, producing plausible-looking garbage. Store it and
assert on it at load time.

## What good looks like

After a first training run on ~3,000 VLM labels, roughly:

| Attribute | Expected macro F1 |
|---|---|
| `pattern` | 0.85–0.92 |
| `color_family` | 0.88–0.95 |
| `neckline` | 0.75–0.85 |
| `sleeve_length` | 0.70–0.82 |
| `fit` | 0.55–0.70 |

If `fit` comes in at 0.60, that's **normal**, not a failure. It's a subjective attribute,
your VLM labels for it are noisy, and it's fine-grained. Lesson 14 is about what to do next.

If `pattern` comes in at 0.55, something is wrong — bad split, mismatched embeddings, or
broken label alignment. Check the pipeline before touching hyperparameters.

---

## Check yourself

1. Why run zero-shot before training anything?
2. Why does the head return logits instead of probabilities?
3. Your model predicts `solid` for 95% of images. What's happening and what's the one-line
   fix?
4. Why must the backbone identifier be saved with the heads?
5. `fit` scores 0.62 and `pattern` scores 0.54. Which is the surprise, and what does it
   suggest?

---

Previous: [12 — The Embedding Pipeline](12-embedding-pipeline.md) · Next: [14 — Diagnosing a Weak Attribute](14-diagnosis.md)
