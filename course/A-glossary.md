# A — Glossary

*Appendix*

Terms as used in this course, with the lesson that covers them.

---

**Abstain** — Returning `unknown` rather than a low-confidence guess. Core design principle
here: a wrong attribute is worse than a missing one. *(01, 10)*

**Active learning** — Choosing which examples to label based on how informative they are,
usually by picking the most uncertain. *(20)*

**Augmentation** — Synthetic training variety via transforms (crop, flip, jitter). Must
preserve the label or it generates noise. *(16)*

**Backbone** — The pretrained vision model producing embeddings. SigLIP here. *(03)*

**Batch (inference)** — Processing N images in one forward pass. The single biggest
throughput lever. *(02, 19)*

**Batch API** — Anthropic's asynchronous endpoint, ~50% cheaper. Right for labeling. *(11)*

**Calibration** — The property that confidence matches accuracy: predictions at 0.9 are
correct 90% of the time. *(10)*

**Cardinality** — Whether an attribute takes one value (`neckline`) or several
(`detailing`). Determines softmax vs sigmoid. *(05)*

**Cascade** — Cheap models first, expensive models only for hard cases. The production
architecture. *(04, 18)*

**Catastrophic forgetting** — Fine-tuning on a narrow task degrades general capability.
Caught by evaluating all attributes, not just the target. *(16)*

**Class imbalance** — Some values far more common than others. Makes accuracy misleading and
collapses models onto the majority class. *(06, 08, 13)*

**Class weights** — Weighting the loss inversely to class frequency. One-line fix for
imbalance. *(13)*

**Confusion matrix** — Truth (rows) vs predictions (columns). Shows *what* is wrong, not
just how much. *(09)*

**Cosine similarity** — Angle-based similarity between vectors. The standard embedding
comparison. *(03)*

**Coverage at threshold** — Fraction of a catalog auto-fillable at a stated precision. The
metric you sell. *(08, 10)*

**Discriminative learning rates** — Different LRs for backbone and head, since they're at
different stages. *(16)*

**ECE (Expected Calibration Error)** — Average gap between confidence and accuracy. Below
0.05 is good. *(10)*

**Early stopping** — Halting when validation loss rises. Primary regularization for heads.
*(13)*

**Embedding** — A vector (768 numbers) representing an image's meaning rather than its
pixels. The foundation of everything here. *(03)*

**F1** — Harmonic mean of precision and recall. Good for comparing models, wrong for
deployment decisions. *(08)*

**Fine-tuning** — Updating backbone weights on your data. Usually not the right first move.
*(15, 16)*

**Frozen** — Running a model without updating its weights. The default. *(03, 15)*

**Head** — A small classifier (often linear) mapping an embedding to one attribute's values.
The only model you train. *(04, 13)*

**Idempotent** — Reprocessing produces no duplicate work. Essential for resumable batch jobs.
*(19)*

**Inter-annotator agreement** — How often reviewers agree. Your noise floor; no model beats
it. Measured with Cohen's kappa. *(20)*

**Isotonic regression** — Flexible monotonic calibration. More powerful than temperature
scaling, needs more data. *(10)*

**Label** — The correct answer for one image and attribute. *(06)*

**Leakage** — Test-set information reaching the model during training. Inflates every metric,
fails silently. *(07)*

**Lab color space** — Perceptually uniform color space. Correct for color-family binning;
RGB is not. *(05)*

**Logits** — Raw pre-softmax model outputs. Needed for temperature scaling. *(13)*

**LoRA** — Low-Rank Adaptation. Fine-tuning via small added matrices, ~1% of parameters.
*(17)*

**Macro average** — Metric averaged with equal weight per class. Exposes failures on rare
values. Your primary metric. *(08)*

**Micro average** — Metric pooled across all predictions. Dominated by frequent classes.
Rarely useful here. *(08)*

**MPS** — Metal Performance Shaders, PyTorch's Apple Silicon GPU backend. *(12)*

**Multi-label** — An attribute taking several values simultaneously. Sigmoid per value, not
softmax. *(08, 13)*

**Multi-task training** — One backbone, many heads, summed loss. Structurally resists
forgetting. *(16)*

**Noise floor** — Maximum achievable accuracy given label inconsistency. Measure it before
optimizing. *(06, 14, 20)*

**Normalization (image)** — Rescaling pixel values to the model's expected range. Wrong
constants are a silent bug. *(02)*

**Normalization (taxonomy)** — Mapping messy values onto canonical ids. Half the product's
value. *(01, 05)*

**pgvector** — Postgres extension for vector storage and nearest-neighbor search. Preferred
over a separate vector DB. *(03, 12)*

**Precision** — Of things you labeled X, what fraction were X. Matters more than recall
here. *(08)*

**Provenance** — Recording where each value came from (`classifier`, `vlm`, `human`). *(13,
18)*

**Recall** — Of things that were X, what fraction you found. *(08)*

**Reliability diagram** — Confidence vs accuracy plot. Visual calibration check. *(10)*

**SigLIP** — Google's image-text model. Better than CLIP at comparable size. Default
backbone. *(03)*

**Softmax** — Converts logits to probabilities summing to 1. For single-valued attributes.
*(10, 13)*

**Stratified sampling** — Sampling to preserve or balance class representation. *(06, 07,
11)*

**Taxonomy** — Your attributes, their allowed values, and their written definitions.
Versioned. *(05)*

**Temperature scaling** — Dividing logits by a learned scalar to calibrate. One parameter,
never changes predictions, can't hurt. *(10)*

**Test set** — Touched once, at the end. Never used for decisions. *(07)*

**Validation set** — Used for all decisions: model choice, thresholds, early stopping,
calibration. *(07)*

**ViT (Vision Transformer)** — Image as patches with attention. Current standard backbone
architecture. *(02)*

**VLM (Vision-Language Model)** — Takes images and text, answers in text. Claude, GPT-4o.
Your labeler and fallback. *(04, 11)*

**Zero-shot classification** — Classifying by comparing image embeddings to text-prompt
embeddings. No training data. Your free baseline. *(13)*

---

Previous: [20 — The Human Loop](20-human-loop.md) · Next: [B — Environment Setup](B-setup.md)
