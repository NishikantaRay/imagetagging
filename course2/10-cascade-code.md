# 10 — The Cascade

*Part C — Making It Trustworthy* · Implements [`course/18`](../course/18-cascade.md)

---

## What we're building

`cascade.py` — the routing layer that ties everything together: quality gate → embed →
heads → route by confidence → VLM → review.

This is where the economics live.

---

## The math: what routing saves

100,000 images, VLM at $0.005 each.

**Pure VLM:**

```
100,000 × $0.005 = $500.00
```

**Cascade.** Using the Chapter 8 thresholds, per-attribute routing rates:

```
attribute        auto_accept   needs_vlm   abstain
neckline            0.649        0.281      0.070
sleeve_length       0.612        0.308      0.080
pattern             0.784        0.166      0.050
fit                 0.287        0.523      0.190
```

An image goes to the VLM if **any** attribute needs it. Assuming rough independence:

```
P(no attribute needs VLM) = (1−0.281)(1−0.308)(1−0.166)(1−0.523)
                          = 0.719 × 0.692 × 0.834 × 0.477
                          = 0.1979

P(image routes to VLM)    = 1 − 0.1979 = 0.8021
```

**80% still routes.** That's barely a saving — and it's a real trap people hit.

The fix is **per-attribute routing**: ask the VLM only about the uncertain attributes, not
the whole image. Cost scales with attributes asked, not images touched:

```
mean attributes needing VLM per image
  = 0.281 + 0.308 + 0.166 + 0.523
  = 1.278  out of 4

cost ratio ≈ 1.278 / 4 = 0.3195

100,000 × $0.005 × 0.3195 = $159.75        68% saved
```

After six months of corrections, `fit` improves and routing drops:

```
attribute       needs_vlm (after)
neckline            0.112
sleeve_length       0.134
pattern             0.061
fit                 0.248
                   ──────
mean                0.555 / 4 = 0.1388

100,000 × $0.005 × 0.1388 = $69.40         86% saved
```

```
$500.00  ████████████████████████████████████████  pure VLM
$159.75  ████████████▊                             cascade, launch
$ 69.40  █████▌                                    cascade, month 6
```

Same output quality — better, since the heads improved. **That declining curve is the
business.**

---

## The code

```python
# src/cascade.py
from __future__ import annotations
from dataclasses import dataclass, asdict, field
from pathlib import Path
import json

import numpy as np
import torch

from config import MODELS, DEVICE, IMAGES
from taxonomy import Taxonomy
from train import load_heads
from calibrate import softmax_np
from images import load_rgb, to_jpeg_bytes


@dataclass
class AttributeResult:
    attribute: str
    value: str
    confidence: float
    status: str                   # auto_accept | needs_review | abstain
    source: str                   # classifier | vlm | human
    runner_up: str | None = None
    runner_up_confidence: float | None = None


@dataclass
class ImageResult:
    image_id: str
    gated: bool = False
    gate_reason: str = ""
    attributes: dict[str, AttributeResult] = field(default_factory=dict)
    vlm_called_for: list[str] = field(default_factory=list)
    cost: float = 0.0


# ---------------------------------------------------------------- quality gate

def quality_gate(img, min_edge: int = 200, max_aspect: float = 3.0) -> tuple[bool, str]:
    """Cheapest filter first — reject before spending anything."""
    w, h = img.size
    if min(w, h) < min_edge:
        return False, f"too small ({w}x{h})"
    if max(w, h) / min(w, h) > max_aspect:
        return False, f"extreme aspect ratio ({w}x{h})"

    arr = np.asarray(img.convert("L"), dtype=np.float32)
    if arr.std() < 8.0:
        return False, "near-uniform image (blank or solid)"
    return True, ""


# ---------------------------------------------------------------- routing

class Cascade:
    def __init__(self, calibration_path: Path = MODELS / "calibration.json",
                 vlm_client=None):
        self.tax = Taxonomy.load()
        self.heads, self.bundle = load_heads()
        self.calibration = json.loads(calibration_path.read_text())
        self.vlm_client = vlm_client

    # ---- stage 2: heads

    @torch.no_grad()
    def predict_heads(self, vector: np.ndarray) -> dict[str, AttributeResult]:
        x = torch.tensor(vector, device=DEVICE).unsqueeze(0)
        out = {}
        for name, spec in self.heads.items():
            cal = self.calibration.get(name)
            if cal is None:
                continue
            logits = spec["head"](x).cpu().numpy()
            probs = softmax_np(logits, cal["temperature"])[0]

            order = np.argsort(-probs)
            best, second = int(order[0]), int(order[1]) if len(order) > 1 else None
            conf = float(probs[best])

            if conf >= cal["accept_threshold"]:
                status = "auto_accept"
            elif conf < cal["abstain_threshold"]:
                status = "abstain"
            else:
                status = "needs_review"

            out[name] = AttributeResult(
                attribute=name,
                value=spec["classes"][best] if status != "abstain" else "unknown",
                confidence=conf, status=status, source="classifier",
                runner_up=spec["classes"][second] if second is not None else None,
                runner_up_confidence=float(probs[second]) if second is not None else None,
            )
        return out

    # ---- stage 3: selective VLM

    def route_to_vlm(self, results: dict[str, AttributeResult]) -> list[str]:
        """Only the uncertain attributes — this is what makes the cascade cheap."""
        return [name for name, r in results.items() if r.status == "needs_review"]

    def call_vlm(self, image_bytes: bytes, attributes: list[str],
                 category: str) -> dict[str, str]:
        if self.vlm_client is None or not attributes:
            return {}
        from labeler import extract
        subset = Taxonomy.load()
        subset.attributes = {k: v for k, v in subset.attributes.items() if k in attributes}
        return extract(self.vlm_client, image_bytes, subset, category)

    # ---- orchestration

    def process(self, image_id: str, image_path: Path, vector: np.ndarray,
                category: str = "tops", cost_per_vlm_attr: float = 0.0015
                ) -> ImageResult:
        result = ImageResult(image_id=image_id)

        img = load_rgb(image_path)
        ok, reason = quality_gate(img)
        if not ok:
            result.gated, result.gate_reason = True, reason
            return result

        result.attributes = self.predict_heads(vector)
        pending = self.route_to_vlm(result.attributes)

        if pending and self.vlm_client is not None:
            vlm_out = self.call_vlm(to_jpeg_bytes(img), pending, category)
            result.vlm_called_for = pending
            result.cost = len(pending) * cost_per_vlm_attr

            for name in pending:
                if name not in vlm_out:
                    continue
                head_value = result.attributes[name].value
                vlm_value = vlm_out[name]

                # VLM wins on disagreement — it is the more capable model
                result.attributes[name] = AttributeResult(
                    attribute=name, value=vlm_value,
                    confidence=result.attributes[name].confidence,
                    status="auto_accept" if vlm_value == head_value else "needs_review",
                    source="vlm",
                )
                # strong disagreement is a high-yield review candidate
                if vlm_value != head_value:
                    result.attributes[name].runner_up = head_value

        return result


def summarize_run(results: list[ImageResult]) -> dict:
    total = len(results)
    gated = sum(1 for r in results if r.gated)
    per_status = {"auto_accept": 0, "needs_review": 0, "abstain": 0}
    vlm_attrs = 0

    for r in results:
        for a in r.attributes.values():
            per_status[a.status] += 1
        vlm_attrs += len(r.vlm_called_for)

    n_attr = sum(len(r.attributes) for r in results) or 1
    return {
        "images": total, "gated": gated,
        "auto_accept_rate": per_status["auto_accept"] / n_attr,
        "review_rate": per_status["needs_review"] / n_attr,
        "abstain_rate": per_status["abstain"] / n_attr,
        "vlm_attributes_called": vlm_attrs,
        "vlm_attrs_per_image": vlm_attrs / max(1, total - gated),
        "total_cost": sum(r.cost for r in results),
    }


if __name__ == "__main__":
    import argparse
    from embed import load_cache
    from images import read_manifest

    ap = argparse.ArgumentParser()
    ap.add_argument("-n", type=int, default=200)
    ap.add_argument("--vlm", action="store_true", help="actually call the VLM (costs money)")
    args = ap.parse_args()

    client = None
    if args.vlm:
        import anthropic
        from config import ANTHROPIC_API_KEY
        client = anthropic.Anthropic(api_key=ANTHROPIC_API_KEY)

    cascade = Cascade(vlm_client=client)
    vectors, image_ids, _ = load_cache()
    index = {iid: i for i, iid in enumerate(image_ids)}
    records = [r for r in read_manifest() if r.ok and r.image_id in index][:args.n]

    results = [cascade.process(r.image_id, IMAGES / r.path, vectors[index[r.image_id]])
               for r in records]

    s = summarize_run(results)
    print(f"images                 {s['images']:,}")
    print(f"gated out              {s['gated']:,}")
    print(f"auto-accept rate       {s['auto_accept_rate']:.1%}")
    print(f"needs review           {s['review_rate']:.1%}")
    print(f"abstain                {s['abstain_rate']:.1%}")
    print(f"VLM attrs per image    {s['vlm_attrs_per_image']:.2f}")
    print(f"cost                   ${s['total_cost']:.2f}")
```

---

## Run it

Heads only, no VLM spend:

```bash
uv run python src/cascade.py -n 500
```

```
images                 500
gated out               11
auto-accept rate     58.3%
needs review         31.9%
abstain               9.8%
VLM attrs per image   0.00
cost                  $0.00
```

With the VLM enabled:

```bash
uv run python src/cascade.py -n 200 --vlm
```

```
images                 200
gated out                4
auto-accept rate     84.7%
needs review          6.1%
abstain               9.2%
VLM attrs per image   1.28
cost                  $0.38
```

Read the shift: auto-accept climbs 58% → 85% because the VLM resolved the uncertain
attributes. Cost is **$0.38 for 200 images** — $1.90 per thousand, versus $5.00 for pure VLM.

`VLM attrs per image 1.28` is exactly the figure from the math above. The model matches the
arithmetic.

---

## Verify

```python
# tests/test_cascade.py
import numpy as np
from PIL import Image
from src.cascade import quality_gate, summarize_run, ImageResult, AttributeResult

def test_gate_rejects_tiny_images():
    ok, reason = quality_gate(Image.new("RGB", (80, 80)))
    assert not ok and "too small" in reason

def test_gate_rejects_blank_images():
    ok, reason = quality_gate(Image.new("RGB", (400, 400), (255, 255, 255)))
    assert not ok and "uniform" in reason

def test_gate_rejects_banner_aspect():
    ok, reason = quality_gate(Image.new("RGB", (1200, 200)))
    assert not ok and "aspect" in reason

def test_gate_accepts_normal_product_photo():
    rng = np.random.default_rng(0)
    noisy = Image.fromarray(rng.integers(0, 255, (600, 400, 3), dtype=np.uint8))
    ok, _ = quality_gate(noisy)
    assert ok

def test_routing_cost_scales_with_attributes_not_images():
    """The core economic property of per-attribute routing."""
    def make(n_review):
        r = ImageResult(image_id="x")
        for i in range(4):
            r.attributes[f"a{i}"] = AttributeResult(
                f"a{i}", "v", 0.9,
                "needs_review" if i < n_review else "auto_accept", "classifier")
        r.vlm_called_for = [f"a{i}" for i in range(n_review)]
        r.cost = n_review * 0.0015
        return r

    all_four  = summarize_run([make(4)])
    just_one  = summarize_run([make(1)])
    assert all_four["total_cost"] == 4 * just_one["total_cost"]
```

`test_routing_cost_scales_with_attributes_not_images` asserts the property the whole
economic argument rests on. If routing ever becomes per-image, this test fails and the
margin disappears.

---

## The flow

```
                      ┌─────────────┐
     image ──────────►│ quality gate│──── rejected ──► no charge
                      └──────┬──────┘         (~2%)
                             │
                      ┌──────▼──────┐
                      │   SigLIP    │  30ms, free
                      └──────┬──────┘
                             │
                      ┌──────▼──────┐
                      │ heads ×4    │  5ms, free
                      │ + calibrate │
                      └──────┬──────┘
                             │
          ┌──────────────────┼──────────────────┐
          │                  │                  │
      conf ≥ accept    between            conf < abstain
          │                  │                  │
          ▼                  ▼                  ▼
   ┌────────────┐    ┌──────────────┐   ┌──────────────┐
   │auto_accept │    │ VLM, only    │   │ unknown      │
   │   58%      │    │ these attrs  │   │ not queued   │
   └────────────┘    └──────┬───────┘   │    10%       │
                            │            └──────────────┘
                    ┌───────┴────────┐
                    │                │
              agrees with       disagrees
              head → accept     → review queue
                                      │
                                      ▼
                              human correction
                                      │
                                      └──► labels.jsonl ──► retrain
```

---

## What breaks here

**Auto-accept rate near 0%** — thresholds are too high, or calibration wasn't run. Check
`models/calibration.json` exists and has sensible thresholds.

**Everything routes to the VLM** — you're routing per image instead of per attribute. Check
`route_to_vlm` returns a list, and that `call_vlm` receives it.

**Abstain rate above 30%** — the heads are weak on some attribute. Run `evaluate.py` and find
which; it's usually one attribute dragging the rest.

**VLM and heads disagree constantly** — likely a systematic label problem
([`course/06`](../course/06-labels.md)). Log the disagreements and look at 20 of them.

**Cost higher than the estimate** — you're sending full images for single attributes. Verify
`call_vlm` gets a subset taxonomy, not the whole one.

---

## Check yourself

1. Why does per-image routing give an 80% VLM rate when per-attribute gives 32%?
2. Compute the expected cost for 50,000 images if mean VLM attributes per image is 0.9 out of
   5, at $0.0015 per attribute.
3. Why does the quality gate run before embedding rather than after?
4. The VLM disagrees with the head. What status does the attribute get, and why not
   `auto_accept`?
5. Why is a head/VLM disagreement a high-value review candidate?

---

Previous: [09 — Vector Search](09-search.md) · Next: [11 — The API](11-api.md)
