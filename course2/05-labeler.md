# 05 — The VLM Labeler

*Part B — The Core Pipeline* · Implements [`course/11`](../course/11-vlm-labeler.md)

---

## What we're building

`labeler.py` — sends images to Claude with a taxonomy-generated schema, caches results, and
respects a spend ceiling.

This is the bootstrap. It produces the labels that train everything else.

```
taxonomy.yaml ──► json_schema() ──► tool definition
                                          │
image ──► resize 768px ──► base64 ──────► Claude ──► structured JSON
                                                          │
                                                    validate + cache
                                                          │
                                                    labels.jsonl
```

---

## The math: what stratified sampling costs

You have 44k images across 5 categories, wildly uneven. You can afford 3,000 labels.

**Proportional sampling** mirrors the catalog:

```
category    catalog    proportional    equal
tops         22,000        1,500         600
dresses       9,000          614         600
knitwear      7,500          511         600
bottoms       4,500          307         600
outerwear     1,072           73         600
                            ─────       ─────
                            3,005       3,000
```

Outerwear gets **73 labels across 5 attributes with ~5 values each**. That's under 3 examples
per value. The heads learn nothing about outerwear.

Equal sampling gives it 600 — about 24 per value. Thin, but learnable.

The tradeoff: equal sampling over-represents rare categories relative to production traffic,
which biases the model slightly. That's the right trade, because **a model that fails
entirely on a category is worse than one slightly miscalibrated across categories.**

Use equal, with a floor so tiny categories don't get starved by the division.

---

## The code

```python
# src/labeler.py
from __future__ import annotations
from pathlib import Path
import argparse, base64, json, random, sqlite3, hashlib, time
from collections import defaultdict

import anthropic
from tqdm import tqdm

from config import CACHE, DATA, IMAGES, ANTHROPIC_API_KEY, VLM_MODEL
from taxonomy import Taxonomy, Attribute
from images import read_manifest, load_rgb, to_jpeg_bytes

DB_PATH     = CACHE / "vlm_cache.db"
LABELS_PATH = DATA / "labels.jsonl"
COST_PER_IMAGE = 0.005              # measure yours; this is a placeholder


# ---------------------------------------------------------------- cache

class Cache:
    def __init__(self, path: Path = DB_PATH):
        self.db = sqlite3.connect(path)
        self.db.execute("""CREATE TABLE IF NOT EXISTS vlm (
            image_hash TEXT, taxonomy_version TEXT, prompt_hash TEXT,
            result TEXT, ts TEXT,
            PRIMARY KEY (image_hash, taxonomy_version, prompt_hash))""")
        self.db.commit()

    def get(self, ih, tv, ph):
        row = self.db.execute(
            "SELECT result FROM vlm WHERE image_hash=? AND taxonomy_version=? "
            "AND prompt_hash=?", (ih, tv, ph)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, ih, tv, ph, result):
        self.db.execute(
            "INSERT OR REPLACE INTO vlm VALUES (?,?,?,?,datetime('now'))",
            (ih, tv, ph, json.dumps(result)))
        self.db.commit()


# ---------------------------------------------------------------- prompt

def build_prompt(tax: Taxonomy, category: str) -> str:
    lines = [
        f"Extract garment attributes from this product photo. Category: {category}.",
        "",
        "Rules:",
        "- Judge ONLY what is visible. Do not infer from typical styles.",
        "- If an attribute is not clearly visible, return 'unknown'.",
        "- 'unknown' is always acceptable and strongly preferred over a guess.",
        "- If the image is a size chart, packaging, swatch, or shows no garment,",
        "  return 'unknown' for every attribute.",
        "",
        "Definitions:",
    ]
    for name, attr in tax.attributes_for(category).items():
        lines.append(f"\n{name} ({'choose one' if attr.cardinality == 'one' else f'choose up to {attr.max_values}'}):")
        for value, spec in attr.values.items():
            line = f"  - {value}: {spec['definition']}"
            if "boundary" in spec:
                line += f"  [{spec['boundary']}]"
            lines.append(line)
    return "\n".join(lines)


def prompt_hash(prompt: str) -> str:
    return hashlib.sha256(prompt.encode()).hexdigest()[:16]


# ---------------------------------------------------------------- extract

def extract(client, image_bytes: bytes, tax: Taxonomy, category: str) -> dict:
    prompt = build_prompt(tax, category)
    resp = client.messages.create(
        model=VLM_MODEL,
        max_tokens=1024,
        tools=[{
            "name": "record_attributes",
            "description": "Record the garment attributes visible in the photo.",
            "input_schema": tax.json_schema(category),
        }],
        tool_choice={"type": "tool", "name": "record_attributes"},
        messages=[{"role": "user", "content": [
            {"type": "image", "source": {
                "type": "base64", "media_type": "image/jpeg",
                "data": base64.standard_b64encode(image_bytes).decode()}},
            {"type": "text", "text": prompt},
        ]}],
    )
    for block in resp.content:
        if block.type == "tool_use":
            return block.input
    raise RuntimeError("model did not call the tool")


def validate(result: dict, tax: Taxonomy, category: str) -> list[str]:
    errors = []
    expected = tax.attributes_for(category)

    for name in result:
        if name not in expected:
            errors.append(f"unexpected attribute {name!r} for category {category}")

    for name, attr in expected.items():
        if name not in result:
            errors.append(f"missing {name}")
            continue
        raw = result[name]
        values = raw if isinstance(raw, list) else [raw]
        if attr.cardinality == "one" and isinstance(raw, list):
            errors.append(f"{name}: expected a single value, got a list")
        if attr.cardinality == "many" and len(values) > attr.max_values:
            errors.append(f"{name}: {len(values)} values exceeds max {attr.max_values}")
        for v in values:
            if v not in attr.values:
                errors.append(f"{name}: illegal value {v!r}")
    return errors


# ---------------------------------------------------------------- sampling

def stratified_sample(records, n: int, category_of, seed: int = 42,
                      floor: int = 50) -> list:
    groups = defaultdict(list)
    for r in records:
        groups[category_of(r)].append(r)

    rng = random.Random(seed)
    per = max(floor, n // max(1, len(groups)))

    chosen, leftover = [], []
    for cat, items in groups.items():
        rng.shuffle(items)
        chosen.extend(items[:per])
        leftover.extend(items[per:])

    rng.shuffle(leftover)
    chosen.extend(leftover[:max(0, n - len(chosen))])
    return chosen[:n]


# ---------------------------------------------------------------- driver

def label_images(image_ids: list[str], category_of, tax: Taxonomy,
                 max_spend: float = 50.0) -> int:
    client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)
    cache  = Cache()
    by_id  = {r.image_id: r for r in read_manifest()}

    written, spent, from_cache, failures = 0, 0.0, 0, 0

    with LABELS_PATH.open("a") as out:
        for image_id in tqdm(image_ids, desc="labeling"):
            rec = by_id.get(image_id)
            if rec is None or not rec.ok:
                continue

            category = category_of(rec)
            ph = prompt_hash(build_prompt(tax, category))

            result = cache.get(rec.sha256, tax.version, ph)
            if result is None:
                if spent + COST_PER_IMAGE > max_spend:
                    print(f"\nspend ceiling ${max_spend:.2f} reached")
                    break
                try:
                    img_bytes = to_jpeg_bytes(load_rgb(IMAGES / rec.path))
                    result = extract(client, img_bytes, tax, category)
                    spent += COST_PER_IMAGE
                except Exception as e:
                    failures += 1
                    tqdm.write(f"  {image_id}: {type(e).__name__}: {e}")
                    time.sleep(1)
                    continue

                errs = validate(result, tax, category)
                if errs:
                    failures += 1
                    tqdm.write(f"  {image_id}: invalid -> {errs}")
                    continue
                cache.put(rec.sha256, tax.version, ph, result)
            else:
                from_cache += 1

            for attr_name, value in result.items():
                values = value if isinstance(value, list) else [value]
                for v in values:
                    out.write(json.dumps({
                        "image_id": rec.image_id, "product_id": rec.product_id,
                        "attribute": attr_name, "value": v,
                        "source": "vlm", "taxonomy_version": tax.version,
                        "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    }) + "\n")
                    written += 1

    print(f"\nlabels written {written:,}")
    print(f"from cache     {from_cache:,}")
    print(f"failures       {failures:,}")
    print(f"spent          ${spent:.2f}")
    return written


def unknown_rates(path: Path = LABELS_PATH) -> dict[str, float]:
    total, unknown = defaultdict(int), defaultdict(int)
    for line in path.open():
        row = json.loads(line)
        total[row["attribute"]] += 1
        if row["value"] == "unknown":
            unknown[row["attribute"]] += 1
    return {a: unknown[a] / total[a] for a in total}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("-n", type=int, default=3000)
    ap.add_argument("--max-spend", type=float, default=50.0)
    ap.add_argument("--category", default="tops",
                    help="fixed category, until a classifier exists (Ch 10)")
    args = ap.parse_args()

    tax = Taxonomy.load()
    records = [r for r in read_manifest() if r.ok]
    sample = stratified_sample(records, args.n, lambda r: args.category)

    label_images([r.image_id for r in sample], lambda r: args.category,
                 tax, args.max_spend)

    print("\nunknown rate by attribute:")
    for attr, rate in sorted(unknown_rates().items()):
        flag = "  <- suspicious" if rate < 0.02 else ("  <- high" if rate > 0.40 else "")
        print(f"  {attr:16s} {rate:6.1%}{flag}")
```

---

## Run it

Start small. Always.

```bash
uv run python src/labeler.py -n 20 --max-spend 1.00
```

```
labeling: 100%|████████████████| 20/20 [00:41<00:00,  2.05s/it]

labels written 100
from cache     0
failures       0
spent          $0.10

unknown rate by attribute:
  detailing          18.0%
  fit                24.0%
  neckline            8.0%
  pattern             4.0%
  sleeve_length      12.0%
```

Check the output, then scale:

```bash
uv run python src/labeler.py -n 3000 --max-spend 50.00
```

Re-run the same command and every image comes from cache — **$0.00**. That's the cache
keyed on `(image hash, taxonomy version, prompt hash)`.

---

## Reading the unknown rate

This is a free diagnostic, and it's the first thing to check.

| Rate | Meaning | Action |
|---|---|---|
| **< 2%** | Model is guessing, not abstaining | Strengthen the prompt rule |
| 5–25% | Healthy | None |
| **> 40%** | Imagery doesn't show it, or definitions too strict | Investigate before training |

A `pattern` rate of 4% is plausible — pattern is almost always visible. A `neckline` rate of
**1%** would be suspicious: plenty of catalog images are folded flat lays where the neckline
genuinely isn't visible. A model never saying `unknown` is producing poisoned labels.

`fit` at 24% is expected and correct — fit is genuinely hard to judge from many photos.

---

## Verify: hand-check 50

**Do not skip this.** It takes twenty minutes and it bounds everything downstream.

```python
# src/spotcheck.py
import json, random, sys
from collections import defaultdict
from config import DATA, IMAGES
from images import read_manifest

def sample_for_review(n=50, seed=7):
    rows = defaultdict(dict)
    for line in (DATA / "labels.jsonl").open():
        r = json.loads(line)
        if r["source"] == "vlm":
            rows[r["image_id"]][r["attribute"]] = r["value"]

    ids = sorted(rows)
    random.Random(seed).shuffle(ids)
    by_path = {r.image_id: r.path for r in read_manifest()}

    for image_id in ids[:n]:
        print(f"\n{IMAGES / by_path[image_id]}")
        for attr, value in sorted(rows[image_id].items()):
            print(f"  {attr:16s} {value}")

if __name__ == "__main__":
    sample_for_review(int(sys.argv[1]) if len(sys.argv) > 1 else 50)
```

```bash
uv run python src/spotcheck.py 50 > reports/spotcheck.txt
```

Open each image, compare, and tally agreement per attribute:

```
neckline        44/50   88%
sleeve_length   41/50   82%
pattern         47/50   94%
fit             34/50   68%      ← ceiling for anything trained on this
detailing       38/50   76%
```

**Write these numbers down.** When a head scores 0.61 on `fit` in Chapter 7, this table tells
you immediately that it's a label ceiling, not a model failure
([`course/14`](../course/14-diagnosis.md)).

---

## What breaks here

**`model did not call the tool`** — `tool_choice` wasn't set, or the image failed to decode.
Check the base64 encoding.

**`invalid -> ["neckline: illegal value 'V-Neck'"]`** — the model returned a display name.
The enum should prevent this; if it happens, the schema wasn't generated from the taxonomy.

**Rate limit errors** — add exponential backoff, or use the Batch API for large runs (~50%
cheaper and no concurrency management).

**Every image costs money on re-run** — the cache key changed. You edited the prompt or
bumped the taxonomy version. That's correct behavior, just be aware of it.

**High failure count on one category** — those images may be a different kind of content
entirely. Look at ten of them.

---

## Check yourself

1. Why sample equally per category rather than proportionally, and what does it cost you?
2. The `neckline` unknown rate is 1.2%. Is that good? What would you do?
3. What are the three components of the cache key, and why each?
4. Your spot-check shows 68% on `fit`. What does that bound, and what does it *not* mean?
5. Why does `validate()` check for *unexpected* attributes, not just missing ones?

---

Previous: [04 — The Embedder](04-embedder.md) · Next: [06 — Training Heads](06-heads.md)
