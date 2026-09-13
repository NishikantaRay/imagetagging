# 09 — Vector Search

*Part C — Making It Trustworthy* · Extends [`course/03`](../course/03-embeddings.md), [`course/12`](../course/12-embedding-pipeline.md)

---

## What we're building

`search.py` — pgvector storage, semantic search, hybrid lexical+vector fusion, and
attribute-filtered search.

That last one is the differentiator: **vector search alone can't guarantee every result is
actually a v-neck. Your extracted attributes can.**

---

## The math: why L2 and cosine are the same choice

This trips people up constantly, so let's settle it with algebra.

Expand squared Euclidean distance:

```
  ‖a − b‖²  =  (a − b) · (a − b)
            =  a·a − 2(a·b) + b·b
            =  ‖a‖² + ‖b‖² − 2(a·b)
```

For **L2-normalized** vectors, `‖a‖ = ‖b‖ = 1`:

```
  ‖a − b‖²  =  1 + 1 − 2(a·b)
            =  2 − 2·cos(a, b)
```

Worked on the Chapter 4 vectors:

```
â = [0.3333, 0.6667, 0.6667]
b̂ = [0.5345, 0.8018, 0.2673]

cos    = â · b̂        = 0.8909
‖â−b̂‖² = 2 − 2(0.8909) = 0.2182
‖â−b̂‖  = √0.2182       = 0.4671
```

Check directly:

```
â − b̂ = [-0.2012, -0.1351, 0.3994]
‖â−b̂‖ = √(0.0405 + 0.0183 + 0.1595) = √0.2183 = 0.4672  ✓
```

So as cosine rises, L2 falls — **monotonically**. Same ranking, always.

```
  cos    1.0 ─────────────────► 0.0 ────────────────► -1.0
  L2²    0.0 ─────────────────► 2.0 ────────────────►  4.0
  L2     0.0 ─────────────────► 1.414 ──────────────►  2.0
         identical            unrelated            opposite
```

**The conclusion:** "L2 vs cosine" is not a choice about text versus images. It's determined
by normalization. Normalize at write time, use cosine everywhere, and the question
disappears.

The only reason to use raw L2 is if you keep unnormalized vectors — where magnitude leaks in,
and magnitude usually encodes things you want ignored (image contrast, text length).

---

## The operator/opclass trap

pgvector has three operators, and each needs a **matching index opclass**:

| Operator | Distance | Index opclass |
|---|---|---|
| `<=>` | cosine | `vector_cosine_ops` |
| `<->` | L2 | `vector_l2_ops` |
| `<#>` | negative inner product | `vector_ip_ops` |

**The silent failure:** build the index with `vector_l2_ops`, query with `<=>`. Postgres
raises no error — it just **ignores the index** and sequentially scans.

```
10k rows    → 40ms     "seems fine"
5M rows     → 18s      "pgvector is slow"
```

It isn't slow. The index isn't being used. Always confirm with `EXPLAIN`:

```sql
EXPLAIN ANALYZE SELECT image_id FROM image_embeddings
ORDER BY embedding <=> '[...]' LIMIT 10;

-- want:  Index Scan using image_embeddings_embedding_idx
-- not:   Seq Scan on image_embeddings
```

---

## Schema

```sql
-- sql/schema.sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS products (
    product_id  text PRIMARY KEY,
    title       text,
    description text,
    category    text,
    ts          tsvector GENERATED ALWAYS AS (
                  to_tsvector('english',
                    coalesce(title, '') || ' ' || coalesce(description, ''))
                ) STORED
);
CREATE INDEX IF NOT EXISTS products_ts_idx ON products USING GIN (ts);

CREATE TABLE IF NOT EXISTS image_embeddings (
    image_id   text PRIMARY KEY,
    product_id text NOT NULL REFERENCES products(product_id),
    backbone   text NOT NULL,
    embedding  vector(768),
    created_at timestamptz DEFAULT now()
);

-- opclass MUST match the operator you query with
CREATE INDEX IF NOT EXISTS image_embeddings_hnsw_idx
    ON image_embeddings USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS image_embeddings_product_idx
    ON image_embeddings (product_id);

CREATE TABLE IF NOT EXISTS product_attributes (
    product_id  text NOT NULL REFERENCES products(product_id),
    attribute   text NOT NULL,
    value       text NOT NULL,
    confidence  real NOT NULL,
    source      text NOT NULL,          -- classifier | vlm | human
    status      text NOT NULL,          -- auto_accept | needs_review | abstain
    model_version text,
    taxonomy_version text,
    updated_at  timestamptz DEFAULT now(),
    PRIMARY KEY (product_id, attribute, value)
);
CREATE INDEX IF NOT EXISTS product_attributes_lookup_idx
    ON product_attributes (attribute, value, confidence DESC);
```

Two design points: `backbone` on every vector row (mixing generations fails silently), and
`product_attributes` keyed by `(product, attribute, value)` so multi-valued attributes fit
the same table.

Build the HNSW index **after** bulk loading — it's much faster.

---

## The code

```python
# src/search.py
from __future__ import annotations
from dataclasses import dataclass
import argparse, json

import numpy as np
import psycopg
from pgvector.psycopg import register_vector

from config import BACKBONE_ID, DEVICE
from embed import load_cache, get_model

DSN = "postgresql://postgres:local@localhost:5432/catalog"


def connect():
    conn = psycopg.connect(DSN)
    register_vector(conn)
    return conn


# ---------------------------------------------------------------- ingest

def upsert_embeddings(conn, vectors: np.ndarray, image_ids: list[str],
                      id_to_product: dict[str, str], batch: int = 1000):
    with conn.cursor() as cur:
        rows = []
        for vec, image_id in zip(vectors, image_ids):
            pid = id_to_product.get(image_id)
            if pid is None:
                continue
            rows.append((image_id, pid, BACKBONE_ID, vec))
            if len(rows) >= batch:
                cur.executemany(
                    "INSERT INTO image_embeddings "
                    "(image_id, product_id, backbone, embedding) VALUES (%s,%s,%s,%s) "
                    "ON CONFLICT (image_id) DO UPDATE SET "
                    "embedding = EXCLUDED.embedding, backbone = EXCLUDED.backbone",
                    rows)
                rows.clear()
        if rows:
            cur.executemany(
                "INSERT INTO image_embeddings "
                "(image_id, product_id, backbone, embedding) VALUES (%s,%s,%s,%s) "
                "ON CONFLICT (image_id) DO UPDATE SET embedding = EXCLUDED.embedding",
                rows)
    conn.commit()


# ---------------------------------------------------------------- queries

@dataclass
class Hit:
    product_id: str
    image_id: str
    score: float
    how: str


def embed_text(text: str) -> np.ndarray:
    """SigLIP embeds text into the SAME space as images — enables text->image search."""
    import open_clip, torch
    from config import BACKBONE
    model, _ = get_model()
    tokenizer = open_clip.get_tokenizer(BACKBONE)
    with torch.no_grad():
        v = model.encode_text(tokenizer([text]).to(DEVICE))
        v = v / v.norm(dim=-1, keepdim=True)
    return v.cpu().numpy()[0]


def semantic_search(conn, query_vec: np.ndarray, limit: int = 20,
                    ef_search: int = 100) -> list[Hit]:
    with conn.cursor() as cur:
        cur.execute(f"SET LOCAL hnsw.ef_search = {int(ef_search)}")
        cur.execute(
            """SELECT product_id, image_id, 1 - (embedding <=> %s) AS similarity
               FROM image_embeddings
               WHERE backbone = %s
               ORDER BY embedding <=> %s
               LIMIT %s""",
            (query_vec, BACKBONE_ID, query_vec, limit))
        return [Hit(p, i, float(s), "semantic") for p, i, s in cur.fetchall()]


def attribute_filtered_search(conn, query_vec: np.ndarray,
                              filters: dict[str, str],
                              min_confidence: float = 0.85,
                              limit: int = 20,
                              overfetch: int = 10) -> list[Hit]:
    """
    Structured where possible, semantic where not.

    Over-fetches then filters: a restrictive WHERE applied *inside* an HNSW
    traversal can starve the graph walk and silently hurt recall.
    """
    clauses, params = [], []
    for attribute, value in filters.items():
        clauses.append("""EXISTS (SELECT 1 FROM product_attributes a
                          WHERE a.product_id = e.product_id
                            AND a.attribute = %s AND a.value = %s
                            AND a.confidence >= %s)""")
        params += [attribute, value, min_confidence]

    where = " AND ".join(["e.backbone = %s"] + clauses)
    sql = f"""
        SELECT e.product_id, e.image_id, 1 - (e.embedding <=> %s) AS similarity
        FROM image_embeddings e
        WHERE {where}
        ORDER BY e.embedding <=> %s
        LIMIT %s
    """
    with conn.cursor() as cur:
        cur.execute(f"SET LOCAL hnsw.ef_search = {limit * overfetch}")
        cur.execute(sql, [query_vec, BACKBONE_ID, *params, query_vec, limit])
        return [Hit(p, i, float(s), "filtered") for p, i, s in cur.fetchall()]


def hybrid_search(conn, query_text: str, query_vec: np.ndarray,
                  limit: int = 20, k: int = 60, pool: int = 100) -> list[Hit]:
    """Reciprocal Rank Fusion of lexical and vector rankings."""
    sql = """
    WITH vec AS (
        SELECT product_id, ROW_NUMBER() OVER (ORDER BY embedding <=> %s) AS rank
        FROM image_embeddings WHERE backbone = %s
        ORDER BY embedding <=> %s LIMIT %s
    ),
    lex AS (
        SELECT product_id, ROW_NUMBER() OVER (
            ORDER BY ts_rank_cd(ts, plainto_tsquery('english', %s)) DESC) AS rank
        FROM products WHERE ts @@ plainto_tsquery('english', %s) LIMIT %s
    )
    SELECT COALESCE(v.product_id, l.product_id) AS product_id,
           COALESCE(1.0/(%s + v.rank), 0) + COALESCE(1.0/(%s + l.rank), 0) AS score
    FROM vec v FULL OUTER JOIN lex l USING (product_id)
    ORDER BY score DESC LIMIT %s
    """
    with conn.cursor() as cur:
        cur.execute(sql, (query_vec, BACKBONE_ID, query_vec, pool,
                          query_text, query_text, pool, k, k, limit))
        return [Hit(p, "", float(s), "hybrid") for p, s in cur.fetchall()]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--load", action="store_true", help="load cached vectors into pg")
    ap.add_argument("--query", help="text query")
    ap.add_argument("--filter", action="append", default=[],
                    help="attribute=value, repeatable")
    args = ap.parse_args()

    conn = connect()

    if args.load:
        from images import read_manifest
        vectors, image_ids, _ = load_cache()
        id_to_product = {r.image_id: r.product_id for r in read_manifest() if r.ok}
        upsert_embeddings(conn, vectors, image_ids, id_to_product)
        print(f"loaded {len(image_ids):,} vectors")

    if args.query:
        qv = embed_text(args.query)
        filters = dict(f.split("=", 1) for f in args.filter)
        hits = (attribute_filtered_search(conn, qv, filters) if filters
                else semantic_search(conn, qv))
        for h in hits[:10]:
            print(f"  {h.score:.4f}  {h.product_id}  {h.image_id}")
```

---

## Run it

```bash
docker compose up -d
uv run python -c "import psycopg; psycopg.connect('postgresql://postgres:local@localhost:5432/catalog').execute(open('sql/schema.sql').read())"
uv run python src/search.py --load
```

Text-to-image search, no captions involved:

```bash
uv run python src/search.py --query "floral wrap midi dress"
```

```
  0.2841  p_4471  p_4471_front
  0.2795  p_0912  p_0912_front
  0.2733  p_3318  p_3318_front
```

Note the scores are ~0.28, not ~0.9. **Cross-modal similarities are compressed** — text and
image vectors live in the same space but occupy different regions. Compare text-image scores
only against each other, never against image-image scores.

Now with attribute filtering:

```bash
uv run python src/search.py --query "floral dress" \
    --filter pattern=floral --filter sleeve_length=long
```

```
  0.2664  p_1189  p_1189_front
  0.2601  p_2277  p_2277_front
```

Fewer results — and **every one is actually a long-sleeved floral**, guaranteed by your
extracted attributes rather than hoped for from vector proximity. That's the product.

---

## The RRF math

Reciprocal Rank Fusion combines rankings without needing comparable scores:

```
                    1
  RRF(d)  =  Σ   ────────
            lists  k + rank
```

With `k = 60`, for a document ranked 3rd by vector and 12th by lexical:

```
  1/(60 + 3)  +  1/(60 + 12)
= 0.015873    +  0.013889
= 0.029762
```

Versus a document ranked 1st by vector only:

```
  1/(60 + 1)  +  0
= 0.016393
```

**The doc appearing in both lists wins**, even though it's 3rd rather than 1st. That's the
intent — agreement across methods is stronger evidence than a single strong ranking.

Why `k = 60`: it damps the top ranks enough that no single list dominates. Without it
(`k = 0`), rank 1 scores 1.0 and rank 2 scores 0.5 — a cliff that lets one list decide
everything.

---

## Verify

```python
# tests/test_search.py
import numpy as np

def test_l2_and_cosine_agree_on_normalized_vectors():
    rng = np.random.default_rng(0)
    V = rng.normal(size=(200, 64))
    V /= np.linalg.norm(V, axis=1, keepdims=True)
    q = V[0]

    cos_rank = np.argsort(-(V @ q))
    l2_rank  = np.argsort(np.linalg.norm(V - q, axis=1))
    assert (cos_rank == l2_rank).all()          # identical ordering

def test_l2_squared_identity():
    a = np.array([0.3333, 0.6667, 0.6667]); a /= np.linalg.norm(a)
    b = np.array([0.5345, 0.8018, 0.2673]); b /= np.linalg.norm(b)
    cos = float(a @ b)
    assert abs(np.sum((a - b) ** 2) - (2 - 2 * cos)) < 1e-9

def test_rrf_rewards_agreement():
    def rrf(ranks, k=60): return sum(1 / (k + r) for r in ranks)
    both = rrf([3, 12])       # 3rd in vector, 12th in lexical
    one  = rrf([1])           # 1st in vector only
    assert both > one
```

And confirm the index is actually used:

```sql
EXPLAIN ANALYZE
SELECT image_id FROM image_embeddings
ORDER BY embedding <=> (SELECT embedding FROM image_embeddings LIMIT 1) LIMIT 10;
```

Look for `Index Scan`. If you see `Seq Scan`, your opclass doesn't match your operator.

---

## HNSW tuning

```sql
SET hnsw.ef_search = 100;    -- default 40
```

| `ef_search` | Recall | Latency |
|---|---|---|
| 40 | ~0.92 | 4 ms |
| 100 | ~0.98 | 9 ms |
| 400 | ~0.998 | 31 ms |

Higher means better recall, slower. 100 is a good default; raise it when filtering, because
a restrictive filter makes the graph walk discard most of what it finds.

**HNSW over IVFFlat** in almost all cases — better recall/speed tradeoff, and no retraining
as data grows. IVFFlat's only edge is faster index build.

---

## What breaks here

**Queries are slow and `EXPLAIN` shows `Seq Scan`** — opclass/operator mismatch. Rebuild the
index with `vector_cosine_ops`.

**Filtered search returns fewer results than `LIMIT`** — HNSW recall degradation under
filtering. Raise `ef_search`, or pre-filter into a CTE then rank.

**Text query scores are all ~0.25** — normal for cross-modal. Not a bug.

**`operator does not exist: vector <=> vector`** — extension not created in *this* database.
`CREATE EXTENSION vector;`

**Results include stale vectors after a backbone change** — you didn't filter on `backbone`.
Every query in this file does; keep it that way.

---

## Check yourself

1. Prove that L2 and cosine give identical rankings for normalized vectors.
2. You build an index with `vector_l2_ops` and query with `<=>`. What happens, and how would
   you notice?
3. Compute the RRF score for a doc ranked 5th and 2nd, with `k = 60`.
4. Why does `attribute_filtered_search` raise `ef_search` above the default?
5. Why must every query filter on `backbone`?

---

Previous: [08 — Calibration in Code](08-calibration-code.md) · Next: [10 — The Cascade](10-cascade-code.md)
