# 12 — The Embedding Pipeline

*Part IV — Building*

---

Embed every image once, cache the vectors, never pay again. This is the step that makes
everything afterward fast enough to iterate on.

## Device handling — write this first

One line makes your code run on your laptop and on a rented GPU without edits:

```python
import torch

def get_device():
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"          # Apple Silicon
    return "cpu"

DEVICE = get_device()
```

Write it now, before you need it. Hardcoding `cpu` or `cuda` anywhere is a portability bug
you'll pay for later.

## Loading the model

```python
import open_clip

model, _, preprocess = open_clip.create_model_and_transforms(
    "ViT-B-16-SigLIP", pretrained="webli"
)
model = model.to(DEVICE).eval()
tokenizer = open_clip.get_tokenizer("ViT-B-16-SigLIP")
```

`preprocess` is the model's own transform pipeline — correct resize, correct normalization
constants. **Use it. Do not reimplement it.** Wrong normalization constants are a silent
bug: everything runs, vectors look plausible, quality is quietly worse.

`.eval()` disables dropout and batchnorm updating. Forgetting it gives you non-deterministic
embeddings.

## Batched extraction

Batching is the single biggest performance lever. One image at a time leaves the GPU mostly
idle.

```python
import numpy as np
from torch.utils.data import Dataset, DataLoader
from PIL import Image

class ImageDataset(Dataset):
    def __init__(self, paths, preprocess):
        self.paths, self.preprocess = paths, preprocess

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i):
        try:
            img = Image.open(self.paths[i]).convert("RGB")
            return self.preprocess(img), i
        except Exception:
            return torch.zeros(3, 224, 224), -1        # flag failure, don't crash

@torch.no_grad()
def embed_all(paths, batch_size=64, num_workers=4):
    ds = ImageDataset(paths, preprocess)
    dl = DataLoader(ds, batch_size=batch_size, num_workers=num_workers, shuffle=False)

    vecs, ok_idx = [], []
    for batch, idxs in dl:
        batch = batch.to(DEVICE, non_blocking=True)
        feats = model.encode_image(batch)
        feats = feats / feats.norm(dim=-1, keepdim=True)    # L2 normalize
        vecs.append(feats.cpu().numpy().astype(np.float32))
        ok_idx.extend(i.item() for i in idxs)

    return np.concatenate(vecs), ok_idx
```

Four things matter here:

**`@torch.no_grad()`** — you're not training. Without it PyTorch builds a gradient graph,
wasting memory and time for nothing.

**L2 normalization** — makes cosine similarity a plain dot product later. Do it once at
write time, not on every query.

**`num_workers`** — image decoding is CPU-bound and will otherwise starve the GPU. On an M4,
4 is reasonable.

**Never crash on a bad image.** Real catalogs contain truncated JPEGs and files that are
actually HTML error pages. Return a zero vector with a `-1` flag and filter afterward.
A pipeline that dies on image 38,000 of 44,000 is infuriating.

## Batch size on 16GB

| Model | Batch (MPS, 16GB) |
|---|---|
| SigLIP-base (ViT-B/16) | 64–128 |
| SigLIP-large | 16–32 |

If you hit memory errors, halve it. Larger batches help until you saturate the device;
past that they only risk OOM.

## fp16

Half precision is roughly 2× faster with no meaningful accuracy loss for embedding work:

```python
model = model.to(DEVICE).eval()
if DEVICE == "cuda":
    model = model.half()
    # ... and batch = batch.to(DEVICE).half()
```

Solid on CUDA. MPS support for fp16 is less consistent — benchmark it on your machine
rather than assuming.

## Storage

At development scale, keep it simple:

```python
np.save("embeddings.npy", vectors)                        # (N, 768) float32
with open("embedding_ids.json", "w") as f:
    json.dump(image_ids, f)                               # parallel index
```

44k × 768 × 4 bytes ≈ **130MB**. Loads into memory instantly. Nothing more sophisticated is
warranted yet.

For production, pgvector:

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE image_embeddings (
    image_id   TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    model      TEXT NOT NULL,        -- which backbone
    embedding  vector(768),
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX ON image_embeddings USING hnsw (embedding vector_cosine_ops);
```

Store `model` explicitly. When you upgrade backbones you'll have two generations of vectors
coexisting, and mixing them silently produces nonsense — vectors from different models are
not comparable.

## Incremental embedding

Never re-embed what you've already done:

```python
def embed_new(all_paths, cache_path="embeddings.npy", ids_path="embedding_ids.json"):
    if os.path.exists(ids_path):
        known = set(json.load(open(ids_path)))
        existing = np.load(cache_path)
    else:
        known, existing = set(), np.empty((0, 768), dtype=np.float32)

    todo = [p for p in all_paths if image_id_of(p) not in known]
    if not todo:
        return existing

    new_vecs, _ = embed_all(todo)
    combined = np.concatenate([existing, new_vecs])
    np.save(cache_path, combined)
    json.dump(list(known) + [image_id_of(p) for p in todo], open(ids_path, "w"))
    return combined
```

Customers add products continuously. Batch jobs resume after failure. Make incremental the
default path, not an optimization you add later.

## Immediate payoff: duplicate detection

You have the vectors. This is now a few lines, and it's a genuinely impressive demo because
it finds problems the customer didn't know they had.

```python
def find_duplicates(vectors, ids, threshold=0.98):
    sims = vectors @ vectors.T           # works because vectors are L2-normalized
    np.fill_diagonal(sims, 0)
    i, j = np.where(sims > threshold)
    return [(ids[a], ids[b], float(sims[a, b])) for a, b in zip(i, j) if a < b]
```

For 44k images that's a 44k×44k matrix — about 7.7GB in float32. Chunk it:

```python
def find_duplicates_chunked(vectors, ids, threshold=0.98, chunk=2000):
    out = []
    for start in range(0, len(vectors), chunk):
        block = vectors[start:start + chunk] @ vectors.T
        for row, col in zip(*np.where(block > threshold)):
            g = start + row
            if g < col:
                out.append((ids[g], ids[col], float(block[row, col])))
    return out
```

Run it on the first customer catalog you touch. "You have 3,400 duplicate images" is a
strong opening.

## Timing expectations

On an M4 with SigLIP-base at batch 64: **roughly 30–45 minutes for 44k images**, mostly
bounded by image decoding rather than the model.

Time it before considering a rented GPU. If decoding is the bottleneck, more `num_workers`
or pre-resized images helps more than better hardware — and people rent GPUs to fix problems
that turn out to be an unbatched loop or a starved dataloader.

## Sanity-check the output

Before building on the vectors, verify they're sensible:

```python
# 1. Norms should all be ~1.0 after normalization
assert np.allclose(np.linalg.norm(vectors, axis=1), 1.0, atol=1e-3)

# 2. No NaNs (indicates a bad image or fp16 overflow)
assert not np.isnan(vectors).any()

# 3. Nearest neighbors should look alike — check by eye
q = 42
sims = vectors @ vectors[q]
top = np.argsort(-sims)[1:6]
print([ids[i] for i in top])     # open these. Do they look like image 42?
```

That third check is the one that matters. Open the images. If the nearest neighbors of a
floral dress are five other floral dresses, your pipeline works. If they're random,
something is wrong — usually preprocessing, usually normalization.

Two minutes of looking here saves days of confusion later.

---

## Check yourself

1. Why L2-normalize at write time instead of computing cosine similarity at query time?
2. What does `@torch.no_grad()` save you, and why is it safe here?
3. Your GPU sits at 30% utilization during embedding. What's the likely cause?
4. Why store the backbone name alongside each vector?
5. What's the fastest way to confirm your embedding pipeline is correct?

---

Previous: [11 — The VLM Labeler](11-vlm-labeler.md) · Next: [13 — Training Classifier Heads](13-training-heads.md)
