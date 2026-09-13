# 01 — Project Setup

*Part A — Setup and Schema* · Implements [`course/B-setup.md`](../course/B-setup.md)

---

## What we're building

A verified environment. By the end you'll have run a real embedding and confirmed the number
that comes out is correct.

This chapter is short but do not skip the verification — a misconfigured environment produces
plausible-looking wrong numbers for weeks.

---

## Install

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
exec $SHELL

cd ~/Desktop/Personal/imagetagging
uv init --python 3.12
uv add torch torchvision open_clip_torch pillow numpy pandas scikit-learn
uv add anthropic pyyaml tqdm python-dotenv
uv add --dev matplotlib seaborn pytest
```

## Layout

```bash
mkdir -p src taxonomy data/images cache models reports tests
```

```
imagetagging/
├── taxonomy/taxonomy.yaml      Ch 2   in git
├── src/
│   ├── taxonomy.py             Ch 2
│   ├── images.py               Ch 3
│   ├── embed.py                Ch 4
│   ├── labeler.py              Ch 5
│   ├── train.py                Ch 6
│   ├── evaluate.py             Ch 7
│   ├── calibrate.py            Ch 8
│   ├── search.py               Ch 9
│   ├── cascade.py              Ch 10
│   ├── api.py                  Ch 11
│   └── batch.py                Ch 12
├── data/
│   ├── images/                        gitignored
│   ├── labels.jsonl                   in git — append only
│   ├── eval_set.jsonl                 in git — precious
│   └── splits.jsonl                   in git — frozen
├── cache/                             gitignored
├── models/                            gitignored
└── reports/                           gitignored
```

```bash
cat > .gitignore <<'EOF'
.env
.venv/
__pycache__/
data/images/
cache/
models/
reports/
EOF
```

The split matters: **taxonomy, labels, splits, eval set, and code go in git** — they define
your experiments and you need last month's numbers to still mean something. Images,
embeddings, and weights don't — they're large and regenerable.

## Config

```bash
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env
```

```python
# src/config.py
from pathlib import Path
import os, torch
from dotenv import load_dotenv

load_dotenv()

ROOT     = Path(__file__).resolve().parent.parent
DATA     = ROOT / "data"
IMAGES   = DATA / "images"
CACHE    = ROOT / "cache"
MODELS   = ROOT / "models"
REPORTS  = ROOT / "reports"
TAXONOMY = ROOT / "taxonomy" / "taxonomy.yaml"

for d in (DATA, IMAGES, CACHE, MODELS, REPORTS):
    d.mkdir(parents=True, exist_ok=True)

BACKBONE     = "ViT-B-16-SigLIP"
PRETRAINED   = "webli"
BACKBONE_ID  = f"{BACKBONE}/{PRETRAINED}"     # stored with every vector
EMBED_DIM    = 768

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")
VLM_MODEL         = "claude-opus-5"

def get_device() -> str:
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"

DEVICE = get_device()
```

`BACKBONE_ID` is stored alongside every vector you write. Mixing vectors from different
backbones produces plausible garbage with no error — see
[`course/12`](../course/12-embedding-pipeline.md).

---

## The math: what "normalized" means

Before verifying, know what you're checking.

L2 normalization divides a vector by its own length, giving a vector of length exactly 1:

```
            v
  v̂  =  ───────         where  ‖v‖ = √(v₁² + v₂² + ... + vₙ²)
          ‖v‖
```

Worked on a 3-dim example:

```
v      = [3, 4, 12]

‖v‖    = √(3² + 4² + 12²)
       = √(9 + 16 + 144)
       = √169
       = 13

v̂      = [3/13, 4/13, 12/13]
       = [0.2308, 0.3077, 0.9231]

check: √(0.2308² + 0.3077² + 0.9231²)
     = √(0.0533 + 0.0947 + 0.8521)
     = √1.0001
     = 1.0  ✓
```

Every vector in this system has length 1. That's what makes cosine similarity a plain dot
product ([Chapter 9](09-search.md)), and it's the first thing to check when something is
wrong.

---

## Verify

```python
# src/verify_setup.py
import torch, open_clip, numpy as np
from PIL import Image
from config import DEVICE, BACKBONE, PRETRAINED, EMBED_DIM

def main():
    print(f"torch  {torch.__version__}")
    print(f"device {DEVICE}")

    model, _, preprocess = open_clip.create_model_and_transforms(
        BACKBONE, pretrained=PRETRAINED)
    model = model.to(DEVICE).eval()
    print(f"loaded {BACKBONE}/{PRETRAINED}")

    # a synthetic image works — we're testing plumbing, not quality
    img = Image.new("RGB", (400, 600), (120, 80, 160))
    tensor = preprocess(img).unsqueeze(0).to(DEVICE)

    with torch.no_grad():
        v = model.encode_image(tensor)
        v = v / v.norm(dim=-1, keepdim=True)

    vec = v.cpu().numpy()[0]
    norm = float(np.linalg.norm(vec))

    print(f"shape  {vec.shape}")
    print(f"norm   {norm:.6f}")

    assert vec.shape == (EMBED_DIM,), f"expected {EMBED_DIM} dims, got {vec.shape}"
    assert abs(norm - 1.0) < 1e-4,    f"norm should be 1.0, got {norm}"
    assert not np.isnan(vec).any(),   "NaNs in embedding"

    print("\nOK — environment verified.")

if __name__ == "__main__":
    main()
```

```bash
uv run python src/verify_setup.py
```

Expected:

```
torch  2.6.0
device mps
loaded ViT-B-16-SigLIP/webli
shape  (768,)
norm   1.000000

OK — environment verified.
```

First run downloads ~400MB of weights.

**All three assertions must pass.** Shape confirms the right model; norm confirms
normalization; the NaN check confirms no numerical problem. If any fails, stop here —
[T — Troubleshooting](T-troubleshooting.md) has the fixes.

---

## What breaks here

**`device mps` prints `cpu`** — macOS below 12.3, or an old torch. `uv sync --upgrade`.

**`norm 0.000000`** — you forgot `.eval()`, or the model didn't load. Check for a download
error above.

**`RuntimeError: MPS backend out of memory`** on one image — something else is holding
memory. Restart the process.

**Downloads hang** — HuggingFace rate limiting. Retry, or set `HF_ENDPOINT` to a mirror.

**`ModuleNotFoundError: config`** — run from the project root, not `src/`. Or add
`# src/__init__.py` and use `python -m src.verify_setup`.

---

## Check yourself

1. Why is `BACKBONE_ID` stored with every vector rather than assumed?
2. Compute the L2 norm of `[1, 2, 2]` by hand, then normalize it.
3. Why are `data/splits.jsonl` and `data/labels.jsonl` in git when `cache/` isn't?
4. What would a norm of 2.4 tell you?

---

Next: [02 — The Taxonomy in Code](02-taxonomy-code.md)
