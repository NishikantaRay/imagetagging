# D — Diagram Reference

*Appendix* — every diagram in one place, for when you need the shape without the prose.

---

## 1. System overview

```
                 ┌──────────────────────────────────────────┐
                 │  taxonomy.yaml                    (Ch 2) │
                 │  version, categories, attributes,        │
                 │  values, definitions, synonyms           │
                 └───────────────┬──────────────────────────┘
                                 │  everything derives from this
        ┌────────────────────────┼────────────────────────┐
        ▼                        ▼                        ▼
┌───────────────┐       ┌────────────────┐       ┌────────────────┐
│ VLM labeler   │       │ embedder       │       │ eval harness   │
│ schema-forced │       │ SigLIP frozen  │       │ metrics + CM   │
│      (Ch 5)   │       │      (Ch 4)    │       │      (Ch 7)    │
└───────┬───────┘       └───────┬────────┘       └───────┬────────┘
        │ labels.jsonl          │ embeddings.npy         │
        └───────────┬───────────┘                        │
                    ▼                                    │
            ┌────────────────┐                           │
            │ classifier     │◄──────────────────────────┘
            │ heads  (Ch 6)  │      measured against
            └───────┬────────┘
                    ▼
            ┌────────────────┐
            │ calibration    │  temperature + thresholds
            │      (Ch 8)    │
            └───────┬────────┘
                    ▼
            ┌────────────────┐
            │ cascade (Ch 10)│
            └───────┬────────┘
        ┌───────────┼───────────┐
        ▼           ▼           ▼
   ┌─────────┐ ┌────────┐ ┌──────────┐
   │ search  │ │  API   │ │  batch   │
   │ (Ch 9)  │ │ (Ch 11)│ │ (Ch 12)  │
   └─────────┘ └────────┘ └──────────┘
```

---

## 2. The three model types

```
┌──────────────┬──────────────┬──────────────┬───────────┬──────────┐
│              │ runs where   │ speed        │ cost/1k   │ trained? │
├──────────────┼──────────────┼──────────────┼───────────┼──────────┤
│ VLM          │ Anthropic    │ 1–3 s        │ $2–10     │ no       │
│ Embedder     │ your machine │ ~30 ms       │ ~free     │ no       │
│ Head         │ your machine │ ~5 ms        │ ~free     │ YES      │
└──────────────┴──────────────┴──────────────┴───────────┴──────────┘

   the only column you train is the last one — and it's the cheapest
```

---

## 3. Resize with padding (Ch 3)

```
   1200×1800              149×224            224×224
  ┌──────────┐           ┌──┐              ┌────────┐
  │          │           │  │              │▒▒│  │▒▒│
  │  garment │   ───►    │▓▓│    ───►      │▒▒│▓▓│▒▒│
  │          │           │  │              │▒▒│  │▒▒│
  └──────────┘           └──┘              └────────┘
   aspect 0.667        aspect 0.667        ▒ = padding

  scale = 224/1800 = 0.12444
  new   = (149, 224)
  pad   = 75px total → 37 left, 38 right
```

Center-crop instead would remove 33% of the height — usually the hem, which destroys
`length` labels.

---

## 4. Batching throughput (Ch 4)

```
batch=1   ──────────────────────────────►  ~22 img/s
          ░░█░░█░░█░░█░░█░░█░░█░░█░░█░░█
          GPU idle between images

batch=64  ──────────────────────────────►  ~90 img/s
          ████████████████████████████████
          GPU saturated

          █ compute   ░ idle
```

---

## 5. Split hierarchy (Ch 3)

```
  products (14,205)
        │
        ├─── 70% train ────► fit the model
        ├─── 15% val ──────► ALL decisions: thresholds, early stop, calibration
        └─── 15% test ─────► touched ONCE, at the end

  WRONG: split images        RIGHT: split products
  ┌─────────────────┐        ┌─────────────────┐
  │ p1_front → train│        │ p1 → train      │
  │ p1_back  → test │  ✗     │   p1_front      │  ✓
  │ p1_alt   → train│        │   p1_back       │
  └─────────────────┘        │   p1_alt        │
    model memorizes          └─────────────────┘
    94% (fiction)              79% (real)
```

---

## 6. Softmax and temperature (Ch 6, 8)

```
logits z = [-1.2, 0.4, 2.1, 1.8, -0.7]

T = 1.0                          T = 1.8
sleeveless  0.018 ▏              0.061 ▍
short       0.090 ▋              0.149 █
three_qtr   0.495 ████████       0.384 ██████     ← still argmax
long        0.367 ██████         0.325 █████
unknown     0.030 ▎              0.081 ▌

         sharper                 softer
    argmax UNCHANGED — only confidence moves
```

---

## 7. Reliability diagram (Ch 8)

```
  1.0 │                                    ╱
      │                                 ╱  ·
accu  │                              ╱ ·
racy  │                           ╱·
  0.5 │                        ╱·
      │                     ╱ ·
      │                  ╱·
  0.0 └──────────────────────────────────
      0.0          confidence          1.0

      ╱ = perfect calibration
      · = uncalibrated model (always below → overconfident)
```

---

## 8. Three confidence zones (Ch 8, 10)

```
confidence
   1.0 ┤ ████████████  auto_accept     → write to catalog
       │ ████████████
  0.75 ┼ ────────────  accept_threshold  (fitted per attribute)
       │ ░░░░░░░░░░░░  needs_review    → human queue / VLM
       │ ░░░░░░░░░░░░
  0.40 ┼ ────────────  abstain_threshold
       │ ▒▒▒▒▒▒▒▒▒▒▒▒  abstain         → return unknown, DON'T queue
   0.0 ┤ ▒▒▒▒▒▒▒▒▒▒▒▒

  the bottom zone keeps the review queue high-yield:
  at 0.2 the model knows nothing and the human labels from scratch
```

---

## 9. The cascade (Ch 10)

```
                      ┌─────────────┐
     image ──────────►│ quality gate│──── rejected ──► no charge
                      └──────┬──────┘         (~2%)
                             │
                      ┌──────▼──────┐
                      │   SigLIP    │  30ms, free
                      └──────┬──────┘
                      ┌──────▼──────┐
                      │ heads ×N    │  5ms, free
                      │ + calibrate │
                      └──────┬──────┘
          ┌──────────────────┼──────────────────┐
      conf ≥ accept    between            conf < abstain
          │                  │                  │
          ▼                  ▼                  ▼
   ┌────────────┐    ┌──────────────┐   ┌──────────────┐
   │auto_accept │    │ VLM — ONLY   │   │ unknown      │
   │   ~58%     │    │ these attrs  │   │ not queued   │
   └────────────┘    └──────┬───────┘   │   ~10%       │
                            │            └──────────────┘
                    ┌───────┴────────┐
                agrees            disagrees
                → accept          → review queue
                                      │
                              human correction
                                      │
                                      └──► labels.jsonl ──► retrain
```

---

## 10. Cascade economics (Ch 10)

```
100,000 images

$500.00  ████████████████████████████████████████  pure VLM
$159.75  ████████████▊                             cascade, launch  (−68%)
$ 69.40  █████▌                                    month 6          (−86%)

  the decline comes from human corrections improving the heads,
  which shrinks the share routed to the VLM
```

---

## 11. Job lifecycle (Ch 12)

```
    submit
      ▼
 ┌─────────┐
 │ running │──── chunk of 500 ──► already done? ──yes──► skip (free)
 └────┬────┘            │               │
      │                 │              no
      │                 │               ▼
      │                 │        embed (batched 64)
      │                 │               ▼
      │                 │        cascade per image
      │                 │         ┌─────┴─────┐
      │                 │      success      error
      │                 │         ▼           ▼
      │                 │     results    errors table
      │                 │                (job continues)
      │                 └──────► next chunk
      │
      ├─ spend limit ──► paused_budget
      ├─ crash ────────► resume: skips completed rows
      ▼
 ┌───────────┐
 │ completed │──► export CSV / JSONL / Parquet
 └───────────┘
```

---

## 12. Dynamic batching (Ch 11)

```
serial (10 requests, 45.5ms each)
  r1  ██
  r2    ██
  r3      ██          ...
  r10                              ██
  └──────────────────────────────────┘  mean 250.3 ms

batched (20ms window, then one pass)
  r1..r10  ░░░░████████████
           wait  batched compute
  └────────────────────────┘             mean 131.0 ms   (−48%)
```

---

## 13. Diagnosis decision tree (Ch 14 of course/)

```
Attribute underperforming
        │
        ├─ Know the label ceiling? ────── No ──► measure it (spot-check 50)
        │
        ├─ Looked at 30 errors? ───────── No ──► look at them
        │
        ├─ Cause is labels/taxonomy? ──── Yes ─► fix data, not model
        │
        ├─ Tried crops + more labels? ─── No ──► try those
        │
        ├─ Deeper head helps? ─────────── Yes ─► ship it, done
        │
        ├─ 20k+ verified labels? ──────── No ──► collect more
        │
        ├─ Commercially critical? ─────── No ──► accept + calibrate
        │
        └────────────────────────────────────► fine-tune (last resort)

   most paths exit before the bottom — that is the point
```

---

## 14. Vector search: L2 vs cosine

```
  cos    1.0 ─────────────────► 0.0 ────────────────► -1.0
  L2²    0.0 ─────────────────► 2.0 ────────────────►  4.0
  L2     0.0 ─────────────────► 1.414 ──────────────►  2.0
         identical            unrelated            opposite

  ‖a−b‖² = 2 − 2·cos(a,b)   for normalized vectors
  → monotonic → IDENTICAL RANKINGS

  the choice is decided by normalization, not by modality
```

Operator ↔ opclass must match, or the index is silently ignored:

```
  <=>  cosine    →  vector_cosine_ops
  <->  L2        →  vector_l2_ops
  <#>  inner     →  vector_ip_ops
```

---

## 15. Hybrid search fusion (Ch 9)

```
  query: "floral wrap midi dress"
        │
   ┌────┴────┐
   ▼         ▼
vector    lexical
search    (tsvector)
   │         │
 rank 1..100 rank 1..100
   │         │
   └────┬────┘
        ▼
      RRF:  Σ 1/(60 + rank)
        │
        ▼
    fused ranking

  a doc at rank 3 AND 12  →  0.0298
  a doc at rank 1 only    →  0.0164
  agreement beats a single strong rank
```

---

Back to [Course Index](README.md) · Next: [T — Troubleshooting](T-troubleshooting.md)
