# 05 — Taxonomy Design

*Part II — Data*

---

The taxonomy is the list of attributes you extract and the allowed values for each. It
sounds like paperwork. It is the highest-leverage document in the project, and a bad one
cannot be fixed by any amount of modeling.

## Why it comes first

Everything downstream is shaped by it:

- The VLM's output schema is generated from it
- The classifier heads have one output per value
- Your eval set is labeled against it
- Customer-facing output is serialized from it

Change it later and you retag the entire catalog. For a customer with 400k products,
that's a real cost and an awkward conversation. **Taxonomy churn is the thing that kills
projects like this**, and it's avoidable with a week of care up front.

## Attributes are not universal

`neckline` applies to tops and dresses. It is meaningless for trousers, and asking a model
about the neckline of a pair of jeans produces confident nonsense.

So every attribute declares which categories it applies to:

```yaml
neckline:
  applies_to: [tops, dresses, outerwear]
  cardinality: one
  values: [crew, v_neck, scoop, boat, halter, turtleneck, square, collared, off_shoulder]
```

This means you need a **category** before you can extract attributes — which is why
category classification is its own step in the pipeline (`FEATURES.md` §2.5). Get the
category wrong and every attribute after it is wrong.

## Cardinality

Some attributes have exactly one value. A garment has one neckline.

Some have several. A dress can have pockets *and* ruffles *and* pleats.

```yaml
detailing:
  cardinality: many
  max_values: 4
  values: [pockets, ruffles, pleats, embroidery, sequins, distressing, cutouts, fringe]
```

This distinction changes the machine learning underneath. Single-valued attributes use
softmax (probabilities sum to 1, pick the highest). Multi-valued use independent sigmoids
(each value gets its own yes/no with its own threshold). Declaring it in the taxonomy means
the training code can pick the right one automatically.

`max_values` matters too — without a cap, multi-label models tend to over-predict and you
get a garment tagged with six kinds of detailing.

## The hard part: ambiguity

Here's where taxonomies actually fail.

Consider `length` for dresses, with values `mini`, `midi`, `maxi`. Obvious, right?

Now: where exactly does mini end and midi begin? Above the knee? At the knee? Does it
depend on the model's height? What about a high-low hem that's mini in front and maxi in
back? What about a dress that's midi on a tall model and maxi on a short one?

If *you* can't answer these consistently, then:

- Your VLM labels will be inconsistent
- Your hand labels will be inconsistent — you'll make different calls on different days
- Your model will learn the inconsistency and cap out around 70%
- You'll conclude you have a model problem

**You'll have a definition problem.** This is the single most common misdiagnosis in
applied ML, and Lesson 14 is largely about recognizing it.

## The fix: write definitions, not just value names

Every value gets a written rule precise enough that two people applying it to the same
image agree.

```yaml
length:
  applies_to: [dresses, skirts]
  cardinality: one
  values:
    mini:
      definition: "Hem falls above mid-thigh."
      boundary: "If the hem is at or below the knee, it is not mini."
    midi:
      definition: "Hem falls between the knee and mid-calf."
      boundary: "Knee-length is midi, not mini. Ankle-length is maxi, not midi."
    maxi:
      definition: "Hem falls at mid-calf or below."
  notes: "For asymmetric or high-low hems, classify by the SHORTEST point."
```

That `notes` line resolves the high-low case permanently. Every such note you write before
labeling saves you hours of inconsistency later.

**Test your definitions.** Take 20 borderline images, label them twice a week apart, and
compare. Where you disagree with yourself, the definition is underspecified. Fix the
definition, not the label.

## Always include an escape value

Every attribute needs `unknown` (or `not_visible`).

A flat-lay folded shirt may not show the neckline. A cropped detail shot may show only
fabric. Forcing a value in those cases produces a **poisoned training label** — an image
that shows nothing, labeled `crew`, teaching the model that "no visible information"
means crew.

This is the abstain principle from Lesson 1, applied at the data level. It matters more
here than anywhere, because a bad label corrupts training permanently while a bad
prediction is just one bad prediction.

Also consider `other` for genuinely present but unlisted values. It's different from
`unknown` — `unknown` means "can't see it," `other` means "can see it, it's not on your
list." A rising rate of `other` tells you the taxonomy has a gap.

## Granularity: start coarse

The temptation is to be thorough — 15 neckline values covering every style.

Resist it. Coarse taxonomies are:

- **More accurate.** Fewer, more distinct classes are easier to separate.
- **Cheaper to label.** Fewer borderline judgment calls.
- **Sufficient.** Shoppers filter by `v_neck`, not `deep_surplice_v_neck`.

Start with 5–8 values per attribute. Splitting a value later is easy — relabel only the
images that had the parent value. Merging is easy too. **Adding a whole new attribute
means retagging everything**, so be more careful about which attributes exist than about
how finely each one is divided.

## Normalization and synonyms

Half your value proposition is that the *same concept always produces the same string*.
So the taxonomy carries the synonym map:

```yaml
v_neck:
  display: "V-Neck"
  synonyms: ["v neck", "vneck", "V Neckline", "v-neckline", "deep v", "V"]
```

This does two jobs:

1. **Ingesting customer data.** Their existing messy values map onto your canonical ids,
   so legacy data merges with new extractions instead of conflicting.
2. **Exporting to customer systems.** Reverse the map — a customer whose PIM expects
   `SL`/`SS`/`LS` gets that on the way out, while your internals stay canonical.

Internals canonical, edges translated. Never let a customer's naming leak into your core.

## Color is a special case

Color deserves its own treatment because naive approaches fail badly.

Don't extract a color *name* directly. Extract the dominant color as pixels, convert to
**Lab color space**, and bin to the nearest family.

Lab matters because it's *perceptually uniform* — equal numeric distances correspond to
roughly equal perceived differences. RGB is not; two RGB values the same distance apart
can look identical or obviously different depending on where they sit in the space. Binning
in RGB produces colors assigned to families that look wrong to a human.

Other details that bite:

- **Exclude the background.** Segment the garment first, or your white-background catalog
  makes everything trend white.
- **Handle multicolor.** A floral print has no single dominant color. Return a primary and
  secondary, or a `multicolor` family.
- **Make the family set configurable.** Some customers want 12 families, some want 20.
  This is a per-tenant setting, not a constant.

## Versioning

The taxonomy is versioned, and every extraction records which version produced it.

```yaml
version: "1.3.0"
```

Rules that keep you sane:

- **Adding an attribute** — minor bump. Old results stay valid, just incomplete.
- **Adding a value** — minor bump. Old results stay valid.
- **Removing or renaming a value** — major bump. Requires a migration path.
- **Changing a definition** — major bump, even though nothing structural changed. If
  `midi` now means something different, old labels mean something different. This is the
  one people forget, and it silently corrupts training data.

Store it as YAML in the repo, in git. It's code, not configuration.

## A worked starting point

```yaml
version: "0.1.0"

categories: [tops, dresses, bottoms, outerwear, knitwear]

attributes:
  neckline:
    applies_to: [tops, dresses, outerwear, knitwear]
    cardinality: one
    values: [crew, v_neck, scoop, boat, collared, turtleneck, halter, off_shoulder, unknown]

  sleeve_length:
    applies_to: [tops, dresses, outerwear, knitwear]
    cardinality: one
    values: [sleeveless, short, three_quarter, long, unknown]

  pattern:
    applies_to: [tops, dresses, bottoms, outerwear, knitwear]
    cardinality: one
    values: [solid, stripe, check, floral, geometric, animal, graphic, colorblock, unknown]

  fit:
    applies_to: [tops, dresses, bottoms, outerwear, knitwear]
    cardinality: one
    values: [slim, regular, relaxed, oversized, unknown]

  detailing:
    applies_to: [tops, dresses, bottoms, outerwear, knitwear]
    cardinality: many
    max_values: 3
    values: [pockets, ruffles, pleats, embroidery, sequins, distressing, cutouts]
```

Five attributes. Coarse values. `unknown` everywhere. That's a good first taxonomy —
enough to build the whole pipeline, small enough to label 200 images against in a day.

Expand it *after* you know your accuracy on these.

---

## Check yourself

1. Why does adding a new *attribute* cost more than splitting an existing value into two?
2. An attribute is stuck at 68% no matter what you try. What should you check about the
   taxonomy before touching the model?
3. What's the difference between `unknown` and `other`, and why track them separately?
4. Why bin colors in Lab space rather than RGB?
5. You change the definition of `midi` without changing any value names. Why is that a
   breaking change?

---

Previous: [04 — The Three Model Types](04-model-types.md) · Next: [06 — Labels and Label Quality](06-labels.md)
