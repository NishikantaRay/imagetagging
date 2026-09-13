# 01 — The Problem

*Part I — Foundations*

---

## What's actually broken

Take a marketplace with 400,000 clothing SKUs. Open the database and look at the
`neckline` column. You will find something like this:

- 62% of rows: empty
- 14%: `V-Neck`
- 6%: `v neck`
- 4%: `vneck`
- 3%: `V Neckline`
- 2%: `deep v`
- 1%: `V`
- 8%: values that are not necklines at all — `Cotton`, `Blue`, `Regular Fit`, `-`

This is not an unusual catalog. This is the normal condition of catalog data, and the
reason is structural rather than careless.

## Why it happens

Product data enters a catalog through many doors. A supplier fills a spreadsheet. A
different supplier fills a different spreadsheet with different column names. A bulk
importer maps those columns approximately. A merchandiser fixes a few by hand. An
acquisition merges another company's catalog with its own conventions. A migration
between PIM systems drops fields it doesn't recognize.

Nobody is being sloppy. Each step is locally reasonable. The aggregate is a mess, and
the mess compounds over years.

## What it costs

The damage is downstream and it's severe:

**Faceted search breaks.** A shopper filters "V-neck" and sees 14% of your actual V-neck
inventory. The rest is invisible. You have the products; you cannot sell them.

**Filters get removed.** When a filter returns too few results, merchandising teams
disable it. Now nobody can filter by neckline at all, and the data problem has become a
UX regression.

**Recommendations degrade.** "Similar items" models train on attribute data. Garbage in.

**Merchandisers fly blind.** "How many sleeveless midi dresses do we carry?" is
unanswerable. Buying decisions get made on intuition instead.

**Ads underperform.** Shopping feeds require structured attributes. Missing fields mean
lower match rates on queries you should win.

## Why the obvious fixes don't work

**Fix it by hand.** Human tagging runs $0.15–$0.60 per SKU with a trained tagger. At
400k SKUs that's $60k–$240k and several months. And it decays — new products arrive daily
with the same problems.

**Make suppliers fill the fields.** Every marketplace has tried. Suppliers have no
incentive to do it well, and enforcement means rejecting inventory.

**Write rules over the text.** Regex on product titles and descriptions catches some of
it. But the descriptions are written by the same people who filled the fields badly, and
"Elegant Summer Top" contains no attribute information at all.

## The asset that is always there

Here's the observation the whole product rests on: **every product has photographs.**

They're mandatory — you cannot list a product without them. They're usually good, because
they drive conversion and someone paid for a photoshoot. They're consistent, because
brands enforce visual standards. And critically: **the photo contains the attributes,
whether or not anyone typed them into a field.**

The neckline is visible. The sleeve length is visible. The pattern, the color, the
silhouette, the material's appearance — all visible. The information was never missing.
It was just never transcribed.

So the problem reframes: not *"how do we get people to fill in fields"* but **"how do we
read what's already in the image."**

That's a machine learning problem, and it's a tractable one.

## What "good" looks like

A working system takes a product photo and returns:

```json
{
  "neckline":       { "value": "v_neck",        "confidence": 0.94 },
  "sleeve_length":  { "value": "three_quarter", "confidence": 0.71 },
  "pattern":        { "value": "floral",        "confidence": 0.96 },
  "fit":            { "value": "unknown",       "confidence": null }
}
```

Note three things about that output, because they define the rest of the course:

**Values are ids, not free text.** `v_neck`, not "V-Neck" or "deep v." Normalization is
half the value you're delivering — the point is that the *same* concept always produces
the *same* string.

**Every value has a confidence.** Because you will not auto-accept everything. You'll
auto-accept above a threshold and route the rest to a human. That workflow is the product.

**`unknown` is a legitimate answer.** The fit isn't clear in this photo, so the system
says so. This matters more than it looks, and it's worth being explicit about why.

## The abstain principle

A wrong attribute is worse than a missing one.

A missing attribute means a product doesn't show up in one filter. Bad, but the shopper
sees nothing wrong. A *wrong* attribute means a product shows up in the wrong filter —
the shopper filters "v-neck," gets a crewneck, and now distrusts your filters. It also
silently corrupts every downstream system that consumes the data.

So the system is designed to abstain rather than guess. This shapes everything: the metrics
you optimize (precision over recall), the way you set thresholds, and the way you train
(a forced guess on an unclear image is a poisoned label).

Remember this principle. It comes back in almost every lesson.

## The economics, briefly

Human tagging: ~$0.30/SKU, months of turnaround, decays immediately.

A working engine: roughly $0.002–0.01/SKU once trained, minutes of turnaround, and it
handles new products automatically as they arrive.

That's a 30–100× cost difference with better latency. The gap is why this is a business
and not a science project. But it only holds if the accuracy is real — which is why so
much of this course is about measurement rather than modeling.

---

## Check yourself

1. Why doesn't "make suppliers fill in the fields properly" solve this?
2. A filter shows 14% of actual matching inventory. Which is the worse business outcome —
   that, or a filter that shows 100% of matches but 20% of them are wrong? Why?
3. What does the abstain principle imply about which metric you should optimize?
4. Why is normalization (`v neck` → `v_neck`) valuable *independently* of extracting
   attributes from images?

---

Next: [02 — How Machines See Images](02-how-machines-see.md)
