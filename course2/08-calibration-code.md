# 08 — Calibration in Code

*Part C — Making It Trustworthy* · Implements [`course/10`](../course/10-calibration.md)

---

## What we're building

`calibrate.py` — fits a temperature per attribute, measures ECE, and sweeps thresholds to
produce the operating points you actually ship.

This chapter turns a model into a product. Without it, "auto-accept above 0.85" is a dial
connected to nothing.

---

## The math, worked

### The problem, in numbers

Take 1,000 validation predictions bucketed by confidence:

```
bucket        n     mean conf    actual acc    gap
0.5–0.6      82       0.554        0.512      -0.042
0.6–0.7     121       0.651        0.579      -0.072
0.7–0.8     198       0.749        0.662      -0.087
0.8–0.9     294       0.853        0.731      -0.122
0.9–1.0     305       0.951        0.824      -0.127
```

Every gap is negative: **the model is confident beyond its accuracy, everywhere.** At 0.95
mean confidence it's right 82% of the time.

Set auto-accept at 0.90 believing you get 90% precision and you'd actually ship ~82%. That's
18% wrong attributes written silently into a customer's catalog.

### ECE

Expected Calibration Error is the support-weighted mean absolute gap:

```
        M    |Bₘ|
  ECE = Σ   ────── · |acc(Bₘ) − conf(Bₘ)|
       m=1     n
```

Worked on the table above:

```
(82/1000)(0.042)  = 0.00344
(121/1000)(0.072) = 0.00871
(198/1000)(0.087) = 0.01723
(294/1000)(0.122) = 0.03587
(305/1000)(0.127) = 0.03874
                    ───────
            ECE   = 0.1040
```

**0.104.** Above 0.15 means thresholds are meaningless; below 0.05 is good. This needs
fixing.

### Temperature scaling

Divide logits by a scalar `T` before softmax:

```
  p  =  softmax(z / T)
```

Take the logits from Chapter 6 and try `T = 1.8`:

```
z       = [-1.2,  0.4,  2.1,  1.8, -0.7]
z / 1.8 = [-0.667, 0.222, 1.167, 1.000, -0.389]

exp     = [ 0.5133, 1.2488, 3.2117, 2.7183, 0.6777]
sum     =   8.3698

p       = [ 0.0613, 0.1492, 0.3837, 0.3248, 0.0810]
```

Compare:

```
                sleeveless  short  three_q   long   unknown
T = 1.0 (raw)      0.018    0.090   0.495   0.367    0.030
T = 1.8            0.061    0.149   0.384   0.325    0.081
```

Top confidence drops from **0.495 to 0.384**. The distribution softened.

**Critically, the argmax is unchanged** — `three_quarter` still wins. Dividing every logit by
the same positive number preserves their order, so accuracy, precision, recall, and the
confusion matrix are all *identical*. Only confidence moves.

That's why calibration is free: it cannot hurt.

### Fitting T

Choose `T` minimizing negative log-likelihood on validation:

```
  NLL(T)  =  −(1/n) Σ log softmax(zᵢ / T)[yᵢ]
```

One parameter, fit on a few hundred examples. It cannot meaningfully overfit.

```
T = 0.5  →  NLL = 1.412     too sharp, worse
T = 1.0  →  NLL = 0.883     raw
T = 1.5  →  NLL = 0.791
T = 1.8  →  NLL = 0.776     ← minimum
T = 2.5  →  NLL = 0.804
T = 4.0  →  NLL = 0.918     too soft
```

---

## The code

```python
# src/calibrate.py
from __future__ import annotations
from pathlib import Path
import argparse, json

import numpy as np
import torch
from scipy.optimize import minimize_scalar

from config import MODELS, REPORTS, DEVICE
from taxonomy import Taxonomy
from embed import load_cache
from train import load_heads, load_splits, assemble
from images import read_manifest


# ---------------------------------------------------------------- core

def softmax_np(z: np.ndarray, T: float = 1.0) -> np.ndarray:
    scaled = z / T
    scaled = scaled - scaled.max(axis=1, keepdims=True)      # numerical stability
    e = np.exp(scaled)
    return e / e.sum(axis=1, keepdims=True)


def nll(logits: np.ndarray, labels: np.ndarray, T: float) -> float:
    p = softmax_np(logits, T)
    return float(-np.log(p[np.arange(len(labels)), labels] + 1e-12).mean())


def fit_temperature(logits: np.ndarray, labels: np.ndarray) -> float:
    res = minimize_scalar(lambda T: nll(logits, labels, T),
                          bounds=(0.05, 10.0), method="bounded")
    return float(res.x)


def ece(probs: np.ndarray, labels: np.ndarray, n_bins: int = 10) -> tuple[float, list]:
    conf = probs.max(axis=1)
    pred = probs.argmax(axis=1)
    correct = (pred == labels).astype(float)

    edges = np.linspace(0.0, 1.0, n_bins + 1)
    total, rows = 0.0, []
    for lo, hi in zip(edges[:-1], edges[1:]):
        mask = (conf > lo) & (conf <= hi)
        n = int(mask.sum())
        if n == 0:
            continue
        acc, mean_conf = float(correct[mask].mean()), float(conf[mask].mean())
        total += (n / len(labels)) * abs(acc - mean_conf)
        rows.append({"lo": float(lo), "hi": float(hi), "n": n,
                     "confidence": mean_conf, "accuracy": acc,
                     "gap": acc - mean_conf})
    return total, rows


def sweep_thresholds(probs: np.ndarray, labels: np.ndarray,
                     grid=None) -> list[dict]:
    """For each threshold: what precision and what coverage."""
    grid = grid if grid is not None else np.arange(0.30, 1.00, 0.05)
    conf, pred = probs.max(axis=1), probs.argmax(axis=1)
    correct = (pred == labels)

    out = []
    for t in grid:
        kept = conf >= t
        n = int(kept.sum())
        out.append({
            "threshold": float(t),
            "coverage": n / len(labels),
            "precision": float(correct[kept].mean()) if n else float("nan"),
            "n_accepted": n,
        })
    return out


def pick_threshold(sweep: list[dict], target_precision: float = 0.95) -> dict | None:
    """Lowest threshold meeting the precision target — maximizes coverage."""
    ok = [r for r in sweep if not np.isnan(r["precision"])
          and r["precision"] >= target_precision]
    return min(ok, key=lambda r: r["threshold"]) if ok else None


# ---------------------------------------------------------------- driver

def reliability_plot(rows: list[dict], attribute: str, tag: str) -> str:
    """ASCII reliability diagram — no matplotlib needed."""
    lines = [f"  {attribute} ({tag})", "  conf → acc"]
    for r in rows:
        bar_conf = "█" * int(r["confidence"] * 30)
        bar_acc  = "▓" * int(r["accuracy"] * 30)
        lines.append(f"  {r['lo']:.1f}-{r['hi']:.1f} n={r['n']:4d}")
        lines.append(f"    conf {r['confidence']:.3f} {bar_conf}")
        lines.append(f"    acc  {r['accuracy']:.3f} {bar_acc}  gap={r['gap']:+.3f}")
    return "\n".join(lines)


@torch.no_grad()
def calibrate_all(target_precision: float = 0.95,
                  out_path: Path = MODELS / "calibration.json"):
    tax = Taxonomy.load()
    vectors, image_ids, _ = load_cache()
    heads, _ = load_heads()
    splits = load_splits()
    id_to_product = {r.image_id: r.product_id for r in read_manifest() if r.ok}

    calibration, report = {}, []

    for name, spec in heads.items():
        attr = tax.attributes[name]
        data, classes = assemble(attr, vectors, image_ids, id_to_product, splits)
        Xva, yva = data["val"]
        if len(yva) < 50:
            report.append(f"{name}: only {len(yva)} val examples — skipped")
            continue

        logits = spec["head"](torch.tensor(Xva, device=DEVICE)).cpu().numpy()

        ece_before, rows_before = ece(softmax_np(logits, 1.0), yva)
        T = fit_temperature(logits, yva)
        probs_after = softmax_np(logits, T)
        ece_after, rows_after = ece(probs_after, yva)

        sweep = sweep_thresholds(probs_after, yva)
        chosen = pick_threshold(sweep, target_precision)

        calibration[name] = {
            "temperature": T,
            "ece_before": ece_before, "ece_after": ece_after,
            "accept_threshold": chosen["threshold"] if chosen else 0.99,
            "abstain_threshold": 0.40,
            "expected_precision": chosen["precision"] if chosen else None,
            "expected_coverage": chosen["coverage"] if chosen else 0.0,
        }

        report.append(f"\n{name}")
        report.append(f"  temperature   {T:.3f}")
        report.append(f"  ECE  {ece_before:.4f} -> {ece_after:.4f}")
        report.append(f"\n  threshold  precision  coverage  accepted")
        for r in sweep:
            mark = "  <-- chosen" if chosen and r["threshold"] == chosen["threshold"] else ""
            report.append(f"    {r['threshold']:.2f}      {r['precision']:.3f}"
                          f"     {r['coverage']:.3f}    {r['n_accepted']:5d}{mark}")
        report.append("")
        report.append(reliability_plot(rows_after, name, f"T={T:.2f}"))

    text = "\n".join(report)
    print(text)
    (REPORTS / "calibration.txt").write_text(text)
    out_path.write_text(json.dumps(calibration, indent=2))
    print(f"\nsaved -> {out_path}")
    return calibration


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--target-precision", type=float, default=0.95)
    args = ap.parse_args()
    calibrate_all(args.target_precision)
```

---

## Run it

```bash
uv run python src/calibrate.py --target-precision 0.95
```

```
neckline
  temperature   1.743
  ECE  0.1040 -> 0.0287

  threshold  precision  coverage  accepted
    0.30      0.831     1.000      451
    0.40      0.847     0.973      439
    0.50      0.879     0.914      412
    0.60      0.908     0.834      376
    0.70      0.934     0.721      325
    0.75      0.951     0.649      293  <-- chosen
    0.80      0.966     0.558      252
    0.90      0.984     0.341      154

fit
  temperature   2.418
  ECE  0.1671 -> 0.0412

  threshold  precision  coverage  accepted
    ...
    0.85      0.952     0.287      129  <-- chosen
```

---

## Reading this

**ECE 0.104 → 0.029.** One scalar fixed it. Accuracy is unchanged — verify that if you like,
by rerunning `evaluate.py`; every number will be identical.

**`neckline` T=1.74, `fit` T=2.42.** Different attributes need different temperatures. `fit`
was more overconfident — unsurprising, since it's the noisiest attribute. **This is why you
fit per attribute, not globally.**

**The threshold tables are the product.** For `neckline`:

> *"We fill 65% of your empty neckline fields at 95% precision. The remaining 35% goes to
> your review queue."*

For `fit`, at the same precision bar, coverage is only 29%. Same model quality claim, very
different business value — and the customer can choose to lower the bar on `fit` if they'd
rather review less.

**Per-attribute thresholds matter.** One global 0.85 would give `neckline` 96.6% precision
(over-rejecting easy cases) and `fit` 95.2% (about right). You'd be throwing away `neckline`
coverage for nothing.

---

## Verify

```python
# tests/test_calibrate.py
import numpy as np
from src.calibrate import softmax_np, nll, fit_temperature, ece, sweep_thresholds, pick_threshold

def test_temperature_matches_hand_calculation():
    z = np.array([[-1.2, 0.4, 2.1, 1.8, -0.7]])
    p = softmax_np(z, T=1.8)[0]
    assert np.allclose(p, [0.0613, 0.1492, 0.3837, 0.3248, 0.0810], atol=1e-3)

def test_temperature_never_changes_predictions():
    """The core safety property: argmax is invariant under positive scaling."""
    rng = np.random.default_rng(0)
    z = rng.normal(size=(500, 6))
    base = softmax_np(z, 1.0).argmax(axis=1)
    for T in (0.3, 0.7, 1.5, 2.9, 8.0):
        assert (softmax_np(z, T).argmax(axis=1) == base).all(), T

def test_higher_temperature_lowers_confidence():
    z = np.array([[-1.2, 0.4, 2.1, 1.8, -0.7]])
    assert softmax_np(z, 3.0).max() < softmax_np(z, 1.0).max()

def test_ece_matches_hand_calculation():
    # reconstruct the worked table: 5 buckets with known conf/acc gaps
    probs, labels = [], []
    spec = [(82, 0.554, 0.512), (121, 0.651, 0.579), (198, 0.749, 0.662),
            (294, 0.853, 0.731), (305, 0.951, 0.824)]
    for n, conf, acc in spec:
        n_correct = round(n * acc)
        for i in range(n):
            probs.append([conf, 1 - conf])
            labels.append(0 if i < n_correct else 1)
    value, _ = ece(np.array(probs), np.array(labels), n_bins=10)
    assert abs(value - 0.1040) < 0.005

def test_pick_threshold_maximizes_coverage():
    sweep = [{"threshold": 0.7, "precision": 0.93, "coverage": 0.80, "n_accepted": 80},
             {"threshold": 0.8, "precision": 0.96, "coverage": 0.60, "n_accepted": 60},
             {"threshold": 0.9, "precision": 0.99, "coverage": 0.30, "n_accepted": 30}]
    chosen = pick_threshold(sweep, 0.95)
    assert chosen["threshold"] == 0.8      # lowest that clears the bar
```

```bash
uv run pytest tests/test_calibrate.py -v
```

`test_temperature_never_changes_predictions` is the one that matters. It asserts the
invariance that makes calibration safe to apply unconditionally.

---

## Three zones

Calibration lets you implement abstention properly:

```
confidence
   1.0 ┤ ████████████  auto_accept     → write to catalog
       │ ████████████
  0.75 ┼ ────────────  accept_threshold (fitted above)
       │ ░░░░░░░░░░░░  needs_review    → human queue
       │ ░░░░░░░░░░░░
  0.40 ┼ ────────────  abstain_threshold
       │ ▒▒▒▒▒▒▒▒▒▒▒▒  abstain         → return unknown, don't queue
   0.0 ┤ ▒▒▒▒▒▒▒▒▒▒▒▒
```

The bottom zone is why the review queue stays useful. At 0.2 confidence the model knows
nothing — sending it to a reviewer means they label from scratch, with no assistance. Better
to return `unknown` honestly and keep the queue full of cases where a human confirmation takes
two seconds.

Chapter 10 implements the routing.

---

## What breaks here

**T fits to the bound (0.05 or 10.0)** — something is very wrong. Usually logits and labels
are misaligned, or you're fitting on a handful of examples.

**ECE gets *worse* after scaling** — you fit on the same data you measured on, or your
validation set is tiny. Check `len(yva)`.

**No threshold meets the target** — the model is genuinely not good enough for 95% precision
on that attribute. Lower the target, or improve the model
([`course/14`](../course/14-diagnosis.md)). The code falls back to 0.99 and near-zero
coverage, which is the honest answer.

**Accuracy changed after calibration** — impossible unless there's a bug. Rerun
`evaluate.py` and compare; if numbers moved, you applied T somewhere it shouldn't be.

---

## Check yourself

1. Compute `softmax([2.0, 1.0, 0.5], T=2.0)` by hand.
2. Why can temperature scaling never change a prediction? Prove it in one sentence.
3. Given buckets `(n=100, conf=0.9, acc=0.8)` and `(n=100, conf=0.6, acc=0.6)`, compute ECE.
4. `neckline` picks 0.75 and `fit` picks 0.85 for the same precision target. Why not use one
   global threshold?
5. What's the difference between the `abstain` and `needs_review` zones, and why have both?

---

Previous: [07 — The Eval Harness](07-eval.md) · Next: [09 — Vector Search](09-search.md)
