# 11 — The VLM Labeler

*Part IV — Building*

---

This is the first thing you build. It turns images into labels, which unlocks everything
else.

## The core call

The whole idea: generate a JSON schema from your taxonomy, force the model to fill it in.

```python
import anthropic, base64, json

client = anthropic.Anthropic()

def build_schema(taxonomy, category):
    """Generate a JSON schema from taxonomy.yaml for one category."""
    props = {}
    for name, attr in taxonomy["attributes"].items():
        if category not in attr["applies_to"]:
            continue                                    # skip inapplicable
        if attr["cardinality"] == "one":
            props[name] = {"type": "string", "enum": attr["values"]}
        else:
            props[name] = {
                "type": "array",
                "items": {"type": "string", "enum": attr["values"]},
                "maxItems": attr.get("max_values", 3),
            }
    return {"type": "object", "properties": props, "required": list(props)}


def extract(image_bytes, taxonomy, category, media_type="image/jpeg"):
    schema = build_schema(taxonomy, category)
    resp = client.messages.create(
        model="claude-opus-5",
        max_tokens=1024,
        tools=[{
            "name": "record_attributes",
            "description": "Record garment attributes visible in the photo.",
            "input_schema": schema,
        }],
        tool_choice={"type": "tool", "name": "record_attributes"},
        messages=[{
            "role": "user",
            "content": [
                {"type": "image", "source": {
                    "type": "base64",
                    "media_type": media_type,
                    "data": base64.standard_b64encode(image_bytes).decode(),
                }},
                {"type": "text", "text": build_prompt(taxonomy, category)},
            ],
        }],
    )
    return next(b.input for b in resp.content if b.type == "tool_use")
```

Two details carry most of the weight:

**`enum` in the schema.** The model *cannot* return `"medium-ish"`. Only taxonomy values
are representable.

**`tool_choice` forcing the tool.** Without it the model might reply in prose. With it you
get structured output every time — no parsing, no repair logic.

## The prompt

The schema constrains *shape*. The prompt constrains *judgment*. This is where your
taxonomy definitions from Lesson 5 earn their keep.

```python
def build_prompt(taxonomy, category):
    lines = [
        "Extract garment attributes from this product photo.",
        "",
        "Rules:",
        "- Judge only what is VISIBLE. Do not infer from typical styles.",
        "- If an attribute is not clearly visible, return 'unknown'.",
        "- 'unknown' is always acceptable and preferred over a guess.",
        "- If the image is a size chart, packaging, or shows no garment,",
        "  return 'unknown' for every attribute.",
        "",
        "Definitions:",
    ]
    for name, attr in taxonomy["attributes"].items():
        if category not in attr["applies_to"]:
            continue
        lines.append(f"\n{name}:")
        for value, spec in attr.get("definitions", {}).items():
            lines.append(f"  {value}: {spec['definition']}")
            if "boundary" in spec:
                lines.append(f"    boundary: {spec['boundary']}")
        if "notes" in attr:
            lines.append(f"  NOTE: {attr['notes']}")
    return "\n".join(lines)
```

The `unknown` instruction is the most important line in the prompt. Without it, models
guess — and each guess becomes a poisoned training label that teaches your classifier that
"no visible information" maps to some specific value.

## Preprocessing before sending

```python
from PIL import Image
import io, hashlib

def prepare(path, max_edge=768):
    img = Image.open(path)
    if img.mode in ("RGBA", "LA", "P"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        img = img.convert("RGBA")
        bg.paste(img, mask=img.split()[-1])      # composite alpha on white
        img = bg
    else:
        img = img.convert("RGB")

    img.thumbnail((max_edge, max_edge), Image.LANCZOS)   # preserves aspect
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    data = buf.getvalue()
    return data, hashlib.sha256(data).hexdigest()
```

**768px on the long edge.** Larger costs more tokens without improving attribute accuracy.

**Composite alpha onto white.** Catalog PNGs frequently have transparency. Convert naively
and it becomes black — which wrecks color extraction and confuses everything else.

**Hash the processed bytes**, not the file. Two files that process identically shouldn't be
labeled twice.

## Caching

You will re-run the labeler more than you expect — after a prompt tweak, a taxonomy change,
a crash. Never pay twice.

```python
import sqlite3

class Cache:
    def __init__(self, path="labels.db"):
        self.db = sqlite3.connect(path)
        self.db.execute("""CREATE TABLE IF NOT EXISTS labels (
            image_hash TEXT, taxonomy_version TEXT, prompt_hash TEXT,
            result TEXT, ts TEXT,
            PRIMARY KEY (image_hash, taxonomy_version, prompt_hash))""")

    def get(self, ih, tv, ph):
        row = self.db.execute(
            "SELECT result FROM labels WHERE image_hash=? AND taxonomy_version=? AND prompt_hash=?",
            (ih, tv, ph)).fetchone()
        return json.loads(row[0]) if row else None

    def put(self, ih, tv, ph, result):
        self.db.execute("INSERT OR REPLACE INTO labels VALUES (?,?,?,?,datetime('now'))",
                        (ih, tv, ph, json.dumps(result)))
        self.db.commit()
```

The key is **(image, taxonomy version, prompt version)**. Change the prompt or the
taxonomy and you correctly get fresh labels; change nothing and you pay nothing.

## Stratified sampling

Don't label the first 3,000 files. Sample deliberately.

```python
from collections import defaultdict
import random

def stratified_sample(df, n, strata_col="category", seed=42):
    random.seed(seed)
    groups = defaultdict(list)
    for row in df.itertuples():
        groups[getattr(row, strata_col)].append(row.image_id)

    per = n // len(groups)
    out = []
    for cat, ids in groups.items():
        random.shuffle(ids)
        out.extend(ids[:per])
    # redistribute the shortfall from small strata
    short = n - len(out)
    if short > 0:
        rest = [i for ids in groups.values() for i in ids if i not in set(out)]
        random.shuffle(rest)
        out.extend(rest[:short])
    return out
```

Equal counts per category, not proportional. Your catalog may be 60% tops, but the model
needs to learn dresses too — and rare categories are exactly where proportional sampling
starves you.

## Use the Batch API

For 3,000 images, the batch endpoint is ~50% cheaper and you don't manage concurrency.

```python
requests = [
    {"custom_id": image_id,
     "params": {"model": "claude-opus-5", "max_tokens": 1024,
                "tools": [...], "tool_choice": {...}, "messages": [...]}}
    for image_id in sampled_ids
]

batch = client.messages.batches.create(requests=requests)
# poll batch.processing_status until "ended", then stream results
```

Labeling is not latency-sensitive. There's no reason to pay double for speed you don't need.

## Cost control

```python
MAX_SPEND = 50.00
COST_PER_IMAGE = 0.005      # measure yours, don't assume

spent = 0.0
for image_id in sampled_ids:
    if spent + COST_PER_IMAGE > MAX_SPEND:
        print(f"Spend ceiling reached at {n} images.")
        break
    ...
    spent += COST_PER_IMAGE
```

Put a hard ceiling in from the first run. A bug in a loop is a cheap lesson at $50 and an
expensive one at $2,000.

## Validate what comes back

Even with an enum schema, validate. Defensive checks cost nothing and catch real problems:

```python
def validate(result, taxonomy, category):
    errors = []
    for name, attr in taxonomy["attributes"].items():
        if category not in attr["applies_to"]:
            if name in result:
                errors.append(f"{name} returned for inapplicable category {category}")
            continue
        if name not in result:
            errors.append(f"missing {name}")
            continue
        vals = result[name] if isinstance(result[name], list) else [result[name]]
        for v in vals:
            if v not in attr["values"]:
                errors.append(f"{name}: illegal value {v!r}")
        if attr["cardinality"] == "many" and len(vals) > attr.get("max_values", 3):
            errors.append(f"{name}: too many values ({len(vals)})")
    return errors
```

Log failures with the image id. A pattern in the failures usually means a taxonomy bug, not
a model bug.

## Monitor the unknown rate

Track, per attribute, what fraction comes back `unknown`. It's a free diagnostic:

- **Very low (<2%)** — the model is probably guessing. Strengthen the prompt instruction.
- **Very high (>40%)** — either your imagery genuinely doesn't show it, or your definitions
  are too strict, or the attribute isn't viable for your image mix.
- **Concentrated in one category** — that category's imagery is different. Flat lays, say.
  Worth knowing before a customer tells you.

## Spot-check before you trust it

Before training on 3,000 VLM labels, **hand-check 50 of them.** Per attribute, note the
agreement rate.

This takes twenty minutes and tells you the ceiling for anything you train on this data. If
the VLM is 72% on `fit`, heads trained on it will be worse than 72%, and you now know that
before spending a week wondering why.

Write those numbers down. They're your reference point when a head underperforms — you'll
immediately know whether it's the head or the labels.

---

## Check yourself

1. What two mechanisms make it impossible for the labeler to return a value outside your
   taxonomy?
2. Why is the cache keyed on prompt and taxonomy version as well as image hash?
3. Why sample equally per category rather than proportionally?
4. The `unknown` rate for `neckline` is 1%. Is that good news? Why or why not?
5. Why hand-check 50 VLM labels before training on 3,000 of them?

---

Previous: [10 — Calibration](10-calibration.md) · Next: [12 — The Embedding Pipeline](12-embedding-pipeline.md)
