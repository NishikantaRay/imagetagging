# 03 — Embeddings

*Part I — Foundations*

**This is the most important lesson in the course.** If you understand embeddings, the
rest is mechanics. If you don't, nothing later will quite make sense.

---

## The idea

An embedding is a list of numbers — typically 512, 768, or 1024 of them — that represents
the *meaning* of an image rather than its pixels.

```
product_photo.jpg  ──►  [0.031, -0.114, 0.287, ..., 0.052]   # 768 numbers
```

The transformation is done by a pretrained model (SigLIP, CLIP) that has already seen
billions of images. You don't train it. You download it and run images through it.

## What makes it useful

The defining property: **similar images produce nearby vectors.**

Two photos of the same floral midi dress from slightly different angles land very close
together. A floral midi dress and a striped mini dress land far apart. A floral midi dress
and a *different* floral midi dress land moderately close — closer than the striped one,
further than the same dress.

This is what raw pixels completely fail to do. Pixel distance is dominated by background
color and object position. Embedding distance tracks something much closer to what you'd
mean by "similar garment."

The space has structure. Directions in it correspond roughly to concepts — there is,
loosely, a "sleeve length" direction and a "how formal" direction. Nobody designed these.
They emerged from training on billions of image-text pairs, and they're exactly the
structure your classifiers will exploit.

## Measuring distance

Embeddings are compared with **cosine similarity** — the cosine of the angle between the
two vectors.

```
cosine_similarity(a, b) = dot(a, b) / (norm(a) * norm(b))
```

It ranges from -1 (opposite) through 0 (unrelated) to 1 (identical direction). For image
embeddings you'll typically see 0.9+ for near-duplicates, 0.6–0.8 for genuinely similar
products, and 0.2–0.4 for unrelated ones.

**Why cosine rather than straight-line distance:** cosine cares only about direction, not
magnitude. Vector magnitude tends to encode things like image contrast and brightness —
which you want to ignore. Direction encodes content — which you want to compare.

A common convenience: normalize every vector to length 1 when you store it. Then cosine
similarity is just a dot product, which is very fast, and you can compare millions of
vectors in milliseconds.

## Why this solves your data problem

Here's the part that makes the whole product viable.

SigLIP was trained on billions of image-text pairs scraped from the web. Among those were
enormous numbers of clothing photos with captions like "black v-neck cotton tee" and
"floral wrap midi dress." In learning to match images with their captions, **the model
necessarily learned what a v-neck looks like.** And a wrap dress. And a floral pattern.
And a relaxed fit.

That knowledge is sitting in the embedding, already. When you look at a 768-number vector,
the information "this garment has a v-neck" is in there — encoded across some combination
of those dimensions.

So you don't need to teach a model what a v-neck is. **You only need to teach it which
dimensions of the embedding correspond to your taxonomy's `neckline` field.**

That is a dramatically smaller problem. Teaching from scratch needs millions of labeled
examples. Reading out what's already encoded needs maybe 100–500 examples per attribute
value. This is the entire reason a solo developer can build this.

## Frozen backbones

The model producing embeddings is the **backbone**. Running it without changing its
weights is using it **frozen**.

Frozen is your default, and it's not a compromise:

- **Compute once, reuse forever.** Embed 44k images once (~30 min on an M4), cache the
  vectors to disk. Every experiment after that reads from cache. Trying a new classifier
  takes *seconds*, not a GPU run.
- **Nothing to break.** You can't overfit or corrupt a model you aren't updating.
- **Tiny data requirements.** All the heavy learning already happened.
- **One embedding, many attributes.** The same vector feeds your neckline classifier, your
  pattern classifier, your fit classifier — a dozen attributes off one forward pass.

That last point is worth dwelling on. The expensive step happens once per image. Every
attribute you add afterward is nearly free.

## What embeddings give you for free

Because you're computing them anyway:

**Duplicate detection.** Cosine similarity above ~0.98 means near-identical images. Real
catalogs are full of these and customers don't know it.

**Visual search.** "More like this" is a nearest-neighbor lookup. No extra model.

**Consistency auditing.** Find products whose *stored* attributes disagree with their
visually nearest neighbors. This surfaces existing data errors — a genuinely compelling
demo, because it finds mistakes the customer didn't know they had.

**Outlier detection.** Images far from every cluster are usually size charts, packaging,
or corrupted files. This feeds the quality gating in `FEATURES.md` §2.4.

Four features, zero additional inference cost.

## Choosing a backbone

| Model | Dim | Notes |
|---|---|---|
| **SigLIP-base** | 768 | Best default. Better than CLIP at similar size |
| SigLIP-large | 1024 | Better on fine detail, ~3× slower, more memory |
| CLIP ViT-B/32 | 512 | Older, faster, weaker. Fine for prototyping |
| DINOv2 | 768 | Self-supervised, excellent for pure visual similarity |

Start with SigLIP-base. On 16GB it's comfortable; large will be tight.

A subtlety: CLIP and SigLIP embed images *and text* into the **same space**, which means
you can compare an image vector to the vector of the phrase "a photo of a v-neck top."
That's zero-shot classification — attribute prediction with no training data at all. It's
a great first baseline and we'll use it in Lesson 13.

DINOv2 has no text tower, so no zero-shot — but often better pure-visual similarity.

## The ceiling, stated honestly

Frozen embeddings have limits, and you should expect them rather than be surprised.

A single vector summarizes the *whole image*. Fine-grained detail in a small region gets
partially averaged away. So:

- **Global attributes work well** — color family, pattern, overall silhouette, formality
- **Localized fine detail is harder** — three-quarter vs long sleeve, slim vs regular fit,
  specific collar styles

When an attribute stalls, the fixes in order of cost are: crop to the relevant region and
embed *that*; use a higher-resolution backbone; and only as a last resort, unfreeze and
fine-tune. Lesson 14 covers diagnosing which you need, and Part V covers the last one.

But measure first. Most stalls turn out to be label problems, not model limits.

## Storing them

768 floats × 4 bytes = ~3KB per image. 44k images ≈ 130MB. Fits in memory, trivially.

At development scale: a single `.npy` file plus a parallel list of ids. Nothing fancier is
warranted.

At production scale: **pgvector** — a Postgres extension that stores vectors and does
nearest-neighbor search in SQL. It's the right choice because you already need Postgres for
jobs and results, so it's zero additional operational surface.

You do not need a dedicated vector database. Qdrant and Pinecone are good products solving
a problem you will not have for a long time.

---

## Check yourself

1. In one sentence: why does using a pretrained embedding reduce your labeled-data
   requirement from millions to hundreds?
2. Why cosine similarity rather than Euclidean distance?
3. You want to add a new attribute, `closure_type`, to a system that already extracts eight
   attributes. What's the expensive part — and is it expensive?
4. Which will frozen SigLIP handle better: `pattern` or `sleeve_length`? Why?
5. Name two features you get from embeddings without running any additional model.

---

Previous: [02 — How Machines See Images](02-how-machines-see.md) · Next: [04 — The Three Model Types](04-model-types.md)
