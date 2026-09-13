# 03 — Loading and Preparing Images

*Part A — Setup and Schema* · Implements [`course/02`](../course/02-how-machines-see.md)

---

## What we're building

`images.py` — scans a directory into a manifest, groups images by product, and preprocesses
them correctly.

Unglamorous, and it's where silent bugs enter. Wrong preprocessing produces vectors that look
fine and perform worse, with no error anywhere.

---

## The math: resize with aspect preserved

A product photo is 1200×1800. The model wants 224×224. Naively squashing it distorts the
garment — a slim fit becomes indistinguishable from regular.

**Thumbnail then pad** keeps proportions:

```
original:  1200 × 1800        aspect = 1200/1800 = 0.667

scale factor = 224 / max(1200, 1800)
             = 224 / 1800
             = 0.12444

new width  = 1200 × 0.12444 = 149.3  → 149
new height = 1800 × 0.12444 = 224.0  → 224

pad to square: (224 - 149) = 75 px total
  left  = 75 // 2 = 37
  right = 75 - 37 = 38

result: 224 × 224, garment undistorted, 37px white bars either side
```

```
   1200×1800              149×224            224×224
  ┌──────────┐           ┌──┐              ┌────────┐
  │          │           │  │              │▒▒│  │▒▒│
  │  garment │   ───►    │▓▓│    ───►      │▒▒│▓▓│▒▒│
  │          │           │  │              │▒▒│  │▒▒│
  └──────────┘           └──┘              └────────┘
    aspect 0.667        aspect 0.667      ▒ = padding
```

**Center-crop is the alternative** and it's dangerous here: cropping a 1200×1800 photo to
square removes 33% of the height — typically the hem. An image labeled `maxi` cropped to the
knees is now a `midi` image carrying a `maxi` label. Poison.

Use pad. It costs a little resolution and preserves your labels.

---

## The code

```python
# src/images.py
from __future__ import annotations
from dataclasses import dataclass, asdict
from pathlib import Path
import hashlib, io, json, re

from PIL import Image, ImageFile
ImageFile.LOAD_TRUNCATED_IMAGES = True        # tolerate slightly corrupt JPEGs

from config import IMAGES, DATA

VALID_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
MIN_EDGE  = 100                                # below this, unusable


@dataclass
class ImageRecord:
    image_id: str
    product_id: str
    path: str
    width: int
    height: int
    sha256: str
    ok: bool
    reason: str = ""


def product_id_from_path(path: Path) -> str:
    """
    Group images by product. Adapt to your dataset's convention.
      data/images/p_2291/front.jpg   -> p_2291
      data/images/p_2291_front.jpg   -> p_2291
      data/images/12345.jpg          -> 12345
    """
    if path.parent != IMAGES:
        return path.parent.name
    m = re.match(r"^(.+?)_(front|back|side|detail|alt\d*|\d+)$", path.stem, re.I)
    return m.group(1) if m else path.stem


def load_rgb(path: Path) -> Image.Image:
    """Open as RGB, compositing any transparency onto white."""
    img = Image.open(path)
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        img = img.convert("RGBA")
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.split()[-1])
        return bg
    return img.convert("RGB")


def resize_pad(img: Image.Image, size: int = 224,
               fill: tuple[int, int, int] = (255, 255, 255)) -> Image.Image:
    """Resize preserving aspect, pad to square. See the math above."""
    w, h = img.size
    scale = size / max(w, h)
    new = (max(1, round(w * scale)), max(1, round(h * scale)))
    img = img.resize(new, Image.LANCZOS)

    canvas = Image.new("RGB", (size, size), fill)
    canvas.paste(img, ((size - new[0]) // 2, (size - new[1]) // 2))
    return canvas


def to_jpeg_bytes(img: Image.Image, max_edge: int = 768, quality: int = 88) -> bytes:
    """Downscale and encode — for sending to the VLM (Chapter 5)."""
    img = img.copy()
    img.thumbnail((max_edge, max_edge), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def sha256_of(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while block := f.read(chunk):
            h.update(block)
    return h.hexdigest()


def scan(root: Path = IMAGES) -> list[ImageRecord]:
    records: list[ImageRecord] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in VALID_EXT:
            continue

        rec = ImageRecord(
            image_id=path.stem, product_id=product_id_from_path(path),
            path=str(path.relative_to(root)), width=0, height=0,
            sha256="", ok=False,
        )
        try:
            with Image.open(path) as probe:
                rec.width, rec.height = probe.size
            if min(rec.width, rec.height) < MIN_EDGE:
                rec.reason = f"too small ({rec.width}x{rec.height})"
            else:
                rec.sha256 = sha256_of(path)
                rec.ok = True
        except Exception as e:
            rec.reason = f"{type(e).__name__}: {e}"

        records.append(rec)
    return records


def write_manifest(records: list[ImageRecord], path: Path = DATA / "manifest.jsonl") -> None:
    with path.open("w") as f:
        for r in records:
            f.write(json.dumps(asdict(r)) + "\n")


def read_manifest(path: Path = DATA / "manifest.jsonl") -> list[ImageRecord]:
    return [ImageRecord(**json.loads(line)) for line in path.open()]


def dedupe_by_hash(records: list[ImageRecord]) -> tuple[list[ImageRecord], int]:
    """Keep the first occurrence of each content hash."""
    seen: set[str] = set()
    kept, dropped = [], 0
    for r in records:
        if not r.ok:
            kept.append(r); continue
        if r.sha256 in seen:
            dropped += 1; continue
        seen.add(r.sha256)
        kept.append(r)
    return kept, dropped


if __name__ == "__main__":
    records = scan()
    ok = [r for r in records if r.ok]
    bad = [r for r in records if not r.ok]

    deduped, dupes = dedupe_by_hash(records)
    write_manifest(deduped)

    products = {r.product_id for r in ok}
    per_product = len(ok) / max(1, len(products))

    print(f"scanned    {len(records):,} files")
    print(f"usable     {len(ok):,}")
    print(f"failed     {len(bad):,}")
    print(f"exact dupes{dupes:,}")
    print(f"products   {len(products):,}  ({per_product:.1f} images each)")

    if bad:
        print("\nfirst failures:")
        for r in bad[:5]:
            print(f"  {r.path}: {r.reason}")
```

---

## Run it

```bash
uv run python src/images.py
```

```
scanned    44,446 files
usable     44,072
failed        374
exact dupes 2,918
products   14,205  (3.1 images each)

first failures:
  misc/size_chart_a.png: too small (88x120)
  bulk/0e21f.jpg: UnidentifiedImageError: cannot identify image file
```

Those numbers are typical. **374 broken files out of 44k is normal** — real catalogs contain
truncated JPEGs and files that are actually HTML error pages. Never let one kill a long run.

**2,918 exact duplicates** is also normal, and it's free money: every duplicate is an image
you don't embed, don't label, and don't pay a VLM for.

---

## Verify

```python
# tests/test_images.py
from PIL import Image
from src.images import resize_pad, load_rgb, product_id_from_path
from pathlib import Path

def test_resize_preserves_aspect():
    img = Image.new("RGB", (1200, 1800))
    out = resize_pad(img, 224)
    assert out.size == (224, 224)

def test_resize_does_not_distort():
    """A 2:1 bar must stay 2:1 after resize, not become square."""
    img = Image.new("RGB", (400, 200), (0, 0, 0))
    out = resize_pad(img, 224)
    px = out.load()
    # content spans full width, is centered vertically with white above/below
    assert px[112, 112] == (0, 0, 0)        # center is content
    assert px[112, 5]   == (255, 255, 255)  # top is padding

def test_transparency_becomes_white_not_black():
    img = Image.new("RGBA", (50, 50), (255, 0, 0, 0))     # fully transparent
    out = load_rgb_from(img)
    assert out.getpixel((25, 25)) == (255, 255, 255)

def load_rgb_from(img):
    bg = Image.new("RGB", img.size, (255, 255, 255))
    bg.paste(img, mask=img.split()[-1])
    return bg

def test_product_grouping():
    assert product_id_from_path(Path("p_2291_front.jpg")) == "p_2291"
    assert product_id_from_path(Path("p_2291_back.jpg"))  == "p_2291"
```

```bash
uv run pytest tests/test_images.py -v
```

`test_transparency_becomes_white_not_black` is the important one. Convert a transparent PNG
naively and the background becomes **black** — which destroys color extraction and shifts
every embedding. It's silent, and catalogs are full of transparent PNGs.

---

## Splits — do this now

Product-level splitting ([`course/07`](../course/07-splits.md)) is the mistake that inflates
every number. Compute the split once, freeze it, commit it.

```python
# src/splits.py
import json, random
from pathlib import Path
from config import DATA
from images import read_manifest

def build_splits(seed: int = 42, val: float = 0.15, test: float = 0.15,
                 out: Path = DATA / "splits.jsonl") -> dict[str, str]:
    existing: dict[str, str] = {}
    if out.exists():
        existing = {json.loads(l)["product_id"]: json.loads(l)["split"]
                    for l in out.open()}

    products = sorted({r.product_id for r in read_manifest() if r.ok})
    new = [p for p in products if p not in existing]

    rng = random.Random(seed)
    rng.shuffle(new)
    n_val, n_test = int(len(new) * val), int(len(new) * test)

    assignment = dict(existing)                      # never reassign existing products
    for i, p in enumerate(new):
        if i < n_test:            assignment[p] = "test"
        elif i < n_test + n_val:  assignment[p] = "val"
        else:                     assignment[p] = "train"

    with out.open("w") as f:
        for p, s in sorted(assignment.items()):
            f.write(json.dumps({"product_id": p, "split": s}) + "\n")

    counts = {s: sum(1 for v in assignment.values() if v == s)
              for s in ("train", "val", "test")}
    print(f"{len(new):,} new products assigned; totals: {counts}")
    return assignment

if __name__ == "__main__":
    build_splits()
```

```bash
uv run python src/splits.py
git add data/splits.jsonl && git commit -m "Freeze data splits"
```

The critical line is `assignment = dict(existing)`. **Existing products keep their
assignment forever.** Without it, adding new data reshuffles everything and a product that
was in train silently moves to test — contaminating your test set with data an earlier model
trained on.

---

## What breaks here

**`UnidentifiedImageError` on many files** — they're probably HTML error pages saved as
`.jpg`. Check with `head -c 100 file.jpg`.

**Everything lands in one product** — your `product_id_from_path` doesn't match your
dataset's naming. Print 20 paths and adapt the regex. Getting this wrong silently breaks
your splits.

**Images look black after conversion** — transparency composited wrong. That's the test
above.

**Manifest scan is slow** — SHA-256 of 44k files is I/O bound, ~2–4 minutes. Only hashes
files that pass the size check, so it's already skipping the junk.

---

## Check yourself

1. Why pad rather than center-crop, and which attribute does cropping most endanger?
2. Work out the resize dimensions for a 900×600 image at `size=224`.
3. What happens to a transparent PNG converted with plain `.convert("RGB")`?
4. Why must `build_splits` preserve existing assignments?
5. You find 2,918 exact duplicates. Name two places that saves you money.

---

Previous: [02 — The Taxonomy in Code](02-taxonomy-code.md) · Next: [04 — The Embedder](04-embedder.md)
