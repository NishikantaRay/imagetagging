# 13 — Putting It Together

*Part D — Shipping*

---

## What we're building

`pipeline.py` — one command that runs everything, plus the operational habits that keep it
honest over time.

---

## The full run

```python
# src/pipeline.py
from __future__ import annotations
import argparse, json, subprocess, sys, time
from pathlib import Path

from config import ROOT, DATA, MODELS, REPORTS

STEPS = [
    ("scan images",   [sys.executable, "src/images.py"]),
    ("build splits",  [sys.executable, "src/splits.py"]),
    ("embed",         [sys.executable, "src/embed.py", "--batch-size", "64"]),
    ("label (VLM)",   [sys.executable, "src/labeler.py", "-n", "3000",
                       "--max-spend", "50"]),
    ("train heads",   [sys.executable, "src/train.py"]),
    ("evaluate",      [sys.executable, "src/evaluate.py", "--split", "val"]),
    ("calibrate",     [sys.executable, "src/calibrate.py",
                       "--target-precision", "0.95"]),
]


def run(skip: set[str], only: str | None = None):
    results = []
    for name, cmd in STEPS:
        if only and name != only:
            continue
        if name in skip:
            print(f"--- skip: {name}")
            continue

        print(f"\n{'='*60}\n{name}\n{'='*60}")
        started = time.monotonic()
        proc = subprocess.run(cmd, cwd=ROOT)
        elapsed = time.monotonic() - started

        results.append({"step": name, "seconds": round(elapsed, 1),
                        "ok": proc.returncode == 0})
        if proc.returncode != 0:
            print(f"\nFAILED at '{name}' after {elapsed:.1f}s")
            break

    print(f"\n{'='*60}\nsummary\n{'='*60}")
    for r in results:
        mark = "ok  " if r["ok"] else "FAIL"
        print(f"  {mark} {r['step']:16s} {r['seconds']:8.1f}s")
    return all(r["ok"] for r in results)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip", nargs="*", default=[],
                    help="step names to skip, e.g. --skip 'label (VLM)'")
    ap.add_argument("--only", help="run a single step")
    args = ap.parse_args()
    sys.exit(0 if run(set(args.skip), args.only) else 1)
```

```bash
uv run python src/pipeline.py
```

```
============================================================
scan images
============================================================
scanned    44,446 files
usable     44,072
...

============================================================
summary
============================================================
  ok   scan images          184.2s
  ok   build splits           2.1s
  ok   embed               1864.7s
  ok   label (VLM)         2210.4s
  ok   train heads           98.3s
  ok   evaluate               4.2s
  ok   calibrate              6.8s
```

**About 73 minutes end to end**, dominated by embedding and labeling — both of which cache,
so the second run is minutes.

Once embeddings and labels exist:

```bash
uv run python src/pipeline.py --skip "scan images" "embed" "label (VLM)"
```

```
  ok   build splits           2.1s
  ok   train heads           98.3s
  ok   evaluate               4.2s
  ok   calibrate              6.8s
```

**Under two minutes.** That's your iteration loop — the thing Part V of
[`course/`](../course/15-when-to-finetune.md) warns you'd lose by fine-tuning.

---

## The final number

Everything so far ran on `--split val`. Once — and only once — run the test set:

```bash
uv run python src/evaluate.py --split test
```

```
neckline       macro F1  0.814   weighted  0.857
sleeve_length  macro F1  0.798   weighted  0.831
pattern        macro F1  0.891   weighted  0.912
fit            macro F1  0.627   weighted  0.681
==========================================================
OVERALL macro F1 across attributes: 0.783
```

Compare to validation (0.821, 0.812, 0.897, 0.643 → 0.793). Test is **1 point lower**, which
is healthy — a large gap would mean you'd overfit your decisions to validation.

**Record this number with the model version and stop touching the test set.**

---

## What you can now say to a customer

Combine the test metrics with the Chapter 8 coverage table:

```
attribute       precision @ threshold    coverage    review per 10k
neckline              0.951 @ 0.75         64.9%          3,510
sleeve_length         0.953 @ 0.78         61.2%          3,880
pattern               0.952 @ 0.70         78.4%          2,160
fit                   0.952 @ 0.85         28.7%          7,130
```

> "On a 400,000-product catalog we auto-fill 65% of empty neckline fields, 78% of pattern
> fields, and 29% of fit fields, each at 95% precision. Everything below that lands in a
> review queue sorted by uncertainty — roughly 2,200 items per 10,000 products for pattern.
> Cost is about $1.90 per thousand images, and it falls as your reviewers correct
> predictions."

That paragraph is the product. Every number in it traces to a specific script in this course.

Note `fit` at 29% coverage. That's honest — and per
[`course/15`](../course/15-when-to-finetune.md), the right response is *not* fine-tuning. The
label ceiling from Chapter 5's spot-check was 68%; the head is at 62.7%. **Better labels,
not a better model.**

---

## Sanity checks before you trust any of it

Run these once. Each catches a class of error that makes every number meaningless.

```python
# src/sanity.py
import json
import numpy as np
from collections import Counter

from config import DATA, MODELS
from embed import load_cache
from train import load_splits, load_heads
from images import read_manifest


def check_no_product_spans_splits():
    """The leakage check. Everything depends on this."""
    splits = load_splits()
    manifest = [r for r in read_manifest() if r.ok]
    by_product = {}
    for r in manifest:
        by_product.setdefault(r.product_id, set()).add(splits.get(r.product_id))
    bad = {p: s for p, s in by_product.items() if len(s) > 1}
    assert not bad, f"{len(bad)} products span multiple splits: {list(bad)[:3]}"
    return f"{len(by_product):,} products, each in exactly one split"


def check_embeddings_normalized():
    vectors, _, _ = load_cache()
    norms = np.linalg.norm(vectors, axis=1)
    assert np.allclose(norms, 1.0, atol=1e-3), f"norms range {norms.min()}–{norms.max()}"
    return f"{len(vectors):,} vectors, all unit length"


def check_backbone_consistency():
    _, _, meta = load_cache()
    _, bundle = load_heads()
    assert meta["backbone"] == bundle["backbone"], \
        f"embeddings {meta['backbone']} != heads {bundle['backbone']}"
    return f"backbone matches: {meta['backbone']}"


def check_eval_set_is_human_labeled():
    """VLM labels in the eval set would make every metric meaningless."""
    path = DATA / "eval_set.jsonl"
    if not path.exists():
        return "WARNING: no eval_set.jsonl — metrics come from VLM labels only"
    sources = Counter(json.loads(l)["source"] for l in path.open())
    assert sources.get("vlm", 0) == 0, f"eval set contains {sources['vlm']} VLM labels"
    return f"eval set: {sum(sources.values()):,} labels, all human"


def check_calibration_thresholds_sane():
    cal = json.loads((MODELS / "calibration.json").read_text())
    for name, c in cal.items():
        assert 0.05 < c["temperature"] < 10.0, f"{name}: T={c['temperature']}"
        assert c["abstain_threshold"] < c["accept_threshold"], f"{name}: inverted zones"
        assert c["ece_after"] <= c["ece_before"] + 1e-6, f"{name}: calibration made ECE worse"
    return f"{len(cal)} attributes calibrated, all sane"


CHECKS = [check_no_product_spans_splits, check_embeddings_normalized,
          check_backbone_consistency, check_eval_set_is_human_labeled,
          check_calibration_thresholds_sane]

if __name__ == "__main__":
    failed = 0
    for check in CHECKS:
        try:
            print(f"  PASS  {check.__name__:38s} {check()}")
        except AssertionError as e:
            print(f"  FAIL  {check.__name__:38s} {e}")
            failed += 1
    raise SystemExit(1 if failed else 0)
```

```bash
uv run python src/sanity.py
```

```
  PASS  check_no_product_spans_splits          14,205 products, each in exactly one split
  PASS  check_embeddings_normalized            44,072 vectors, all unit length
  PASS  check_backbone_consistency             backbone matches: ViT-B-16-SigLIP/webli
  PASS  check_eval_set_is_human_labeled        eval set: 1,000 labels, all human
  PASS  check_calibration_thresholds_sane      5 attributes calibrated, all sane
```

`check_no_product_spans_splits` is the most important line in this course. If it fails, every
number you have is inflated and you won't find out any other way.

---

## The weekly loop

```
Monday      review queue worked through → corrections land in labels.jsonl
Tuesday     retrain heads + recalibrate  (2 minutes)
            evaluate on val — did it improve?
            if macro F1 dropped >0.01, do NOT deploy; investigate
Wednesday   deploy if improved
Monthly     refresh eval set with a RANDOM sample (never reviewed items)
            re-measure inter-annotator agreement
Quarterly   revisit taxonomy — merge confused values, split overloaded ones
```

Automated retraining without an automated quality gate is how you wake up to a silently
degraded model:

```python
# src/deploy_gate.py
import json, shutil
from config import MODELS, REPORTS
from evaluate import evaluate

def gate(tolerance: float = 0.01) -> bool:
    new = evaluate("val")
    new_macro = sum(r["macro_f1"] for r in new.values()) / len(new)

    baseline_path = MODELS / "baseline_metrics.json"
    if not baseline_path.exists():
        baseline_path.write_text(json.dumps({"macro_f1": new_macro}))
        print(f"baseline set: {new_macro:.4f}")
        return True

    old_macro = json.loads(baseline_path.read_text())["macro_f1"]
    delta = new_macro - old_macro
    print(f"baseline {old_macro:.4f} -> new {new_macro:.4f}  ({delta:+.4f})")

    if delta < -tolerance:
        print("REGRESSION — not deploying")
        return False

    shutil.copy(MODELS / "heads.pt", MODELS / "heads_deployed.pt")
    baseline_path.write_text(json.dumps({"macro_f1": new_macro}))
    print("deployed")
    return True

if __name__ == "__main__":
    raise SystemExit(0 if gate() else 1)
```

---

## Where you are, and what's next

Built across thirteen chapters:

```
✓ taxonomy, versioned and validated          Ch 2
✓ image pipeline with correct preprocessing  Ch 3
✓ 44k cached embeddings                      Ch 4
✓ schema-constrained VLM labeler             Ch 5
✓ calibrated classifier heads                Ch 6, 8
✓ eval harness with confusion matrices       Ch 7
✓ pgvector semantic + hybrid + filtered      Ch 9
✓ cascade with three-zone routing            Ch 10
✓ batched API                                Ch 11
✓ resumable batch jobs                       Ch 12
```

Not built, in the order I'd add them:

1. **Review UI** ([`course/20`](../course/20-human-loop.md)) — the flywheel. Highest value
   remaining, and it's a frontend problem more than an ML one.
2. **Category classifier** — currently hardcoded to `tops`. Needed before multi-category
   catalogs, and category errors poison every attribute beneath them.
3. **Multi-image aggregation** ([`FEATURES.md`](../FEATURES.md) §2.3) — a product is 3–8
   photos and the back view knows what the front hides.
4. **Auth, rate limiting, tenancy** — before any external user.
5. **Region cropping** ([`course/14`](../course/14-diagnosis.md)) — the cheapest real fix for
   `fit`, if better labels don't get there.

Notice what isn't on that list: fine-tuning, a bigger model, a GPU. Per
[`course/15`](../course/15-when-to-finetune.md), none of those is your bottleneck. Labels and
the review loop are.

---

## Check yourself

1. Why does the pipeline default to `--split val`, and when do you use `test`?
2. Your test macro F1 is 8 points below validation. What does that suggest?
3. Which sanity check would catch a bug that inflates every metric you report?
4. `fit` is at 62.7% against a 68% label ceiling. What's the right next action, and what
   isn't?
5. Why must the deploy gate run *before* copying `heads.pt` into place?

---

Previous: [12 — Batch Jobs](12-batch.md) · Appendices: [M — Mathematics](M-math.md) · [D — Diagrams](D-diagrams.md) · [T — Troubleshooting](T-troubleshooting.md)
