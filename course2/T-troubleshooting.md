# T — Troubleshooting

*Appendix* — symptom → cause → fix.

---

## The silent failures (check these first)

These produce no error and wrong results. They're the expensive ones.

### Metrics look great (>0.95) and you're pleased

**Almost certainly leakage.** Run:

```bash
uv run python src/sanity.py
```

Most likely `check_no_product_spans_splits` fails — you split by image, not product. A
product's front and back photos are near-identical in embedding space, so the model
memorizes rather than generalizes.

Typical damage: 94% reported, 79% real.

**Fix:** rebuild splits with [`src/splits.py`](03-images.md), retrain, re-measure.

---

### Accuracy is fine but confidence is useless

Auto-accepting at 0.90 yields ~78% precision.

**Cause:** you skipped calibration, or you're reading raw softmax.

**Fix:** run [`src/calibrate.py`](08-calibration-code.md). Check `ece_after` < 0.05.

---

### Images look black after loading

**Cause:** transparent PNG converted with plain `.convert("RGB")`. Alpha is dropped and
transparent regions become black.

**Fix:** use `load_rgb` from [Ch 3](03-images.md), which composites onto white.

**Why it matters:** wrecks color extraction and shifts every embedding, with no error.

---

### Everything trained fine but predictions are nonsense

**Cause:** embeddings and heads from different backbones.

```bash
uv run python -c "
from src.embed import load_cache; from src.train import load_heads
print('embeddings:', load_cache()[2]['backbone'])
print('heads     :', load_heads()[1]['backbone'])"
```

**Fix:** they must match. Re-embed or retrain.

---

### Eval numbers mean nothing

**Cause:** your eval set is VLM-labeled. You're measuring how well heads imitate the VLM,
including its mistakes.

**Fix:** hand-label 200 images. This is the day of work the whole course insists on
([`course/06`](../course/06-labels.md)).

---

## Setup

**`device mps` prints `cpu`** — macOS < 12.3 or old torch. `uv sync --upgrade`.

**`ModuleNotFoundError: config`** — run from the project root, not `src/`.

**Weight download hangs** — HuggingFace rate limiting. Retry, or set an `HF_ENDPOINT` mirror.

**`norm 0.000000` in verify** — model didn't load or `.eval()` missing. Check for a download
error above the output.

---

## Taxonomy

**`ValueError: Invalid taxonomy`** — read the list; each line names the attribute. Usually a
missing `definition`.

**Synonym maps to two values** — decide which owns it. Common as taxonomies grow ("mock neck"
→ `turtleneck` or its own value?).

**`normalize()` returns `None` for something obvious** — add it to `synonyms`. Log unmappable
values from real data; that log is your taxonomy to-do list.

**Schema too large for the VLM** — move definitions from the schema into the prompt text.

---

## Images

**`UnidentifiedImageError` on many files** — likely HTML error pages saved as `.jpg`. Check
with `head -c 100 file.jpg`.

**Everything in one product** — `product_id_from_path` doesn't match your dataset's naming.
Print 20 paths and adapt the regex. **This silently breaks splits.**

**Scan is slow** — SHA-256 of 44k files is I/O bound, 2–4 min. Expected.

---

## Embedding

**`RuntimeError: Cache was built with ...`** — working as designed; you changed `BACKBONE`.
Delete `cache/embeddings.npy` and re-embed.

**MPS out of memory** — halve `--batch-size`. 64 is safe for SigLIP-base on 16GB.

**Slow, GPU at 30%** — image decoding starves the model. Raise `--workers` to 6–8.

**`norms min=0.0`** — zero vectors from failed images that weren't filtered.

**Nearest neighbors look random** — preprocessing bug. This is the check no assertion
replaces: open the neighbor images from [`inspect_neighbors.py`](04-embedder.md).

---

## Labeling

**`model did not call the tool`** — `tool_choice` not set, or image failed to decode.

**`illegal value 'V-Neck'`** — the model returned a display name. The enum should prevent
this; if it happens, your schema wasn't generated from the taxonomy.

**Rate limit errors** — add backoff, or use the Batch API (~50% cheaper anyway).

**Every re-run costs money** — cache key changed. You edited the prompt or bumped the
taxonomy version. Correct behavior.

**`unknown` rate under 2%** — the model is guessing, not abstaining. Strengthen the prompt
rule. **Each guess is a poisoned training label.**

**`unknown` rate over 40%** — imagery doesn't show it, or definitions are too strict.
Investigate before training.

---

## Training

**`insufficient data — skipped`** — under 50 training labels. Label more.

**`trainA 0.99 / valA 0.62`** — overfitting. Drop `--hidden` for a linear probe, raise
`weight_decay`, or get more labels.

**All predictions are one class** — class weights not applied. Check `class_weights` reaches
the loss function.

**val accuracy above train** — usually too-strong dropout, or an accidentally easy val set.

**Training takes more than 5 minutes** — you're re-embedding. Heads train on *cached*
vectors; check `load_cache` is being used.

---

## Evaluation

**Every value shows `insufficient`** — eval split too small, or labels aren't matching.

**macro F1 is `nan`** — no class cleared `min_support`.

**Contact sheet blank** — no errors, or paths don't resolve. Check the manifest.

---

## Calibration

**T fits to a bound (0.05 or 10.0)** — logits and labels misaligned, or too few examples.

**ECE gets worse** — you fit and measured on the same data, or validation is tiny.

**No threshold meets the target** — the model genuinely isn't good enough for that precision.
Lower the bar or improve the model. The honest fallback is near-zero coverage.

**Accuracy changed after calibration** — impossible without a bug. Temperature scaling cannot
change argmax. Find where you applied T incorrectly.

---

## Search

**Slow queries, `EXPLAIN` shows `Seq Scan`** — opclass/operator mismatch. The single most
common pgvector problem:

```sql
-- index built with vector_l2_ops but queried with <=> → index ignored
DROP INDEX image_embeddings_hnsw_idx;
CREATE INDEX ON image_embeddings USING hnsw (embedding vector_cosine_ops);
```

**Filtered search returns fewer than `LIMIT`** — HNSW recall degrades under restrictive
filters. Raise `hnsw.ef_search`, or pre-filter in a CTE.

**Text query scores all ~0.25** — normal for cross-modal. Compare text-image scores only
against each other.

**`operator does not exist: vector <=> vector`** — `CREATE EXTENSION vector;` in *this*
database.

**Stale results after a backbone change** — you didn't filter on `backbone`.

---

## Cascade

**Auto-accept near 0%** — calibration not run, or thresholds too high.

**Everything routes to the VLM** — you're routing per image instead of per attribute. Check
`route_to_vlm` returns a list and `call_vlm` receives it.

**Abstain rate over 30%** — one weak attribute dragging the rest. Run `evaluate.py`.

**VLM and heads disagree constantly** — systematic label problem. Log disagreements, look at
20.

**Cost above the estimate** — sending full taxonomies for single attributes.

---

## API

**First request takes 60 s** — model loading in the request path. It belongs in `lifespan`.

**Fine alone, terrible under load** — batcher not running, or multiple uvicorn workers each
loading their own model. Use `--workers 1`.

**`Cannot re-initialize CUDA in forked subprocess`** — same cause. One worker per process.

**Memory grows over hours** — futures unresolved on exception. Keep the `try/except` in
`_run`.

**Batch sizes always 1** — sparse traffic. Correct behavior, not a bug.

---

## Batch jobs

**Re-run isn't free** — `model_version` or `taxonomy_version` changed. Correct behavior.

**`database is locked`** — SQLite with concurrent writers. Move to Postgres for parallel
workers.

**Export empty** — results saved under a different `job_id` on resume. Pass `--resume` with
the original id.

**Progress jumps in 500s** — chunk-level updates. Cosmetic.

---

## Diagnostic commands

```bash
# the five checks that matter most
uv run python src/sanity.py

# what backbone produced what
uv run python -c "from src.embed import load_cache; print(load_cache()[2])"

# label counts per attribute and source
uv run python -c "
import json, collections
c = collections.Counter()
for l in open('data/labels.jsonl'):
    r = json.loads(l); c[(r['attribute'], r['source'])] += 1
for k, v in sorted(c.items()): print(f'{k[0]:16s} {k[1]:10s} {v:6,d}')"

# split sizes
uv run python -c "
import json, collections
print(collections.Counter(json.loads(l)['split'] for l in open('data/splits.jsonl')))"

# is the vector index being used?
psql catalog -c "EXPLAIN ANALYZE SELECT image_id FROM image_embeddings
  ORDER BY embedding <=> (SELECT embedding FROM image_embeddings LIMIT 1) LIMIT 10;"
```

---

## When you're properly stuck

1. **Run `sanity.py`.** Most serious problems show up there.
2. **Look at 30 images.** Not metrics — images. The cause is usually visible in under a
   minute ([`course/14`](../course/14-diagnosis.md)).
3. **Check the ceiling.** Is the model underperforming, or has it saturated noisy labels?
   Your Chapter 5 spot-check numbers answer this.
4. **Change one thing.** Re-measure. If you change three and the number moves, you've learned
   nothing.

---

Back to [Course Index](README.md) · [M — Mathematics](M-math.md) · [D — Diagrams](D-diagrams.md)
