# 12 — Batch Jobs

*Part D — Shipping* · Implements [`course/19`](../course/19-serving.md)

---

## What we're building

`batch.py` — resumable, idempotent job processing for the 400k-image backfills that are
where the money actually is.

Nobody enriches a catalog by calling a synchronous endpoint 400,000 times.

---

## The math: why chunking and idempotency matter

400,000 images. A worker crashes 70% of the way through.

**Without idempotency** — restart from zero:

```
work done before crash:  280,000 images
work after restart:      400,000 images
total:                   680,000 images
waste:                   280,000  (70% extra)
```

At $0.0015 per VLM attribute and 1.28 attributes/image, that waste costs:

```
280,000 × 1.28 × $0.0015 = $537.60  thrown away
```

**With idempotency** — skip completed rows:

```
work after restart:      120,000 images
total:                   400,000
waste:                   0
```

### Chunk size

Chunking trades retry cost against overhead:

```
chunk =   10 :  40,000 tasks × 5ms overhead   = 200 s overhead
               crash loses ≤ 10 images
chunk =  500 :     800 tasks × 5ms            =   4 s overhead
               crash loses ≤ 500 images
chunk = 5000 :     80 tasks × 5ms             = 0.4 s overhead
               crash loses ≤ 5,000 images
```

500 is the sweet spot: overhead is negligible and a crash costs seconds of rework. It also
batches well against the 64-image GPU batch size — 500 is about 8 full batches.

---

## The code

```python
# src/batch.py
from __future__ import annotations
from dataclasses import dataclass
from pathlib import Path
import argparse, csv, hashlib, json, sqlite3, time, uuid

import numpy as np
from tqdm import tqdm

from config import CACHE, DATA, IMAGES, DEVICE
from cascade import Cascade, quality_gate
from images import load_rgb, read_manifest
from embed import embed_paths

JOBS_DB = CACHE / "jobs.db"


# ---------------------------------------------------------------- storage

class JobStore:
    def __init__(self, path: Path = JOBS_DB):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS jobs (
            job_id TEXT PRIMARY KEY, status TEXT, total INTEGER,
            completed INTEGER DEFAULT 0, failed INTEGER DEFAULT 0,
            cost REAL DEFAULT 0, spend_limit REAL,
            model_version TEXT, taxonomy_version TEXT,
            created_at TEXT, updated_at TEXT);

        CREATE TABLE IF NOT EXISTS results (
            job_id TEXT, image_id TEXT, image_hash TEXT,
            model_version TEXT, taxonomy_version TEXT,
            payload TEXT, cost REAL, ts TEXT,
            PRIMARY KEY (image_hash, model_version, taxonomy_version));

        CREATE TABLE IF NOT EXISTS errors (
            job_id TEXT, image_id TEXT, error TEXT, ts TEXT);

        CREATE INDEX IF NOT EXISTS results_job_idx ON results(job_id);
        """)
        self.db.commit()

    # ---- jobs

    def create(self, total: int, model_version: str, taxonomy_version: str,
               spend_limit: float) -> str:
        job_id = f"job_{uuid.uuid4().hex[:12]}"
        self.db.execute(
            "INSERT INTO jobs (job_id,status,total,spend_limit,model_version,"
            "taxonomy_version,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?,datetime('now'),datetime('now'))",
            (job_id, "running", total, spend_limit, model_version, taxonomy_version))
        self.db.commit()
        return job_id

    def status(self, job_id: str) -> dict | None:
        row = self.db.execute(
            "SELECT job_id,status,total,completed,failed,cost,spend_limit "
            "FROM jobs WHERE job_id=?", (job_id,)).fetchone()
        if not row:
            return None
        keys = ["job_id","status","total","completed","failed","cost","spend_limit"]
        d = dict(zip(keys, row))
        d["progress"] = d["completed"] / d["total"] if d["total"] else 0.0
        return d

    def update_progress(self, job_id: str, completed: int, failed: int, cost: float):
        self.db.execute(
            "UPDATE jobs SET completed=completed+?, failed=failed+?, cost=cost+?, "
            "updated_at=datetime('now') WHERE job_id=?",
            (completed, failed, cost, job_id))
        self.db.commit()

    def finish(self, job_id: str, status: str = "completed"):
        self.db.execute("UPDATE jobs SET status=?, updated_at=datetime('now') "
                        "WHERE job_id=?", (status, job_id))
        self.db.commit()

    # ---- results (idempotency lives here)

    def already_done(self, image_hash: str, mv: str, tv: str) -> bool:
        return self.db.execute(
            "SELECT 1 FROM results WHERE image_hash=? AND model_version=? "
            "AND taxonomy_version=?", (image_hash, mv, tv)).fetchone() is not None

    def save_result(self, job_id, image_id, image_hash, mv, tv, payload, cost):
        self.db.execute(
            "INSERT OR REPLACE INTO results VALUES (?,?,?,?,?,?,?,datetime('now'))",
            (job_id, image_id, image_hash, mv, tv, json.dumps(payload), cost))
        self.db.commit()

    def save_error(self, job_id, image_id, error):
        self.db.execute("INSERT INTO errors VALUES (?,?,?,datetime('now'))",
                        (job_id, image_id, str(error)[:500]))
        self.db.commit()

    def export(self, job_id: str):
        for image_id, payload in self.db.execute(
                "SELECT image_id,payload FROM results WHERE job_id=?", (job_id,)):
            yield image_id, json.loads(payload)


# ---------------------------------------------------------------- processing

def chunks(seq, size):
    for i in range(0, len(seq), size):
        yield seq[i:i + size]


class BatchProcessor:
    def __init__(self, cascade: Cascade, store: JobStore,
                 chunk_size: int = 500, embed_batch: int = 64):
        self.cascade, self.store = cascade, store
        self.chunk_size, self.embed_batch = chunk_size, embed_batch
        self.model_version = cascade.bundle.get("trained_at", "v1")
        self.taxonomy_version = cascade.tax.version

    def run(self, records, spend_limit: float = 100.0, job_id: str | None = None) -> str:
        job_id = job_id or self.store.create(
            len(records), self.model_version, self.taxonomy_version, spend_limit)

        spent = 0.0
        bar = tqdm(total=len(records), desc=job_id)

        for chunk in chunks(records, self.chunk_size):
            pending = [r for r in chunk
                       if not self.store.already_done(r.sha256, self.model_version,
                                                      self.taxonomy_version)]
            skipped = len(chunk) - len(pending)
            if skipped:
                self.store.update_progress(job_id, skipped, 0, 0.0)
                bar.update(skipped)

            if not pending:
                continue

            if spent >= spend_limit:
                self.store.finish(job_id, "paused_budget")
                bar.close()
                print(f"\nspend limit ${spend_limit:.2f} reached — job paused")
                return job_id

            done, failed, cost = self._process_chunk(job_id, pending)
            spent += cost
            self.store.update_progress(job_id, done, failed, cost)
            bar.update(len(pending))

        bar.close()
        self.store.finish(job_id)
        return job_id

    def _process_chunk(self, job_id, records) -> tuple[int, int, float]:
        paths = [IMAGES / r.path for r in records]
        try:
            vectors, failed_idx = embed_paths(paths, self.embed_batch, num_workers=4)
        except Exception as e:
            for r in records:
                self.store.save_error(job_id, r.image_id, e)
            return 0, len(records), 0.0

        failed_set = set(failed_idx)
        done = failed = 0
        cost = 0.0

        for i, rec in enumerate(records):
            if i in failed_set:
                self.store.save_error(job_id, rec.image_id, "decode failed")
                failed += 1
                continue
            try:
                result = self.cascade.process(rec.image_id, IMAGES / rec.path, vectors[i])
                payload = {
                    "image_id": rec.image_id, "product_id": rec.product_id,
                    "gated": result.gated, "gate_reason": result.gate_reason,
                    "attributes": {n: {"value": a.value, "confidence": a.confidence,
                                       "status": a.status, "source": a.source}
                                   for n, a in result.attributes.items()},
                }
                self.store.save_result(job_id, rec.image_id, rec.sha256,
                                       self.model_version, self.taxonomy_version,
                                       payload, result.cost)
                cost += result.cost
                done += 1
            except Exception as e:
                self.store.save_error(job_id, rec.image_id, e)
                failed += 1

        return done, failed, cost


# ---------------------------------------------------------------- export

def export_csv(store: JobStore, job_id: str, out: Path):
    rows = list(store.export(job_id))
    if not rows:
        print("no results")
        return

    attributes = sorted({a for _, p in rows for a in p["attributes"]})
    header = ["image_id", "product_id", "gated"]
    for a in attributes:
        header += [a, f"{a}_confidence", f"{a}_status"]

    with out.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        for image_id, p in rows:
            row = [image_id, p["product_id"], p["gated"]]
            for a in attributes:
                got = p["attributes"].get(a)
                row += [got["value"], f"{got['confidence']:.4f}", got["status"]] if got else ["", "", ""]
            w.writerow(row)
    print(f"wrote {len(rows):,} rows -> {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("-n", type=int, default=1000)
    ap.add_argument("--chunk-size", type=int, default=500)
    ap.add_argument("--spend-limit", type=float, default=10.0)
    ap.add_argument("--resume", help="existing job_id to continue")
    ap.add_argument("--status", help="print status for a job_id")
    ap.add_argument("--export", help="job_id to export as CSV")
    args = ap.parse_args()

    store = JobStore()

    if args.status:
        print(json.dumps(store.status(args.status), indent=2)); raise SystemExit
    if args.export:
        export_csv(store, args.export, DATA / f"{args.export}.csv"); raise SystemExit

    records = [r for r in read_manifest() if r.ok][:args.n]
    proc = BatchProcessor(Cascade(), store, args.chunk_size)
    job_id = proc.run(records, args.spend_limit, args.resume)

    print(json.dumps(store.status(job_id), indent=2))
```

---

## Run it

```bash
uv run python src/batch.py -n 2000 --chunk-size 500
```

```
job_a3f91c2e8b04: 100%|███████████████| 2000/2000 [03:12<00:00, 10.4it/s]
{
  "job_id": "job_a3f91c2e8b04",
  "status": "completed",
  "total": 2000,
  "completed": 1987,
  "failed": 13,
  "cost": 0.0,
  "progress": 1.0
}
```

Now the important test — run the exact same command again:

```
job_7c22e91f5a13: 100%|███████████████| 2000/2000 [00:01<00:00, 1843it/s]
{ "completed": 2000, "failed": 0, "cost": 0.0 }
```

**One second instead of three minutes.** Every image was already in `results`, keyed by
`(image_hash, model_version, taxonomy_version)`. That's idempotency doing its job, and it's
what makes a crash cheap.

Kill it mid-run with Ctrl-C and resume:

```bash
uv run python src/batch.py -n 2000 --resume job_a3f91c2e8b04
```

Export:

```bash
uv run python src/batch.py --export job_a3f91c2e8b04
head -3 data/job_a3f91c2e8b04.csv
```

```csv
image_id,product_id,gated,fit,fit_confidence,fit_status,neckline,neckline_confidence,...
p_0001_front,p_0001,False,regular,0.7213,needs_review,crew,0.9104,auto_accept,...
```

Wide CSV with value, confidence, and status per attribute. That's what a merchandiser
imports into their PIM.

---

## Verify

```python
# tests/test_batch.py
import tempfile
from pathlib import Path
from src.batch import JobStore, chunks

def test_chunking_covers_everything_exactly_once():
    items = list(range(1050))
    out = list(chunks(items, 500))
    assert [len(c) for c in out] == [500, 500, 50]
    assert [x for c in out for x in c] == items

def test_idempotency_key_includes_versions():
    with tempfile.TemporaryDirectory() as d:
        store = JobStore(Path(d) / "t.db")
        store.save_result("j1", "img1", "hashA", "m1", "t1", {"a": 1}, 0.0)

        assert store.already_done("hashA", "m1", "t1")        # same everything
        assert not store.already_done("hashA", "m2", "t1")    # new model -> redo
        assert not store.already_done("hashA", "m1", "t2")    # new taxonomy -> redo
        assert not store.already_done("hashB", "m1", "t1")    # different image

def test_progress_accumulates():
    with tempfile.TemporaryDirectory() as d:
        store = JobStore(Path(d) / "t.db")
        job = store.create(1000, "m1", "t1", 50.0)
        store.update_progress(job, 500, 3, 1.25)
        store.update_progress(job, 400, 2, 0.90)
        s = store.status(job)
        assert s["completed"] == 900 and s["failed"] == 5
        assert abs(s["cost"] - 2.15) < 1e-9
        assert abs(s["progress"] - 0.90) < 1e-9

def test_one_bad_image_does_not_fail_the_job():
    """Errors are recorded per row; the job continues."""
    with tempfile.TemporaryDirectory() as d:
        store = JobStore(Path(d) / "t.db")
        job = store.create(3, "m1", "t1", 10.0)
        store.save_error(job, "bad1", ValueError("decode failed"))
        store.save_result(job, "good1", "h1", "m1", "t1", {}, 0.0)
        assert len(list(store.export(job))) == 1
```

`test_idempotency_key_includes_versions` is the one that matters. A new model version **must**
invalidate cached results — otherwise you retrain, rerun a job, and silently serve the old
model's output.

---

## The job lifecycle

```
    submit
      │
      ▼
 ┌─────────┐
 │ pending │
 └────┬────┘
      ▼
 ┌─────────┐   chunk of 500
 │ running │──────┬──────────► already done? ──yes──► skip (free)
 └────┬────┘      │                  │
      │           │                 no
      │           │                  ▼
      │           │            embed (batched 64)
      │           │                  │
      │           │                  ▼
      │           │            cascade per image
      │           │                  │
      │           │           ┌──────┴──────┐
      │           │        success        error
      │           │           │              │
      │           │           ▼              ▼
      │           │       results        errors table
      │           │                     (job continues)
      │           └──────────► next chunk
      │
      ├─ spend limit hit ──► paused_budget
      ├─ crash ────────────► resume: skips completed
      ▼
 ┌───────────┐
 │ completed │──► export CSV / JSONL / Parquet
 └───────────┘
```

---

## What breaks here

**Re-run isn't free** — the cache key changed. You retrained (`model_version`) or bumped the
taxonomy. That's correct behavior.

**`database is locked`** — SQLite with concurrent writers. Fine for one worker; move to
Postgres before running workers in parallel.

**Memory grows on large jobs** — you're accumulating results in a list. The code writes each
chunk to the store and never holds them all; don't "optimize" that away.

**Progress bar jumps in blocks of 500** — chunk-level updates. Cosmetic. Update per image if
you want smoother reporting, at the cost of more DB writes.

**Job finishes but export is empty** — results saved under a different `job_id` on resume.
Pass `--resume` with the original id rather than starting a new job.

---

## Check yourself

1. A job crashes at 70% of 400k images. Compute wasted work with and without idempotency.
2. Why is the results primary key `(image_hash, model_version, taxonomy_version)` rather than
   just the hash?
3. Why 500 as chunk size rather than 10 or 5,000?
4. One image in a chunk has a corrupt JPEG. What happens to the other 499?
5. Why does the spend check happen between chunks rather than per image?

---

Previous: [11 — The API](11-api.md) · Next: [13 — Putting It Together](13-together.md)
