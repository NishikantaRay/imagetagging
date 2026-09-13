# 07 — The Eval Harness

*Part B — The Core Pipeline* · Implements [`course/08`](../course/08-metrics.md), [`course/09`](../course/09-confusion-matrix.md)

---

## What we're building

`evaluate.py` — per-attribute metrics, confusion matrices, and error contact sheets,
generated automatically on every run.

**Write this before you tune anything.** Every decision from here is made against its output.

---

## The math, worked on real counts

Take `neckline` on a 200-image eval set. For the value `v_neck`:

```
                     actually v_neck    actually not
predicted v_neck          TP = 37          FP = 5
predicted not             FN = 7           TN = 151
```

### Precision

"When the model says v_neck, how often is it right?"

```
            TP          37         37
  P  =  ─────────  =  ──────  =  ────  =  0.8810
         TP + FP       37 + 5      42
```

### Recall

"Of all actual v_necks, how many did it find?"

```
            TP          37         37
  R  =  ─────────  =  ──────  =  ────  =  0.8409
         TP + FN       37 + 7      44
```

### F1 — and why harmonic

```
          2 P R        2 (0.8810)(0.8409)      1.4817
  F1 = ───────────  =  ──────────────────  =  ────────  =  0.8605
          P + R          0.8810 + 0.8409       1.7219
```

Compare with the arithmetic mean, `(0.8810 + 0.8409)/2 = 0.8610`. Nearly identical here
because P and R are close. The difference appears when they diverge:

```
P = 1.00, R = 0.02
  arithmetic:  0.510      ← flattering nonsense
  harmonic:    0.039      ← honest
```

Harmonic mean refuses to let one strong number hide one terrible one. That's why F1 uses it.

### Macro vs weighted average

Per-value results for `neckline`:

```
value        P       R      F1    support
crew       0.91    0.94   0.925      71
v_neck     0.88    0.84   0.860      44
scoop      0.72    0.61   0.661      23
collared   0.94    0.96   0.950      31
turtleneck 0.90    0.82   0.858      11
unknown    0.66    0.78   0.716      20
                                    ───
                                    200
```

**Macro** — plain mean, every class equal:

```
(0.925 + 0.860 + 0.661 + 0.950 + 0.858 + 0.716) / 6  =  0.8283
```

**Weighted** — by support:

```
(0.925×71 + 0.860×44 + 0.661×23 + 0.950×31 + 0.858×11 + 0.716×20) / 200

= (65.68 + 37.84 + 15.20 + 29.45 + 9.44 + 14.32) / 200
= 171.93 / 200
= 0.8597
```

Weighted is **3 points higher** because it lets the common, easy classes dominate. Macro
exposes that `scoop` at 0.661 is dragging real quality down.

**Report macro as your headline.** Report weighted for "what will this do to a real catalog."

---

## The code

```python
# src/evaluate.py
from __future__ import annotations
from collections import defaultdict
from pathlib import Path
import argparse, json

import numpy as np
import torch

from config import DATA, REPORTS, DEVICE
from taxonomy import Taxonomy
from embed import load_cache
from train import load_heads, load_splits, assemble
from images import read_manifest


# ---------------------------------------------------------------- metrics

def confusion_matrix(y_true, y_pred, n_classes) -> np.ndarray:
    cm = np.zeros((n_classes, n_classes), dtype=int)
    for t, p in zip(y_true, y_pred):
        cm[t, p] += 1
    return cm


def per_class_metrics(cm: np.ndarray) -> list[dict]:
    out = []
    for i in range(len(cm)):
        tp = int(cm[i, i])
        fp = int(cm[:, i].sum() - tp)
        fn = int(cm[i, :].sum() - tp)
        p = tp / (tp + fp) if tp + fp else 0.0
        r = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * p * r / (p + r) if p + r else 0.0
        out.append({"precision": p, "recall": r, "f1": f1,
                    "support": int(cm[i, :].sum())})
    return out


def summarize(metrics: list[dict], min_support: int = 20) -> dict:
    usable = [m for m in metrics if m["support"] >= min_support]
    total = sum(m["support"] for m in metrics)
    macro = float(np.mean([m["f1"] for m in usable])) if usable else float("nan")
    weighted = (sum(m["f1"] * m["support"] for m in metrics) / total) if total else float("nan")
    return {"macro_f1": macro, "weighted_f1": weighted,
            "n_classes_scored": len(usable), "n_classes_total": len(metrics),
            "support": total}


# ---------------------------------------------------------------- reporting

def format_table(attribute, classes, metrics, summary, min_support=20) -> str:
    lines = [f"\n{attribute}  (n={summary['support']})", "-" * 58,
             f"{'value':16s} {'prec':>6s} {'rec':>6s} {'f1':>6s} {'support':>8s}"]
    for name, m in zip(classes, metrics):
        if m["support"] < min_support:
            lines.append(f"{name:16s} {'—':>6s} {'—':>6s} {'—':>6s} "
                         f"{m['support']:8d}   insufficient")
        else:
            lines.append(f"{name:16s} {m['precision']:6.3f} {m['recall']:6.3f} "
                         f"{m['f1']:6.3f} {m['support']:8d}")
    lines += ["-" * 58,
              f"{'macro F1':16s} {summary['macro_f1']:6.3f}   "
              f"({summary['n_classes_scored']}/{summary['n_classes_total']} classes scored)",
              f"{'weighted F1':16s} {summary['weighted_f1']:6.3f}"]
    return "\n".join(lines)


def format_confusion(cm: np.ndarray, classes: list[str], normalize=False) -> str:
    w = max(12, max(len(c) for c in classes) + 1)
    header = " " * w + "".join(f"{c[:8]:>9s}" for c in classes)
    lines = [header]
    for i, name in enumerate(classes):
        row = cm[i] / max(1, cm[i].sum()) if normalize else cm[i]
        cells = "".join(f"{v:9.2f}" if normalize else f"{int(v):9d}" for v in row)
        lines.append(f"{name:<{w}}" + cells)
    return "\n".join(lines)


def top_errors(y_true, y_pred, probs, image_ids, classes, k=20) -> list[dict]:
    """Confident mistakes first — the most informative errors."""
    errors = []
    for i, (t, p) in enumerate(zip(y_true, y_pred)):
        if t != p:
            errors.append({"image_id": image_ids[i], "true": classes[t],
                           "predicted": classes[p], "confidence": float(probs[i, p])})
    return sorted(errors, key=lambda e: -e["confidence"])[:k]


# ---------------------------------------------------------------- driver

@torch.no_grad()
def evaluate(split: str = "test", eval_set: Path | None = None, min_support: int = 20):
    tax = Taxonomy.load()
    vectors, image_ids, _ = load_cache()
    heads, bundle = load_heads()
    splits = load_splits()
    id_to_product = {r.image_id: r.product_id for r in read_manifest() if r.ok}

    REPORTS.mkdir(exist_ok=True)
    report, results = [], {}

    for name, spec in heads.items():
        attr = tax.attributes[name]
        data, classes = assemble(attr, vectors, image_ids, id_to_product, splits)
        X, y = data[split]
        if len(y) < min_support:
            report.append(f"\n{name}: only {len(y)} examples in {split} — skipped")
            continue

        logits = spec["head"](torch.tensor(X, device=DEVICE))
        probs = torch.softmax(logits, dim=1).cpu().numpy()
        pred = probs.argmax(axis=1)

        cm = confusion_matrix(y, pred, len(classes))
        metrics = per_class_metrics(cm)
        summary = summarize(metrics, min_support)
        results[name] = summary

        report.append(format_table(name, classes, metrics, summary, min_support))
        report.append("\nconfusion (rows=true, cols=predicted):")
        report.append(format_confusion(cm, classes))
        report.append("\nrow-normalized:")
        report.append(format_confusion(cm, classes, normalize=True))

        errs = top_errors(y, pred, probs, [image_ids[i] for i in range(len(y))],
                          classes)
        report.append("\nmost confident errors:")
        for e in errs[:8]:
            report.append(f"  {e['confidence']:.3f}  {e['image_id']}  "
                          f"true={e['true']} predicted={e['predicted']}")
        (REPORTS / f"errors_{name}.json").write_text(json.dumps(errs, indent=2))

    text = "\n".join(report)
    print(text)
    (REPORTS / f"eval_{split}.txt").write_text(text)

    overall = float(np.mean([r["macro_f1"] for r in results.values()])) if results else float("nan")
    print(f"\n{'='*58}\nOVERALL macro F1 across attributes: {overall:.3f}")
    (REPORTS / f"summary_{split}.json").write_text(
        json.dumps({"split": split, "overall_macro_f1": overall,
                    "per_attribute": results}, indent=2))
    return results


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="val",
                    help="use 'val' while developing; 'test' once, at the end")
    args = ap.parse_args()
    evaluate(args.split)
```

---

## Run it

```bash
uv run python src/evaluate.py --split val
```

```
neckline  (n=451)
----------------------------------------------------------
value              prec    rec     f1  support
crew              0.908  0.941  0.924      171
v_neck            0.881  0.841  0.860      107
scoop             0.717  0.607  0.657       56
collared          0.939  0.961  0.950       77
turtleneck             —      —      —       14   insufficient
unknown           0.661  0.777  0.714       26
----------------------------------------------------------
macro F1          0.821   (5/6 classes scored)
weighted F1       0.862

confusion (rows=true, cols=predicted):
                     crew   v_neck    scoop collared turtlene  unknown
crew                  161        4        3        1        0        2
v_neck                  6       90        9        0        0        2
scoop                  10       12       34        0        0        0
collared                1        0        0       74        1        1
turtleneck              2        0        0        3        8        1
unknown                 3        2        1        1        0       19

row-normalized:
                     crew   v_neck    scoop collared turtlene  unknown
crew                 0.94     0.02     0.02     0.01     0.00     0.01
v_neck               0.06     0.84     0.08     0.00     0.00     0.02
scoop                0.18     0.21     0.61     0.00     0.00     0.00
collared             0.01     0.00     0.00     0.96     0.01     0.01
turtleneck           0.14     0.00     0.00     0.21     0.57     0.07
unknown              0.12     0.08     0.04     0.04     0.00     0.76

most confident errors:
  0.912  p_3301_front  true=scoop predicted=crew
  0.887  p_1142_front  true=scoop predicted=v_neck
  0.864  p_0917_back   true=crew predicted=collared
```

---

## Reading this output

**`scoop` at 0.61 recall.** The normalized row shows where it goes: 18% to `crew`, 21% to
`v_neck`. That's a **concentrated, three-way confusion** — not scattered error.

Per [`course/09`](../course/09-confusion-matrix.md), concentrated confusion means either
genuine visual similarity or a fuzzy taxonomy boundary. Check the taxonomy first: scoop is
defined as "wide, deep, U-shaped" with the boundary "deeper and wider than crew; rounded base
unlike v_neck." Both boundaries are *comparative* and neither is measurable. That's the bug.

**`turtleneck` insufficient at 14.** Correctly refuses to report a number. Five right out of
seven is not a measurement.

**The confident errors are the action list.** Open `p_3301_front`. The model said `crew` at
0.912 and the label says `scoop`. One of them is wrong, and you'll know within seconds which.

---

## Contact sheets

Numbers tell you where; images tell you why.

```python
# src/contact_sheet.py
import json
from pathlib import Path
from PIL import Image, ImageDraw
from config import REPORTS, IMAGES
from images import read_manifest, resize_pad

def build(attribute: str, cols: int = 5, cell: int = 220):
    errors = json.loads((REPORTS / f"errors_{attribute}.json").read_text())
    paths = {r.image_id: r.path for r in read_manifest()}

    rows = (len(errors) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell, rows * (cell + 34)), (255, 255, 255))
    draw = ImageDraw.Draw(sheet)

    for i, e in enumerate(errors):
        if e["image_id"] not in paths:
            continue
        x, y = (i % cols) * cell, (i // cols) * (cell + 34)
        img = resize_pad(Image.open(IMAGES / paths[e["image_id"]]).convert("RGB"), cell)
        sheet.paste(img, (x, y))
        draw.text((x + 4, y + cell + 2),  f"true: {e['true']}", fill=(0, 110, 0))
        draw.text((x + 4, y + cell + 16),
                  f"pred: {e['predicted']} ({e['confidence']:.2f})", fill=(180, 0, 0))

    out = REPORTS / f"errors_{attribute}.png"
    sheet.save(out)
    print(f"wrote {out}")

if __name__ == "__main__":
    import sys
    build(sys.argv[1] if len(sys.argv) > 1 else "neckline")
```

```bash
uv run python src/contact_sheet.py neckline
open reports/errors_neckline.png
```

**Ten minutes looking at that image beats an hour of hyperparameter tuning.** Reliably. This
is the habit from [`course/14`](../course/14-diagnosis.md), made automatic.

---

## Verify

```python
# tests/test_evaluate.py
import numpy as np
from src.evaluate import confusion_matrix, per_class_metrics, summarize

def test_precision_recall_f1_match_hand_calculation():
    # 37 TP, 5 FP, 7 FN for class 1 in a 2-class problem
    cm = np.array([[151, 5], [7, 37]])
    m = per_class_metrics(cm)[1]
    assert abs(m["precision"] - 0.8810) < 1e-3
    assert abs(m["recall"]    - 0.8409) < 1e-3
    assert abs(m["f1"]        - 0.8605) < 1e-3

def test_f1_punishes_imbalance():
    """P=1.0, R=0.02 must give a low F1, not ~0.5."""
    cm = np.array([[0, 0], [98, 2]])
    m = per_class_metrics(cm)[1]
    assert m["precision"] == 1.0
    assert abs(m["recall"] - 0.02) < 1e-6
    assert m["f1"] < 0.05

def test_macro_and_weighted_differ_as_expected():
    metrics = [
        {"f1": 0.925, "support": 71}, {"f1": 0.860, "support": 44},
        {"f1": 0.661, "support": 23}, {"f1": 0.950, "support": 31},
        {"f1": 0.858, "support": 11}, {"f1": 0.716, "support": 20},
    ]
    s = summarize(metrics, min_support=0)
    assert abs(s["macro_f1"]    - 0.8283) < 1e-3
    assert abs(s["weighted_f1"] - 0.8597) < 1e-3
    assert s["weighted_f1"] > s["macro_f1"]     # easy classes dominate

def test_low_support_excluded_from_macro():
    metrics = [{"f1": 0.9, "support": 100}, {"f1": 0.1, "support": 3}]
    s = summarize(metrics, min_support=20)
    assert s["n_classes_scored"] == 1
    assert abs(s["macro_f1"] - 0.9) < 1e-9      # the 3-support class is ignored
```

---

## The rule about `--split test`

Default is `val`. That's deliberate.

Every diagnostic, every tuning decision, every threshold choice runs on **validation**. The
test set is touched once, at the end, to report a final number
([`course/07`](../course/07-splits.md)).

If you run `--split test` twenty times while tuning, you've fit your decisions to it and your
final number is optimistic. The inconvenience of typing `--split test` is a feature.

---

## What breaks here

**Every value shows `insufficient`** — your eval split is too small, or labels aren't
matching. Check `assemble` is finding labels.

**macro F1 is `nan`** — no class cleared `min_support`. Same cause.

**Metrics look implausibly good (>0.97)** — suspect leakage. Verify your splits are
product-level and that you're not evaluating on training data.

**Contact sheet is blank** — `errors_*.json` is empty because there were no errors, or image
paths don't resolve. Check the manifest.

---

## Check yourself

1. For TP=20, FP=10, FN=5: compute precision, recall, and F1 by hand.
2. Why is F1 the harmonic rather than arithmetic mean? Give the numbers that show it matters.
3. Your weighted F1 is 0.86 and macro is 0.82. What does the gap tell you?
4. A row shows 0.18 → crew and 0.21 → v_neck. What kind of problem is that, and what do you
   check first?
5. Why does the script default to `--split val`?

---

Previous: [06 — Training Heads](06-heads.md) · Next: [08 — Calibration in Code](08-calibration-code.md)
