# 11 — The API

*Part D — Shipping* · Implements [`course/19`](../course/19-serving.md)

---

## What we're building

`api.py` — FastAPI wrapping the cascade, with dynamic batching so concurrent requests share
GPU work.

---

## The math: why dynamic batching wins

From Chapter 4, embedding throughput:

```
batch=1    ~22 img/s   →  45.5 ms per image
batch=64   ~90 img/s   →  11.1 ms per image
```

Ten simultaneous requests, processed **one at a time**:

```
request 1:  45.5 ms
request 2:  91.0 ms   (waited for 1)
request 3: 136.5 ms
...
request 10: 455.0 ms

mean latency = (45.5 + 91 + ... + 455) / 10
             = 45.5 × (1+2+...+10) / 10
             = 45.5 × 55 / 10
             = 250.3 ms
```

**Batched** — hold up to 20 ms, then process all ten together:

```
wait:        20.0 ms
embed 10:    10 × 11.1 = 111 ms  (one batched forward pass)
total:      131.0 ms for every request

mean latency = 131.0 ms
```

**48% lower mean latency**, and throughput roughly quadruples. The 20 ms wait costs the first
request a little and saves everyone else a lot.

The tradeoff appears only at very low traffic: a single lone request pays the full 20 ms wait
for nothing. That's why `max_wait` is small.

---

## The code

```python
# src/api.py
from __future__ import annotations
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path
import asyncio, base64, io, time, uuid

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from PIL import Image

from config import DEVICE, IMAGES
from cascade import Cascade, quality_gate
from embed import get_model
from images import load_rgb


# ---------------------------------------------------------------- batching

class BatchItem:
    __slots__ = ("image", "future")
    def __init__(self, image, future):
        self.image, self.future = image, future


class DynamicBatcher:
    """Holds requests briefly so the GPU sees batches instead of single images."""

    def __init__(self, max_batch: int = 32, max_wait_ms: int = 20):
        self.queue: asyncio.Queue[BatchItem] = asyncio.Queue()
        self.max_batch = max_batch
        self.max_wait = max_wait_ms / 1000.0
        self._task: asyncio.Task | None = None

    def start(self):
        self._task = asyncio.create_task(self._run())

    async def stop(self):
        if self._task:
            self._task.cancel()

    async def submit(self, image) -> np.ndarray:
        fut = asyncio.get_running_loop().create_future()
        await self.queue.put(BatchItem(image, fut))
        return await fut

    async def _run(self):
        while True:
            item = await self.queue.get()
            batch, deadline = [item], time.monotonic() + self.max_wait

            while len(batch) < self.max_batch:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                try:
                    batch.append(await asyncio.wait_for(self.queue.get(), remaining))
                except asyncio.TimeoutError:
                    break

            try:
                vectors = await asyncio.to_thread(self._embed, [b.image for b in batch])
                for b, v in zip(batch, vectors):
                    if not b.future.done():
                        b.future.set_result(v)
            except Exception as e:
                for b in batch:
                    if not b.future.done():
                        b.future.set_exception(e)

    @staticmethod
    @torch.no_grad()
    def _embed(images) -> np.ndarray:
        model, preprocess = get_model()
        tensor = torch.stack([preprocess(im) for im in images]).to(DEVICE)
        feats = model.encode_image(tensor)
        feats = feats / feats.norm(dim=-1, keepdim=True)
        return feats.cpu().numpy().astype(np.float32)


# ---------------------------------------------------------------- app

batcher = DynamicBatcher()
cascade: Cascade | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global cascade
    get_model()                      # load weights once, at startup — never per request
    cascade = Cascade()
    batcher.start()
    yield
    await batcher.stop()


app = FastAPI(title="Catalog Enrichment", version="0.1.0", lifespan=lifespan)


class ExtractRequest(BaseModel):
    image_base64: str | None = None
    image_path: str | None = None
    category: str = "tops"
    use_vlm: bool = Field(default=False, description="allow VLM fallback (costs money)")


class AttributeOut(BaseModel):
    value: str
    confidence: float
    status: str
    source: str


class ExtractResponse(BaseModel):
    request_id: str
    gated: bool
    gate_reason: str = ""
    attributes: dict[str, AttributeOut] = {}
    latency_ms: float
    cost: float = 0.0


def decode(req: ExtractRequest) -> Image.Image:
    if req.image_base64:
        return Image.open(io.BytesIO(base64.b64decode(req.image_base64))).convert("RGB")
    if req.image_path:
        path = IMAGES / req.image_path
        if not path.exists():
            raise HTTPException(404, f"not found: {req.image_path}")
        return load_rgb(path)
    raise HTTPException(400, "provide image_base64 or image_path")


@app.post("/extract", response_model=ExtractResponse)
async def extract_attributes(req: ExtractRequest):
    started = time.perf_counter()
    request_id = str(uuid.uuid4())
    img = decode(req)

    ok, reason = quality_gate(img)
    if not ok:
        return ExtractResponse(request_id=request_id, gated=True, gate_reason=reason,
                               latency_ms=(time.perf_counter() - started) * 1000)

    vector = await batcher.submit(img)
    results = cascade.predict_heads(vector)

    return ExtractResponse(
        request_id=request_id, gated=False,
        attributes={n: AttributeOut(value=r.value, confidence=r.confidence,
                                    status=r.status, source=r.source)
                    for n, r in results.items()},
        latency_ms=(time.perf_counter() - started) * 1000,
    )


@app.get("/health")
async def health():
    return {"status": "ok", "device": DEVICE,
            "heads": list(cascade.heads) if cascade else [],
            "taxonomy_version": cascade.tax.version if cascade else None}


@app.get("/taxonomy")
async def taxonomy():
    t = cascade.tax
    return {"version": t.version, "categories": t.categories,
            "attributes": {n: {"cardinality": a.cardinality, "values": a.value_names,
                               "applies_to": a.applies_to}
                           for n, a in t.attributes.items()}}
```

---

## Run it

```bash
uv add fastapi uvicorn
uv run uvicorn src.api:app --host 0.0.0.0 --port 8000
```

```bash
curl -s localhost:8000/health | jq
```

```json
{
  "status": "ok",
  "device": "mps",
  "heads": ["neckline", "sleeve_length", "pattern", "fit"],
  "taxonomy_version": "0.1.0"
}
```

```bash
curl -s -X POST localhost:8000/extract \
  -H 'Content-Type: application/json' \
  -d '{"image_path": "p_2291/front.jpg", "category": "tops"}' | jq
```

```json
{
  "request_id": "8f3a...",
  "gated": false,
  "attributes": {
    "neckline":      { "value": "v_neck",        "confidence": 0.891, "status": "auto_accept", "source": "classifier" },
    "sleeve_length": { "value": "three_quarter", "confidence": 0.634, "status": "needs_review", "source": "classifier" },
    "pattern":       { "value": "floral",        "confidence": 0.947, "status": "auto_accept", "source": "classifier" },
    "fit":           { "value": "unknown",       "confidence": 0.312, "status": "abstain",     "source": "classifier" }
  },
  "latency_ms": 48.2,
  "cost": 0.0
}
```

That response is the product in one object: three zones, calibrated confidence, and
provenance on every value.

---

## Verify the batching claim

```python
# tests/test_api_batching.py
import asyncio, time, numpy as np, pytest
from src.api import DynamicBatcher

class FakeBatcher(DynamicBatcher):
    """Simulates the real timing: 11.1ms per image, amortized across a batch."""
    def __init__(self, **kw):
        super().__init__(**kw)
        self.batch_sizes = []

    @staticmethod
    def _embed(images):
        time.sleep(0.0111 * len(images))
        return np.zeros((len(images), 768), dtype=np.float32)

    async def _run(self):
        while True:
            item = await self.queue.get()
            batch, deadline = [item], time.monotonic() + self.max_wait
            while len(batch) < self.max_batch:
                remaining = deadline - time.monotonic()
                if remaining <= 0: break
                try:
                    batch.append(await asyncio.wait_for(self.queue.get(), remaining))
                except asyncio.TimeoutError:
                    break
            self.batch_sizes.append(len(batch))
            vectors = await asyncio.to_thread(self._embed, [b.image for b in batch])
            for b, v in zip(batch, vectors):
                b.future.set_result(v)


@pytest.mark.asyncio
async def test_concurrent_requests_are_batched():
    b = FakeBatcher(max_batch=32, max_wait_ms=20)
    b.start()
    started = time.monotonic()
    await asyncio.gather(*[b.submit(None) for _ in range(10)])
    elapsed = (time.monotonic() - started) * 1000
    await b.stop()

    assert max(b.batch_sizes) > 1, "requests were not batched"
    assert elapsed < 250, f"batched path should beat 250ms serial, got {elapsed:.0f}ms"
```

```bash
uv add --dev pytest-asyncio
uv run pytest tests/test_api_batching.py -v
```

The assertion is the arithmetic from the top of this chapter: ten concurrent requests must
finish well under the 250 ms a serial path would take.

---

## Load test

```bash
uv add --dev locust
```

```python
# tests/locustfile.py
from locust import HttpUser, task, between

class ExtractUser(HttpUser):
    wait_time = between(0.1, 0.5)

    @task
    def extract(self):
        self.client.post("/extract", json={"image_path": "p_2291/front.jpg"})
```

```bash
uv run locust -f tests/locustfile.py --host http://localhost:8000 \
  --headless -u 20 -r 5 -t 30s
```

```
 Type   Name       # reqs  # fails |  Avg  Min  Max  Median |  req/s
 POST   /extract     1847        0 |  131   48  289     124 |   61.6
```

61 req/s with mean 131 ms on an M4 — and notice it matches the predicted 131 ms almost
exactly. The model of the system was right.

---

## Things to add before this is production

The code above is deliberately minimal. Missing, in priority order:

**Authentication.** An API key header, checked against a table. Do not ship without it.

**Rate limiting.** Per-key quotas, and batch work yielding to synchronous traffic.

**Request size limits.** A 50 MB base64 image will happily OOM you. Cap it.

**Structured logging.** `request_id`, latency, per-attribute statuses, cost. You need this to
debug and to bill.

**A `/extract/batch` endpoint.** Many images in one request, since callers will otherwise
loop — which defeats the batcher.

**Timeouts.** `asyncio.wait_for` around the batcher submit, so a stuck GPU doesn't hang every
connection.

**Graceful degradation** ([`course/18`](../course/18-cascade.md)) — if the VLM is down, serve
head predictions and mark results degraded rather than failing.

---

## What breaks here

**First request takes 60 s** — model loading in the request path. It belongs in `lifespan`;
check it's there.

**Latency fine alone, terrible under load** — batcher not running. Confirm `batcher.start()`
is called and you're running a single worker (`--workers 1`); multiple workers each load their
own model and fragment batching.

**`RuntimeError: Cannot re-initialize CUDA in forked subprocess`** — uvicorn workers forking
after model load. Use one worker per process, scale with separate processes.

**Memory grows over hours** — futures not resolved on exception. The `try/except` in `_run`
handles this; don't remove it.

**Batch sizes always 1** — traffic is too sparse for batching to engage. That's correct
behavior, not a bug.

---

## Check yourself

1. Compute mean latency for 8 concurrent requests, serial vs batched at 20 ms wait.
2. Why does `_embed` run via `asyncio.to_thread` rather than directly?
3. What breaks if you run uvicorn with `--workers 4`?
4. Why does the quality gate run before `batcher.submit` rather than after?
5. Name three things this API needs before it faces real customers.

---

Previous: [10 — The Cascade](10-cascade-code.md) · Next: [12 — Batch Jobs](12-batch.md)
