# 19 — Serving and Scale

*Part VI — Production*

---

Making it work for one image is Part IV. Making it work for 400,000 while someone waits is
this lesson.

## Batching is the whole game

Before considering hardware, fix batching. It's the single biggest lever and it's a code
change.

```
one at a time, batch=1     ~45 images/sec
batched, batch=64         ~600 images/sec      13× faster, same hardware
```

A GPU processing one image is mostly idle — you're paying for parallel hardware and using it
serially. This is where people burn money renting bigger GPUs to fix a code problem.

For a synchronous API, use **dynamic batching**: hold incoming requests for a few
milliseconds, process together.

```python
class DynamicBatcher:
    def __init__(self, max_batch=32, max_wait_ms=20):
        self.queue = asyncio.Queue()
        self.max_batch, self.max_wait = max_batch, max_wait_ms / 1000

    async def run(self):
        while True:
            batch = [await self.queue.get()]
            deadline = time.time() + self.max_wait
            while len(batch) < self.max_batch and time.time() < deadline:
                try:
                    batch.append(await asyncio.wait_for(
                        self.queue.get(), timeout=deadline - time.time()))
                except asyncio.TimeoutError:
                    break
            vectors = embed_batch([b.image for b in batch])
            for item, vec in zip(batch, vectors):
                item.future.set_result(vec)
```

20ms of added latency for 10×+ throughput is almost always the right trade.

## Where the time actually goes

Measure before optimizing. A typical single-image breakdown:

```
image download        120ms    ← usually the bottleneck
decode + preprocess    35ms
embedding (GPU)        30ms
heads                   5ms
serialization           2ms
                      ─────
                      192ms
```

**Network I/O dominates.** People optimize the model and get 3% faster.

Fixes, in order of impact: parallel downloads (many concurrent connections), aggressive
caching by image hash, and accepting pre-uploaded images so you're not fetching at request
time.

## Device selection revisited

```python
DEVICE = ("cuda" if torch.cuda.is_available()
          else "mps" if torch.backends.mps.is_available()
          else "cpu")
```

Rough throughput for SigLIP-base:

| Device | images/sec (batched) |
|---|---|
| CPU (M4) | ~25 |
| MPS (M4) | ~90 |
| L4 | ~400 |
| A100 | ~1,100 |

An M4 on MPS does 44k images in ~8 minutes of pure model time. Real-world including I/O:
30–45 minutes. **That's genuinely fine for development and small customer batches.**

## When to rent a GPU

Three triggers, and only these:

1. **A customer batch that takes too long.** 400k images on your M4 is ~5 hours and your
   laptop is unusable. On an L4, ~40 minutes unattended.
2. **Real fine-tuning.** Needs 24GB+ VRAM.
3. **Production serving.** Customers expect uptime when your laptop is closed.

Until one of those is true, don't. And when it is, **measure locally first** — you should
know exactly what you're buying.

## Modal vs RunPod

**Modal** — decorate a Python function, it runs on a cloud GPU. No containers to build, no
instances to forget. Scales to zero.

```python
@app.function(gpu="L4", image=image, timeout=3600)
def embed_batch_remote(urls: list[str]) -> list[list[float]]:
    return embed_batch(download_all(urls))
```

**RunPod** — rent a GPU by the hour (pods) or deploy a container handler (serverless).
Cheaper per GPU-hour, more to manage.

**For a solo build, Modal.** More expensive per hour, usually cheaper in practice — no idle
time, no wasted engineering hours. RunPod wins at sustained high volume where the hourly gap
compounds.

**The RunPod trap:** a pod bills continuously while running, including idle. People spin one
up to test something, forget it, and find a $200 bill. Set a spending limit on day one.
Serverless doesn't have this failure mode.

## Cold starts

Model weights are 1–2GB. Loading them takes 30–60 seconds.

**Bake weights into the image.** Larger image, cold start drops from ~60s to ~10s.

```dockerfile
RUN python -c "import open_clip; open_clip.create_model_and_transforms('ViT-B-16-SigLIP', pretrained='webli')"
```

**Keep one warm instance** for synchronous traffic. Scale-to-zero is great for batch,
terrible for an API where the first request of the hour takes a minute.

**Load once, globally.** Never load the model inside a request handler:

```python
MODEL = None

def get_model():
    global MODEL
    if MODEL is None:
        MODEL = load_model()
    return MODEL
```

## Job architecture for batch

```python
# submit
job_id = uuid4()
db.insert("jobs", {"id": job_id, "status": "pending", "total": len(manifest)})
for chunk in chunks(manifest, 500):
    queue.enqueue("process_chunk", job_id, chunk)
return {"job_id": job_id}

# worker
def process_chunk(job_id, image_ids):
    for image_id in image_ids:
        if db.exists("results", image_id=image_id, model_version=CURRENT):
            continue                                   # idempotent
        try:
            db.insert("results", process(image_id))
        except Exception as e:
            db.insert("errors", {"job_id": job_id, "image_id": image_id, "error": str(e)})
    db.increment("jobs", job_id, "completed", len(image_ids))
```

Four properties that matter, all from `FEATURES.md` §2.6:

**Chunked** — 500 images per task. Small enough to retry cheaply, large enough to batch well.

**Idempotent** — skip already-processed images. Retries and resumes cost nothing.

**Errors isolated** — one bad URL never fails a job. Record and continue.

**Progress tracked** — customers watch a 400k job for hours. A progress bar is not optional.

## Cost controls

```python
def check_budget(job_id):
    spent = db.sum("results", job_id=job_id, field="cost")
    limit = db.get("jobs", job_id)["spend_limit"]
    if spent >= limit:
        db.update("jobs", job_id, status="paused_budget")
        raise BudgetExceeded(f"Job paused at ${spent:.2f}")
```

Per-job and per-tenant ceilings. Check before each chunk. A runaway job is a bug you only
make once if the ceiling is there from the start.

Track cost per image and attribute it per tenant. You need it for pricing, and you need it
to notice when a customer's catalog is unusually expensive to process.

## Caching

Cache by **content hash**, never by URL. Catalogs reuse images across SKUs and URLs change.

```python
def process_cached(image_bytes):
    h = hashlib.sha256(image_bytes).hexdigest()
    cached = db.get("results", image_hash=h, model_version=CURRENT, taxonomy_version=TAXONOMY)
    if cached:
        return cached
    result = process(image_bytes)
    db.insert("results", {**result, "image_hash": h})
    return result
```

Key on `(hash, model_version, taxonomy_version)`. Bump either and you correctly reprocess;
bump neither and re-runs are free.

Real catalogs have 5–15% duplicate images. That's a free discount on every job.

## Scaling order

When throughput isn't enough, in order:

1. **Batch properly** — usually 10×, free
2. **Parallelize downloads** — usually the real bottleneck
3. **fp16** — ~2×, one line
4. **More workers** — horizontal, easy
5. **A bigger GPU** — last, and only with measurements

Most people start at 5. Start at 1.

---

## Check yourself

1. Your embedding is "slow" at 45 images/sec on a GPU. What's the first thing to check?
2. Why cache by content hash rather than image URL?
3. What are the three legitimate triggers for renting a GPU?
4. Why is scale-to-zero good for batch and bad for a synchronous API?
5. What makes a batch job idempotent, and why does it matter?

---

Previous: [18 — The Cascade](18-cascade.md) · Next: [20 — The Human Loop](20-human-loop.md)
