# Image Attribute Extraction — A to Z

A course on building a production catalog-enrichment engine: taking a product photo
and extracting structured, normalized, trustworthy attributes from it.

Written for a working engineer who has not built ML systems before. It assumes you can
read Python and use a terminal. It assumes nothing about machine learning.

The companion product spec is [`../FEATURES.md`](../FEATURES.md). This course teaches the
concepts that spec depends on.

---

## How this course is different

Most ML material teaches you to train a model on a clean dataset and report an accuracy
number. That skill is close to useless in production, because in production:

- Your labels are inconsistent and you don't know it
- Your accuracy number is inflated and you don't know why
- Your model is confidently wrong and you've built a product on top of that confidence

So this course spends as much time on **measurement, calibration, and label quality** as
on models. The lessons are ordered so that you always know how to measure a thing before
you learn to build it.

---

## The path

### Part I — Foundations
| # | Lesson | What you'll understand |
|---|---|---|
| 01 | [The Problem](01-the-problem.md) | Why catalog metadata is broken, why images are the fix |
| 02 | [How Machines See Images](02-how-machines-see.md) | Pixels, tensors, and why raw pixels aren't enough |
| 03 | [Embeddings](03-embeddings.md) | The single most important concept in the course |
| 04 | [The Three Model Types](04-model-types.md) | VLMs, embedders, classifier heads — and the cascade |

### Part II — Data
| # | Lesson | What you'll understand |
|---|---|---|
| 05 | [Taxonomy Design](05-taxonomy.md) | Why this comes first, and how ambiguity poisons everything |
| 06 | [Labels and Label Quality](06-labels.md) | The hidden cause of most "model problems" |
| 07 | [Splitting Data Correctly](07-splits.md) | The mistake that inflates every number you'll report |

### Part III — Measurement
| # | Lesson | What you'll understand |
|---|---|---|
| 08 | [Metrics That Tell the Truth](08-metrics.md) | Precision, recall, F1, and why accuracy lies |
| 09 | [The Confusion Matrix](09-confusion-matrix.md) | How to find out *what* your model gets wrong |
| 10 | [Calibration](10-calibration.md) | Making confidence scores mean something |

### Part IV — Building
| # | Lesson | What you'll understand |
|---|---|---|
| 11 | [The VLM Labeler](11-vlm-labeler.md) | Schema-constrained extraction at scale |
| 12 | [The Embedding Pipeline](12-embedding-pipeline.md) | Embedding 44k images on a laptop |
| 13 | [Training Classifier Heads](13-training-heads.md) | Your first trained model, in under a minute |
| 14 | [Diagnosing a Weak Attribute](14-diagnosis.md) | The most valuable debugging skill in ML |

### Part V — Fine-Tuning
| # | Lesson | What you'll understand |
|---|---|---|
| 15 | [When to Fine-Tune (and When Not To)](15-when-to-finetune.md) | Usually: not yet |
| 16 | [How Fine-Tuning Works](16-finetuning.md) | Unfreezing, learning rates, forgetting |
| 17 | [LoRA and Efficient Tuning](17-lora.md) | Fine-tuning without the hardware |

### Part VI — Production
| # | Lesson | What you'll understand |
|---|---|---|
| 18 | [The Cascade](18-cascade.md) | How the economics improve over time |
| 19 | [Serving and Scale](19-serving.md) | Batching, devices, when to rent a GPU |
| 20 | [The Human Loop](20-human-loop.md) | Review queues and the data flywheel |

### Appendices
- [A — Glossary](A-glossary.md)
- [B — Environment Setup](B-setup.md)
- [C — Further Reading](C-reading.md)

---

## How to use it

**Read Part I and II before writing code.** They're short and they prevent the two
structural mistakes that are expensive to undo later — a bad taxonomy and a bad split.

**Read Part III before you believe any number.** Every lesson after this point assumes
you can tell a real result from a flattering one.

**Parts IV onward are build-alongside.** Read the lesson, write the code, look at the
output, then read the next one.

Each lesson ends with **Check yourself** — questions to verify you actually got it. If you
can't answer them, reread rather than pushing forward; the lessons compound.

---

## A note on honesty

The hardest part of ML is not the math. It is resisting the pull toward numbers that
flatter you. Every shortcut in this field — splitting data wrong, tuning on your test set,
reporting aggregate accuracy, trusting uncalibrated confidence — makes your results look
better and your product work worse.

This course will repeatedly tell you to do the slower, less flattering thing. That advice
is the most valuable content here.
