# 04 — The Embedder

*Part B — The Core Pipeline* · Implements [`course/03`](../course/03-embeddings.md), [`course/12`](../course/12-embedding-pipeline.md)

---

## What we're building

`embed.py` — turns 44k images into 44k vectors, cached to disk, incrementally resumable.

This runs once. Everything afterward reads the cache, which is why experiments take seconds
instead of hours.

---

## The math: cosine similarity on normalized vectors

Cosine similarity is the cosine of the angle between two vectors:

```
                  a · b              Σ aᵢbᵢ
  cos(a, b)  =  ─────────  =  ─────────────────────
                ‖a‖ ‖b‖        √(Σaᵢ²) · √(Σbᵢ²)
```

Worked on 3-dim vectors:

```
a = [1, 2, 2]          b = [2, 3, 1]

a · b   = (1)(2) + (2)(3) + (2)(1) = 2 + 6 + 2 = 10
‖a‖     = √(1 + 4 + 4)   = √9  = 3
‖b‖     = √(4 + 9 + 1)   = √14 = 3.7417

cos     = 10 / (3 × 3.7417) = 10 / 11.2250 = 0.8909
```

Now normalize first:

```
â = a/3       = [0.3333, 0.6667, 0.6667]
b̂ = b/3.7417  = [0.5345, 0.8018, 0.2673]

â · b̂ = (0.3333)(0.5345) + (0.6667)(0.8018) + (0.6667)(0.2673)
      = 0.1782 + 0.5345 + 0.1782
      = 0.8909                                  ← identical ✓
```

**On normalized vectors, cosine similarity *is* the dot product.** No division at query
time. For 44k×44k comparisons that's a single matrix multiply instead of 1.9 billion
divisions.

That's why we normalize at write time, always.

### And the L2 connection

For normalized vectors, squared Euclidean distance and cosine are the same ranking:

```
‖a − b‖²  =  ‖a‖² + ‖b‖² − 2(a·b)
          =  1 + 1 − 2·cos(a,b)
          =  2 − 2·cos(a,b)
```

Worked:

```
cos = 0.8909   →   ‖a−b‖² = 2 − 2(0.8909) = 0.2182   →   ‖a−b‖ = 0.4671
```

As cosine rises, L2 falls, monotonically. **Same ordering.** So "L2 vs cosine" isn't a
modality choice — it's determined by normalization. Chapter 9 uses this.

---

## The code

```python
# src/embed.py
from __future__ import annotations
from pathlib import Path
import argparse, json

import numpy as np
import torch
import open_clip
from torch.utils.data import Dataset, DataLoader
from tqdm import tqdm

from config import (CACHE, IMAGES, DEVICE, BACKBONE, PRETRAINED,
                    BACKBONE_ID, EMBED_DIM)
from images import read_manifest, load_rgb

VEC_PATH = CACHE / "embeddings.npy"
IDS_PATH = CACHE / "embedding_ids.json"

_model = _preprocess = None


def get_model():
    global _model, _preprocess
    if _model is None:
        _model, _, _preprocess = open_clip.create_model_and_transforms(
            BACKBONE, pretrained=PRETRAINED)
        _model = _model.to(DEVICE).eval()
    return _model, _preprocess


class ImageDataset(Dataset):
    def __init__(self, paths: list[Path], preprocess):
        self.paths, self.preprocess = paths, preprocess

    def __len__(self): return len(self.paths)

    def __getitem__(self, i):
        try:
            return self.preprocess(load_rgb(self.paths[i])), i
        except Exception:
            return torch.zeros(3, 224, 224), -(i + 1)      # negative = failed


@torch.no_grad()
def embed_paths(paths: list[Path], batch_size: int = 64,
                num_workers: int = 4) -> tuple[np.ndarray, list[int]]:
    model, preprocess = get_model()
    loader = DataLoader(ImageDataset(paths, preprocess), batch_size=batch_size,
                        num_workers=num_workers, shuffle=False)

    chunks, failed = [], []
    for batch, idxs in tqdm(loader, desc="embedding"):
        feats = model.encode_image(batch.to(DEVICE))
        feats = feats / feats.norm(dim=-1, keepdim=True)     # L2 normalize
        chunks.append(feats.cpu().numpy().astype(np.float32))
        failed.extend(-i - 1 for i in idxs.tolist() if i < 0)

    return np.concatenate(chunks) if chunks else np.empty((0, EMBED_DIM), np.float32), failed


def load_cache() -> tuple[np.ndarray, list[str], dict]:
    if not VEC_PATH.exists():
        return np.empty((0, EMBED_DIM), np.float32), [], {}
    meta = json.loads(IDS_PATH.read_text())
    if meta.get("backbone") != BACKBONE_ID:
        raise RuntimeError(
            f"Cache was built with {meta.get('backbone')!r} but config says "
            f"{BACKBONE_ID!r}. Vectors from different backbones are not comparable. "
            f"Delete {VEC_PATH} to re-embed.")
    return np.load(VEC_PATH), meta["image_ids"], meta


def save_cache(vectors: np.ndarray, image_ids: list[str]) -> None:
    np.save(VEC_PATH, vectors)
    IDS_PATH.write_text(json.dumps({
        "backbone": BACKBONE_ID, "dim": int(vectors.shape[1]),
        "count": len(image_ids), "image_ids": image_ids,
    }))


def embed_all(batch_size: int = 64, num_workers: int = 4) -> tuple[np.ndarray, list[str]]:
    vectors, known_ids, _ = load_cache()
    known = set(known_ids)

    records = [r for r in read_manifest() if r.ok and r.image_id not in known]
    if not records:
        print(f"nothing new — cache holds {len(known_ids):,} vectors")
        return vectors, known_ids

    print(f"embedding {len(records):,} new images "
          f"({len(known_ids):,} already cached)")

    paths = [IMAGES / r.path for r in records]
    new_vecs, failed = embed_paths(paths, batch_size, num_workers)

    keep = [i for i in range(len(records)) if i not in set(failed)]
    new_vecs = new_vecs[keep]
    new_ids = [records[i].image_id for i in keep]

    vectors = np.concatenate([vectors, new_vecs]) if len(vectors) else new_vecs
    image_ids = known_ids + new_ids
    save_cache(vectors, image_ids)

    if failed:
        print(f"  {len(failed)} images failed and were skipped")
    return vectors, image_ids


def find_duplicates(vectors: np.ndarray, ids: list[str],
                    threshold: float = 0.98, chunk: int = 2048):
    """Near-duplicates by cosine similarity. Chunked to bound memory."""
    out = []
    for start in range(0, len(vectors), chunk):
        block = vectors[start:start + chunk] @ vectors.T      # dot == cosine
        for row, col in zip(*np.where(block > threshold)):
            g = start + int(row)
            if g < int(col):
                out.append((ids[g], ids[int(col)], float(block[row, col])))
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--batch-size", type=int, default=64)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--duplicates", action="store_true")
    args = ap.parse_args()

    vectors, ids = embed_all(args.batch_size, args.workers)

    norms = np.linalg.norm(vectors, axis=1)
    print(f"\nvectors  {vectors.shape}")
    print(f"norms    min={norms.min():.6f} max={norms.max():.6f}")
    print(f"size     {vectors.nbytes / 1e6:.1f} MB")

    assert np.allclose(norms, 1.0, atol=1e-3), "vectors are not normalized"
    assert not np.isnan(vectors).any(), "NaNs present"

    if args.duplicates:
        dupes = find_duplicates(vectors, ids)
        print(f"\nnear-duplicate pairs (>0.98): {len(dupes):,}")
        for a, b, s in dupes[:5]:
            print(f"  {a}  ~  {b}   {s:.4f}")
```

---

## Run it

```bash
uv run python src/embed.py --batch-size 64 --duplicates
```

```
embedding 44,072 new images (0 already cached)
embedding: 100%|██████████████████| 689/689 [31:04<00:00,  2.71s/it]

vectors  (44072, 768)
norms    min=0.999998 max=1.000002
size     135.4 MB

near-duplicate pairs (>0.98): 4,117
  p_2291_front  ~  p_2291_alt1   0.9962
  p_0833_front  ~  p_1204_front  0.9871
```

**~31 minutes on an M4.** Run it once. Every chapter after this loads `embeddings.npy` in
under a second.

Run again immediately:

```
nothing new — cache holds 44,072 vectors
```

That's the incremental path. Customers add products continuously and batch jobs resume after
failure — incremental is the default, not an optimization.

Note `p_0833_front ~ p_1204_front` at 0.9871: **different products, near-identical images.**
That's the same garment listed as two SKUs. It's a leakage risk your product-level split
won't catch ([`course/07`](../course/07-splits.md)), and it's a finding worth showing a
customer.

---

## Verify

The assertions in `__main__` run every time. Beyond those, check that the space is
*semantically* sensible — the thing no assertion can prove:

```python
# src/inspect_neighbors.py
import numpy as np, json, sys
from config import CACHE
from embed import load_cache

vectors, ids, _ = load_cache()
query = sys.argv[1] if len(sys.argv) > 1 else ids[0]
q = vectors[ids.index(query)]

sims = vectors @ q                       # dot == cosine, vectors normalized
top = np.argsort(-sims)[:6]

print(f"nearest to {query}:")
for i in top:
    print(f"  {sims[i]:.4f}  {ids[i]}")
```

```bash
uv run python src/inspect_neighbors.py p_2291_front
```

```
nearest to p_2291_front:
  1.0000  p_2291_front      ← itself
  0.9962  p_2291_alt1
  0.8734  p_0912_front
  0.8701  p_3355_front
```

**Open those images.** If the neighbors of a floral dress are other floral dresses, the
pipeline works. If they're random, something is wrong — almost always preprocessing.

Two minutes of looking here saves days. No assertion substitutes for it.

---

## Why it's fast: batching

```
batch=1   ───────────────────────────────────────►  ~22 img/s
          GPU idle between images, kernel launch overhead dominates

batch=64  ───────────────────────────────────────►  ~90 img/s
          GPU saturated, one kernel launch per 64 images
```

Four-fold on MPS; 10–20× on a real GPU. This is the first thing to fix when embedding is
slow — before renting hardware.

If you're still slow at batch 64, the bottleneck is image **decoding**, not the model. Raise
`--workers`.

---

## What breaks here

**`RuntimeError: Cache was built with ...`** — working as designed. You changed `BACKBONE`
in config. Delete `cache/embeddings.npy` and re-embed.

**MPS out of memory** — halve `--batch-size`. 64 is safe for SigLIP-base on 16GB; 32 if
other things are running.

**GPU underutilized, slow** — raise `--workers` to 6–8. Decoding starves the model.

**`norms min=0.0`** — some vectors are all zeros. Failed images that weren't filtered.
Check the `keep` logic.

**Progress bar stalls near the end** — the last batch is partial and the DataLoader is
shutting down workers. Normal.

---

## Check yourself

1. Compute `cos(a,b)` for `a=[2,0,1]`, `b=[1,1,1]`, then normalize both and verify the dot
   product matches.
2. Why does `load_cache` refuse to load vectors from a different backbone?
3. You find two images at 0.9871 with *different* product ids. What is that, and why does it
   matter for splits?
4. Embedding runs at 22 img/s at batch 64 with GPU at 30%. What's the fix?
5. What check proves the embedding space is semantically correct, and why can't an assertion
   do it?

---

Previous: [03 — Loading and Preparing Images](03-images.md) · Next: [05 — The VLM Labeler](05-labeler.md)
