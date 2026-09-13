# Building It — End to End, With Code

A build-along companion to [`../course/`](../course/). Where that course teaches concepts,
this one writes the system: every chapter produces a file that runs, with the mathematics
worked out on real numbers and diagrams for anything with moving parts.

By the end you have a working catalog enrichment engine — taxonomy, labeler, embeddings,
classifiers, calibration, search, API — built in order, each piece verified before the next.

---

## The relationship between the two courses

| | `course/` | `course2/` (this one) |
|---|---|---|
| Teaches | Why | How |
| Output | Understanding | `src/` that runs |
| Math | Named and explained | Worked step by step on numbers |
| Code | Illustrative snippets | Complete, runnable files |

They interleave. Each chapter here names the lesson it implements. Read the lesson for the
reasoning, then build here.

If you only do one: do this one, and read the linked lesson when a chapter says something
you want justified.

---

## What you build

```
                 ┌──────────────────────────────────────────┐
                 │  taxonomy.yaml   (Ch 2)                  │
                 │  the schema everything else derives from │
                 └───────────────┬──────────────────────────┘
                                 │
        ┌────────────────────────┼────────────────────────┐
        ▼                        ▼                        ▼
┌───────────────┐       ┌────────────────┐       ┌────────────────┐
│ VLM labeler   │       │ embedder       │       │ eval harness   │
│   (Ch 5)      │       │   (Ch 4)       │       │   (Ch 7)       │
└───────┬───────┘       └───────┬────────┘       └───────┬────────┘
        │  labels               │  vectors               │  metrics
        └───────────┬───────────┘                        │
                    ▼                                    │
            ┌────────────────┐                           │
            │ classifier     │◄──────────────────────────┘
            │ heads (Ch 6)   │
            └───────┬────────┘
                    │
                    ▼
            ┌────────────────┐      ┌────────────────┐
            │ calibration    │─────►│ cascade (Ch 10)│
            │   (Ch 8)       │      └───────┬────────┘
            └────────────────┘              │
                    ┌──────────────┬────────┴───────┐
                    ▼              ▼                ▼
            ┌─────────────┐ ┌────────────┐ ┌──────────────┐
            │ search      │ │ API        │ │ batch        │
            │  (Ch 9)     │ │  (Ch 11)   │ │  (Ch 12)     │
            └─────────────┘ └────────────┘ └──────────────┘
```

---

## Chapters

### Part A — Setup and Schema
| # | Chapter | You end with |
|---|---|---|
| 01 | [Project Setup](01-setup.md) | A working environment, verified |
| 02 | [The Taxonomy in Code](02-taxonomy-code.md) | `taxonomy.yaml` + loader + validator |
| 03 | [Loading and Preparing Images](03-images.md) | `images.py` — dataset scan, preprocessing |

### Part B — The Core Pipeline
| # | Chapter | You end with |
|---|---|---|
| 04 | [The Embedder](04-embedder.md) | `embed.py` — 44k vectors cached |
| 05 | [The VLM Labeler](05-labeler.md) | `labeler.py` — schema-constrained labels |
| 06 | [Training Heads](06-heads.md) | `train.py` — trained classifiers |
| 07 | [The Eval Harness](07-eval.md) | `evaluate.py` — metrics, matrices, plots |

### Part C — Making It Trustworthy
| # | Chapter | You end with |
|---|---|---|
| 08 | [Calibration in Code](08-calibration-code.md) | `calibrate.py` — temperature + thresholds |
| 09 | [Vector Search](09-search.md) | `search.py` — pgvector, hybrid, filtered |
| 10 | [The Cascade](10-cascade-code.md) | `cascade.py` — routing, abstention |

### Part D — Shipping
| # | Chapter | You end with |
|---|---|---|
| 11 | [The API](11-api.md) | `api.py` — FastAPI, batching |
| 12 | [Batch Jobs](12-batch.md) | `batch.py` — resumable, idempotent |
| 13 | [Putting It Together](13-together.md) | A full run, end to end |

### Appendices
- [M — The Mathematics](M-math.md) — every formula, derived and worked
- [D — Diagram Reference](D-diagrams.md) — all diagrams in one place
- [T — Troubleshooting](T-troubleshooting.md) — symptom → cause → fix

---

## How each chapter is shaped

**1. What we're building** — the goal, in a sentence, and where it fits the diagram.

**2. The math** — worked on actual numbers. Not `softmax(z)` but:

```
z        = [2.1, 0.4, -1.3]
exp(z)   = [8.166, 1.492, 0.273]
sum      = 9.931
softmax  = [0.822, 0.150, 0.027]        sums to 1.000 ✓
```

**3. The code** — a complete file, not a fragment. Copy it, run it.

**4. Run it** — the exact command and the output you should see.

**5. Verify** — an assertion or check that proves it worked. Never move on without it.

**6. What broke** — the failures that actually happen here, and their fixes.

---

## Conventions

**Every file is runnable standalone.** `python src/embed.py --help` works. No hidden state.

**Every chapter ends verified.** If the check fails, the chapter tells you what to look at.

**Vectors are L2-normalized at write time.** Always. Cosine becomes a dot product, and
[Chapter 9](09-search.md) explains why this decision propagates everywhere.

**Nothing is hardcoded that belongs in the taxonomy.** If you find a literal attribute name
in `src/`, it's a bug.

---

## Before you start

You need [Chapter 1](01-setup.md) done and about 2,000 product images. Everything else is
built here.

You do **not** need a GPU, a cloud account, Kubernetes, or a vector database. An M4 with
16GB runs all of this.

---

Start: [01 — Project Setup](01-setup.md)
