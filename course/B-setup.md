# B — Environment Setup

*Appendix*

Written for macOS on Apple Silicon. Verified against an M4 with 16GB.

---

## What you need for Part IV

Four things. Everything else is deferrable.

| What | Why |
|---|---|
| Python 3.12 via `uv` | macOS ships 3.9, which is too old |
| An Anthropic API key | The VLM labeler |
| ~2,000 product images | Development data |
| A day for hand-labeling 200 | The eval set. The real blocker |

Docker covers Postgres and Redis when you need them — no local installs.

## Install uv

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
exec $SHELL
uv --version
```

`uv` manages both packages and Python versions, and is roughly 10–100× faster than pip.

## Project

```bash
cd ~/Desktop/Personal/imagetagging
uv init --python 3.12
uv add torch torchvision open_clip_torch pillow numpy pandas scikit-learn
uv add anthropic pyyaml tqdm
uv add --dev jupyter matplotlib seaborn ipykernel
```

Verify PyTorch sees the GPU:

```bash
uv run python -c "import torch; print(torch.__version__, torch.backends.mps.is_available())"
# 2.x.x True
```

`True` means Metal acceleration is working.

## API key

```bash
echo 'ANTHROPIC_API_KEY=sk-ant-...' >> .env
echo '.env' >> .gitignore
```

```bash
uv add python-dotenv
```

```python
from dotenv import load_dotenv
load_dotenv()
```

Never commit the key. The `.gitignore` line matters.

## Suggested layout

```
imagetagging/
├── FEATURES.md
├── course/
├── taxonomy/
│   └── taxonomy.yaml              # versioned, in git
├── data/
│   ├── images/                    # gitignored
│   ├── labels.jsonl               # append-only
│   ├── eval_set.jsonl             # hand-labeled, precious
│   └── splits.jsonl               # frozen, in git
├── models/
│   └── heads_v1.pt                # gitignored
├── cache/
│   ├── embeddings.npy             # gitignored
│   └── labels.db                  # VLM cache, gitignored
└── src/
    ├── taxonomy.py
    ├── labeler.py                 # Lesson 11
    ├── embed.py                   # Lesson 12
    ├── train.py                   # Lesson 13
    └── evaluate.py                # write this FIRST
```

```gitignore
.env
data/images/
cache/
models/
__pycache__/
.venv/
```

**In git:** taxonomy, splits, labels, eval set, code. These define your experiments.
**Not in git:** images, embeddings, model weights. Regenerable or large.

`data/eval_set.jsonl` is the most valuable file in the project. Back it up somewhere that
isn't your laptop.

## Getting images

**Kaggle Fashion Product Images** — 44k images with category metadata. Best starting point.

```bash
uv add kaggle
# place kaggle.json in ~/.kaggle/, then:
kaggle datasets download -d paramaggarwal/fashion-product-images-dataset
unzip fashion-product-images-dataset.zip -d data/
```

**DeepFashion** — richer attribute annotations, requires a request form. Worth it later.

**A real catalog export** — the best option if you have any prospective customer. Real
catalogs contain the messy cases clean academic datasets filtered out, and a request for 500
sample SKUs is a low-commitment ask that also qualifies the lead.

## Postgres and Redis (Part VI)

```yaml
# docker-compose.yml
services:
  db:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_PASSWORD: local
      POSTGRES_DB: catalog
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]
  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
volumes:
  pgdata:
```

```bash
docker compose up -d
```

Not needed until Lesson 18. Development runs fine on `.npy` files and SQLite.

## First-run sanity check

Before writing any pipeline code, confirm the pieces work:

```python
import torch, open_clip
from PIL import Image

device = "mps" if torch.backends.mps.is_available() else "cpu"
model, _, preprocess = open_clip.create_model_and_transforms(
    "ViT-B-16-SigLIP", pretrained="webli")
model = model.to(device).eval()

img = preprocess(Image.open("data/images/sample.jpg").convert("RGB"))
with torch.no_grad():
    v = model.encode_image(img.unsqueeze(0).to(device))
    v = v / v.norm(dim=-1, keepdim=True)

print(v.shape, float(v.norm()))       # torch.Size([1, 768]) 1.0
```

First run downloads ~400MB of weights. Shape `[1, 768]` and norm `1.0` means you're working.

## Cost expectations

| Item | Cost |
|---|---|
| VLM labeling, ~3,000 images | $15–40 |
| Development iteration | $5–20 |
| Everything else through Part V | $0 |

Set a spending limit in the Anthropic console on day one. A loop bug is a cheap lesson at
$50.

## Common problems

**`mps` not available** — needs macOS 12.3+ and a recent PyTorch. Reinstall torch via `uv`.

**Out of memory on MPS** — halve the batch size. 64 is safe for SigLIP-base on 16GB.

**Slow embedding** — usually image decoding, not the model. Raise `num_workers` in the
DataLoader, or pre-resize images to 512px on disk.

**`PIL.UnidentifiedImageError`** — corrupt files. Real catalogs are full of them. Catch and
skip; never let one file kill a 44k run.

**Norm isn't 1.0** — you forgot to normalize, or you're using the wrong preprocess function.

---

Previous: [A — Glossary](A-glossary.md) · Next: [C — Further Reading](C-reading.md)
