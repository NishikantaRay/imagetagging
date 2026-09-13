# 02 — How Machines See Images

*Part I — Foundations*

---

## An image is a grid of numbers

A 224×224 color photograph is a 3-dimensional array: height × width × 3 channels
(red, green, blue). Each entry is a number, usually 0–255, giving the intensity of that
channel at that pixel.

```
image.shape  ->  (224, 224, 3)
image[0][0]  ->  [251, 248, 244]     # top-left pixel: near-white
```

That's 224 × 224 × 3 = **150,528 numbers**. That's the entire content of the image as far
as a computer is concerned. There is no "shirt" in there, no "neckline" — just intensities.

Everything in computer vision is the problem of getting from those numbers to meaning.

## Why raw pixels don't work

The naive idea is: feed the 150,528 numbers into a classifier and let it learn. This fails
badly, and understanding *why* is the foundation for the next lesson.

**Tiny changes destroy the representation.** Shift the image one pixel to the right and
nearly every one of the 150,528 numbers changes. To a pixel-based system this is a
completely different input. But it's obviously the same shirt.

**Similar pixels, different meaning.** A white shirt on a white background and a white
shirt on a light-grey background have very similar pixel values. A white shirt and a black
shirt of identical cut have wildly different pixel values. Pixel distance does not track
semantic similarity. It barely correlates with it.

**The dimensionality is brutal.** To learn reliably in 150,528 dimensions you'd need an
astronomical number of examples. This is the curse of dimensionality, and it's not a
technicality — it's the reason naive approaches need millions of images to learn what a
person learns from five.

**Position shouldn't matter but does.** A v-neck is a v-neck whether the model stands
left or right of frame. Raw pixel features have no notion of this.

## What's actually needed

You need a transformation that maps the image into a space where:

- The same garment photographed differently lands in nearly the same place
- Different garments land far apart
- The dimensions correspond to something like *meaning* rather than *location*

That transformation is what a trained vision model provides, and its output is called an
**embedding**. That's the next lesson, and it's the hinge of the whole course.

## How models process images, briefly

You don't need to implement these, but you should know the vocabulary.

**CNNs (Convolutional Neural Networks)** — the older dominant approach. A convolution
slides a small filter across the image looking for a local pattern (an edge, a corner).
Stack these in layers: early layers find edges, middle layers find textures and parts,
late layers find whole objects. The key property is *translation invariance* — the same
filter detects an edge anywhere in the image, which fixes the position problem above.

**Vision Transformers (ViT)** — the current standard, and what SigLIP uses. The image is
cut into a grid of patches (say 16×16 pixels each), each patch becomes a token, and an
attention mechanism lets every patch look at every other patch. This means a patch at the
collar can directly relate to a patch at the hem — long-range relationships that CNNs only
capture indirectly. ViTs need more data to train but scale better, which is why the big
pretrained models are ViTs.

**The practical upshot:** both take an image and produce a vector. You will use a
pretrained ViT and never write either from scratch.

## Preprocessing — the part that actually bites you

Before an image reaches a model it must be transformed to match what the model expects.
Get this wrong and your results are quietly bad rather than loudly broken.

**Resize.** Models expect a fixed size — commonly 224×224 or 384×384. Product photos come
in every dimension.

**Normalize.** Pixel values get rescaled from 0–255 to a standard range, typically by
subtracting a per-channel mean and dividing by a per-channel standard deviation. **These
constants are specific to the model.** Using the wrong normalization constants is a
classic silent bug: the model runs, produces plausible-looking vectors, and performs
noticeably worse than it should, with no error message anywhere.

**Handle transparency and color mode.** Catalog images are frequently PNGs with alpha
channels or, occasionally, CMYK or greyscale. Convert to RGB explicitly and composite
transparency onto a known background — otherwise alpha may be silently dropped and you get
black where the background should be white.

**Preserve aspect ratio deliberately.** Squashing a tall product photo to a square
distorts the garment. Usually you want to resize the long edge and pad, or center-crop —
but padding color matters, and a center crop can cut off the hem, which destroys length
attributes. Decide this consciously; it has real accuracy consequences.

The rule: **use the preprocessing function that ships with the model.** Every vision
library provides one. Don't reimplement it.

## Resolution and attribute detail

There's a real tension here that affects your product.

Standard models run at 224×224. That's tiny — a 3000×4000 product photo is being reduced
to about 1.2% of its pixels. Global properties survive this fine: color, overall pattern,
silhouette. **Fine detail does not.**

Consider distinguishing a three-quarter sleeve from a long sleeve. The difference is a few
centimeters of fabric at the wrist, in a photo where the garment occupies maybe half the
frame. At 224×224 that distinction may span a handful of pixels.

This is why some attributes will be much harder than others, and it's predictable in
advance. Color family will be easy. Pattern will be easy. Sleeve length and fit will be
hard. When you see those numbers later, you'll know the cause is partly resolution — and
the fixes (crop to the region, use a higher-resolution backbone) follow directly.

## Batching

Models process images in batches — a stack of N images at once, shape
`(N, 3, 224, 224)`. This isn't just convenience; it's a 10–20× throughput difference on
a GPU, because a GPU processing one image at a time is mostly idle.

This is the single biggest performance lever in the whole pipeline and it's a code change,
not a hardware purchase. Remember it when you're tempted to rent a GPU.

---

## Check yourself

1. Why is pixel-space distance a poor measure of whether two product photos show similar
   garments?
2. What specifically goes wrong if you use the wrong normalization constants — and why is
   that dangerous?
3. Which of these do you expect to be hardest at 224×224 resolution, and why: color family,
   pattern, sleeve length?
4. A center crop is a reasonable default. What attribute could it silently destroy?

---

Previous: [01 — The Problem](01-the-problem.md) · Next: [03 — Embeddings](03-embeddings.md)
