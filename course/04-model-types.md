# 04 — The Three Model Types

*Part I — Foundations*

---

Three kinds of model appear in this system. They have different costs, different speeds,
and different data requirements. Understanding how they fit together is understanding the
product.

## 1. The VLM (Vision-Language Model)

**What it is:** a model that takes images and text together and answers in text. Claude,
GPT-4o, Gemini. You send a photo and a question; you get a written answer.

**How you use it:** send a product image plus a schema, get structured attributes back.

```
[image] + "Extract neckline, sleeve_length, pattern.
           Use only these values: [...]"
                    │
                    ▼
{"neckline": "v_neck", "sleeve_length": "three_quarter", "pattern": "floral"}
```

**Strengths.** No training. No labeled data. Works on the first image you try, on any
taxonomy you invent, including one you change tomorrow. Strong on semantic judgment —
`occasion`, `style`, anything requiring world knowledge rather than pure perception.

**Weaknesses.** ~$2–10 per 1,000 images and that never drops. 1–3 seconds each. And it's a
rented capability — a competitor can call the same API.

**Its real role:** bootstrapping. The VLM labels a few thousand images cheaply, and those
labels train the fast models that serve production. It stays on afterward as the fallback
for low-confidence cases.

## 2. The Embedding Model

**What it is:** SigLIP or CLIP, from Lesson 3. Image in, vector out.

**How you use it:** run every image through it once, cache the vector.

**Strengths.** ~30ms on your laptop. Free after download. One forward pass serves every
attribute you'll ever add. Also gives you duplicate detection, visual search, and
consistency auditing at no extra cost.

**Weaknesses.** The output isn't an answer — it's a representation. On its own it tells
you nothing about neckline. Something has to read it.

**Its real role:** the substrate. Everything fast is built on cached embeddings.

## 3. The Classifier Head

**What it is:** a very small model — logistic regression, or a 2-layer MLP — that takes an
embedding and outputs a probability distribution over one attribute's values.

```
[768 numbers]  ──►  head  ──►  {v_neck: 0.94, crew: 0.03, scoop: 0.02, ...}
```

**How you use it:** one head per attribute. Ten attributes, ten heads. Each has maybe
50k parameters — trivially small. Training takes **under a minute on CPU**.

**Strengths.** ~5ms. Free to run. Free to retrain. Calibratable, so its confidence scores
can be made to mean something.

**Weaknesses.** Needs labeled data — which is exactly what the VLM produces. Bounded by
what the embedding captured; can't recover detail the backbone averaged away.

**Its real role:** production. This is what actually serves traffic.

---

## The comparison

| | VLM | Embedder | Head |
|---|---|---|---|
| Runs where | Anthropic's API | Your machine | Your machine |
| Speed | 1–3 s | ~30 ms | ~5 ms |
| Cost per 1k images | $2–10 | ~free | ~free |
| Needs labels? | No | No | **Yes** |
| You train it? | No | No | **Yes** |
| New taxonomy | Change the prompt | Unaffected | Retrain (1 min) |

Read the bottom two rows carefully. **The only model you ever train is the third
column** — and it's the cheapest one to train.

---

## The cascade

Here's how they compose. This is the architecture, and it's why the economics work.

```
                    ┌─────────────────────┐
   New image ──────►│  SigLIP (frozen)    │  ~30ms
                    │  → embedding        │
                    └──────────┬──────────┘
                               │
                    ┌──────────▼──────────┐
                    │  Classifier heads   │  ~5ms
                    │  → attrs + conf     │
                    └──────────┬──────────┘
                               │
                   ┌───────────┴───────────┐
                   │                       │
            confidence high          confidence low
                   │                       │
                   ▼                       ▼
            ┌──────────────┐        ┌─────────────┐
            │ auto-accept  │        │  VLM        │  1–3s, costs money
            │  ~85%        │        │  ~15%       │
            └──────────────┘        └──────┬──────┘
                                           │
                                    still unclear?
                                           ▼
                                    ┌─────────────┐
                                    │ human review│
                                    └──────┬──────┘
                                           │
                                           ▼
                                   new training labels
                                           │
                                           └──► retrain heads
```

## Why this shape matters commercially

**The flywheel.** Every human correction becomes a training label. The heads improve. More
traffic clears the confidence threshold. Less routes to the VLM. **Your cost per image
falls over time and your accuracy rises.**

A competitor who wraps a VLM directly has flat costs forever and no accumulating asset.
You have a compounding one — and the labeled dataset you build is the actual moat, not
the code.

**The bootstrap is cheap.** You don't need labeled data to start. The VLM creates it.
That breaks the usual ML chicken-and-egg problem, and it's why this is buildable solo.

**Each layer is independently replaceable.** Better backbone next year? Re-embed and
retrain heads in an afternoon — labels are unaffected. Better VLM? Change one string.
Different customer taxonomy? Retrain heads on remapped labels. Nothing is load-bearing
in a way that traps you.

## Do it in this order

1. **VLM only.** Slow and costly, but end-to-end working in a day. You learn your real
   accuracy ceiling immediately.
2. **Add embeddings + zero-shot.** No training yet — just compare image vectors to text
   prompts. A free baseline that tells you which attributes are easy.
3. **Add trained heads.** Now you have VLM labels. Train, measure against your hand-labeled
   eval set, compare to zero-shot.
4. **Add routing.** Threshold on calibrated confidence, route the rest to the VLM.
5. **Add the human loop.** Corrections feed back. The flywheel starts turning.

Each step is independently useful and independently measurable. You never have a long
stretch where nothing works.

## A warning about step 1

It is genuinely tempting to stop after step 1. VLM-only works, and it works on day one.

Don't. VLM-only is a demo, not a business: the margins are permanently thin, the latency
rules out large batch work, and there's no defensibility. The steps after it are what turn
a wrapper into a product.

But equally — **don't skip step 1 to build steps 2–4 first.** You need the VLM to generate
labels before you can train anything. The order isn't arbitrary.

---

## Check yourself

1. Why can't you start with classifier heads?
2. A customer's catalog needs a new attribute, `hemline_style`. Walk through what you'd do.
   Which of the three models needs retraining?
3. Why does blended cost per image *fall* over time in this architecture, when a pure VLM
   wrapper's cost stays flat?
4. Which model type produces the training data for which other model type?
5. Your backbone gets replaced with a better one. What has to be redone, and what survives?

---

Previous: [03 — Embeddings](03-embeddings.md) · Next: [05 — Taxonomy Design](05-taxonomy.md)

*End of Part I — Foundations.*
