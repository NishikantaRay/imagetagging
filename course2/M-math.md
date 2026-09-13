# M — The Mathematics

*Appendix* — every formula in this course, worked on numbers.

---

## 1. L2 norm and normalization

```
  ‖v‖  =  √(v₁² + v₂² + ... + vₙ²)              v̂  =  v / ‖v‖
```

```
v      = [3, 4, 12]
‖v‖    = √(9 + 16 + 144) = √169 = 13
v̂      = [0.2308, 0.3077, 0.9231]

verify: √(0.0533 + 0.0947 + 0.8521) = √1.0001 = 1.0  ✓
```

**Used in:** [Ch 1](01-setup.md), [Ch 4](04-embedder.md). Every vector in the system has
length 1.

---

## 2. Cosine similarity

```
                a · b            Σ aᵢbᵢ
  cos(a,b) = ─────────  =  ────────────────────
              ‖a‖ ‖b‖       √(Σaᵢ²)·√(Σbᵢ²)
```

```
a = [1, 2, 2]     b = [2, 3, 1]

a·b = 2 + 6 + 2 = 10
‖a‖ = √9  = 3
‖b‖ = √14 = 3.7417

cos = 10 / (3 × 3.7417) = 0.8909
```

Normalized first:

```
â = [0.3333, 0.6667, 0.6667]
b̂ = [0.5345, 0.8018, 0.2673]
â·b̂ = 0.1782 + 0.5345 + 0.1782 = 0.8909      ← identical
```

**On normalized vectors, cosine similarity is the dot product.** No division at query time.

**Used in:** [Ch 4](04-embedder.md), [Ch 9](09-search.md).

---

## 3. L2 distance ↔ cosine equivalence

```
  ‖a − b‖²  =  ‖a‖² + ‖b‖² − 2(a·b)
            =  2 − 2·cos(a,b)          (when ‖a‖ = ‖b‖ = 1)
```

```
cos    = 0.8909
‖a−b‖² = 2 − 1.7818 = 0.2182
‖a−b‖  = 0.4671

direct: a−b = [-0.2012, -0.1351, 0.3994]
        √(0.0405 + 0.0183 + 0.1595) = 0.4672  ✓
```

As cosine rises, L2 falls — **monotonically, so identical rankings.** "L2 vs cosine" is
decided by normalization, not by modality.

**Used in:** [Ch 9](09-search.md).

---

## 4. Softmax

```
              exp(zᵢ)
  pᵢ  =  ───────────────
          Σⱼ exp(zⱼ)
```

```
z      = [-1.2,   0.4,   2.1,   1.8,  -0.7 ]
exp(z) = [0.3012, 1.4918, 8.1662, 6.0496, 0.4966]
sum    =  16.5054
p      = [0.0182, 0.0904, 0.4948, 0.3665, 0.0301]

sum p  = 1.0000  ✓
```

**Numerical stability:** subtract the max before exponentiating. `exp(1000)` overflows;
`exp(1000 − 1000) = 1`. Mathematically identical, since the constant cancels.

**Used in:** [Ch 6](06-heads.md), [Ch 8](08-calibration-code.md).

---

## 5. Cross-entropy loss

```
  L  =  −log(p_true)
```

```
p_true = 0.4948  →  L = 0.7037

p_true = 0.99  →  L = 0.0101     confident, right
p_true = 0.50  →  L = 0.6931     uncertain
p_true = 0.10  →  L = 2.3026     confident, wrong
p_true = 0.01  →  L = 4.6052     very confident, wrong
```

The asymmetry — confident mistakes cost far more than uncertain ones — is what pushes the
model toward honest probabilities.

**Used in:** [Ch 6](06-heads.md).

---

## 6. Balanced class weights

```
             n
  wᵢ  =  ────────
          k · nᵢ
```

`n` total examples, `k` classes, `nᵢ` in class i.

```
n = 3000, k = 6

solid   1812  →  3000/(6×1812) = 0.276
stripe   412  →  3000/(6× 412) = 1.214
floral   388  →  3000/(6× 388) = 1.289
check    231  →  3000/(6× 231) = 2.165
graphic  104  →  3000/(6× 104) = 4.808
unknown   53  →  3000/(6×  53) = 9.434

ratio unknown:solid = 34.2×
```

**Used in:** [Ch 6](06-heads.md).

---

## 7. Precision, recall, F1

```
  P = TP/(TP+FP)      R = TP/(TP+FN)      F1 = 2PR/(P+R)
```

```
TP=37, FP=5, FN=7

P  = 37/42 = 0.8810
R  = 37/44 = 0.8409
F1 = 2(0.8810)(0.8409)/(0.8810+0.8409) = 1.4817/1.7219 = 0.8605
```

Why harmonic, not arithmetic:

```
P=1.00, R=0.02
  arithmetic: 0.510    ← flattering
  harmonic:   0.039    ← honest
```

**Used in:** [Ch 7](07-eval.md).

---

## 8. Macro vs weighted average

```
  macro    = (1/k) Σ F1ᵢ
  weighted = Σ (F1ᵢ · nᵢ) / Σ nᵢ
```

```
value        F1     support
crew       0.925      71
v_neck     0.860      44
scoop      0.661      23
collared   0.950      31
turtleneck 0.858      11
unknown    0.716      20
                     ───
                     200

macro    = (0.925+0.860+0.661+0.950+0.858+0.716)/6 = 0.8283
weighted = (65.68+37.84+15.20+29.45+9.44+14.32)/200 = 0.8597
```

Weighted is higher because common, easy classes dominate. **Macro is the honest headline.**

**Used in:** [Ch 7](07-eval.md).

---

## 9. Temperature scaling

```
  p  =  softmax(z / T)
```

```
z       = [-1.2,  0.4,  2.1,  1.8, -0.7]
z / 1.8 = [-0.667, 0.222, 1.167, 1.000, -0.389]
exp     = [0.5133, 1.2488, 3.2117, 2.7183, 0.6777]
sum     = 8.3698
p       = [0.0613, 0.1492, 0.3837, 0.3248, 0.0810]

           T=1.0    T=1.8
top conf   0.4948   0.3837     ← softened
argmax     idx 2    idx 2      ← UNCHANGED
```

**Why argmax never changes:** dividing all logits by the same positive `T` preserves their
order; softmax is monotonic in its input. Therefore accuracy, precision, recall and the
confusion matrix are all invariant. **Calibration cannot hurt.**

**Used in:** [Ch 8](08-calibration-code.md).

---

## 10. Negative log-likelihood (fitting T)

```
  NLL(T) = −(1/n) Σ log softmax(zᵢ/T)[yᵢ]
```

```
T = 0.5  →  1.412
T = 1.0  →  0.883
T = 1.5  →  0.791
T = 1.8  →  0.776   ← minimum
T = 2.5  →  0.804
T = 4.0  →  0.918
```

One parameter, fit by scalar minimization on validation. Cannot meaningfully overfit.

**Used in:** [Ch 8](08-calibration-code.md).

---

## 11. Expected Calibration Error

```
         M   |Bₘ|
  ECE =  Σ  ────── · |acc(Bₘ) − conf(Bₘ)|
        m=1    n
```

```
bucket     n     conf     acc     gap    contribution
0.5–0.6   82    0.554   0.512   0.042      0.00344
0.6–0.7  121    0.651   0.579   0.072      0.00871
0.7–0.8  198    0.749   0.662   0.087      0.01723
0.8–0.9  294    0.853   0.731   0.122      0.03587
0.9–1.0  305    0.951   0.824   0.127      0.03874
                                          ────────
                                 ECE  =    0.1040
```

< 0.05 good · 0.05–0.15 usable · > 0.15 thresholds are meaningless.

**Used in:** [Ch 8](08-calibration-code.md).

---

## 12. Reciprocal Rank Fusion

```
                  1
  RRF(d) =  Σ  ────────
           lists k + rank
```

```
k = 60

ranked 3rd (vector) and 12th (lexical):
  1/63 + 1/72 = 0.015873 + 0.013889 = 0.029762

ranked 1st (vector only):
  1/61 + 0 = 0.016393

→ the doc in BOTH lists wins
```

`k = 60` damps top ranks so no single list dominates. With `k = 0`, rank 1 scores 1.0 and
rank 2 scores 0.5 — a cliff.

**Used in:** [Ch 9](09-search.md).

---

## 13. Cascade cost

**Per-image routing** (wrong — routes if *any* attribute is uncertain):

```
P(no VLM) = Π (1 − rᵢ)
          = (1−0.281)(1−0.308)(1−0.166)(1−0.523)
          = 0.719 × 0.692 × 0.834 × 0.477
          = 0.1979

P(VLM) = 0.8021        → 80% of images routed
```

**Per-attribute routing** (right):

```
mean attrs needing VLM = 0.281+0.308+0.166+0.523 = 1.278 of 4
cost ratio             = 1.278/4 = 0.3195

100,000 × $0.005 × 0.3195 = $159.75   vs $500 pure VLM
```

**Used in:** [Ch 10](10-cascade-code.md).

---

## 14. Dynamic batching latency

Serial, n requests at `t` ms each:

```
  mean = t · (n+1)/2
```

```
n=10, t=45.5ms:  45.5 × 5.5 = 250.3 ms
```

Batched, wait `w` then process n at amortized `t_b`:

```
  mean = w + n·t_b
```

```
w=20ms, n=10, t_b=11.1ms:  20 + 111 = 131.0 ms       48% lower
```

**Used in:** [Ch 11](11-api.md).

---

## 15. Idempotency savings

```
  waste = completed_before_crash    (without idempotency)
  waste = 0                         (with)
```

```
400,000 images, crash at 70%

without: 280,000 + 400,000 = 680,000     (280,000 wasted)
with:    280,000 + 120,000 = 400,000     (0 wasted)

cost of waste = 280,000 × 1.28 × $0.0015 = $537.60
```

**Used in:** [Ch 12](12-batch.md).

---

## Quick reference

| Quantity | Formula | Good value |
|---|---|---|
| Norm | `√Σvᵢ²` | 1.0 after normalization |
| Cosine | `a·b` (normalized) | 0.9+ duplicates, 0.6–0.8 similar |
| Softmax | `exp(zᵢ)/Σexp(zⱼ)` | sums to 1.0 |
| Cross-entropy | `−log(p_true)` | < 0.7 |
| F1 | `2PR/(P+R)` | > 0.80 macro |
| ECE | `Σ(|Bₘ|/n)·|acc−conf|` | < 0.05 |
| Temperature | argmin NLL | 1.0–3.0 typical |
| RRF | `Σ 1/(60+rank)` | — |

---

Back to [Course Index](README.md) · Next: [D — Diagrams](D-diagrams.md)
