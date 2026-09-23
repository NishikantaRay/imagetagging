# Catalog Enrichment API

Node/Express service that extracts taxonomy-constrained apparel attributes from
product photography using Claude vision, then merges every image of a product
into one attribute set.

## Run

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...   # without this, tagging returns 503
npm run dev                            # :4000
```

`npm run build && npm start` for the compiled build.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness, model id, and whether inference is configured |
| `POST` | `/v1/auth/register` | Create an account; sets an httpOnly session cookie |
| `POST` | `/v1/auth/login` | Sign in |
| `POST` | `/v1/auth/logout` | Clear the session |
| `GET` | `/v1/auth/me` | Current user, or null |
| `GET`/`POST`/`DELETE` | `/v1/keys` | Per-user provider keys (auth required) |
| `POST` | `/v1/verify` | Check a provider's credentials with one tiny image |
| `GET` | `/v1/taxonomy` | The versioned taxonomy and per-category applicability |
| `POST` | `/v1/tag` | Synchronous tagging (§3.1). `multipart/form-data`, repeated `images` fields |
| `POST` | `/v1/jobs` | Submit a batch (§3.2); returns `202` with a `job_id` |
| `GET` | `/v1/jobs/:id` | Status, progress, token usage, and partial results while running |
| `GET` | `/v1/jobs` | Recent jobs |

```bash
curl -X POST http://localhost:4000/v1/tag \
  -F images=@AW24-1042_front.jpg \
  -F images=@AW24-1042_back.jpg
```

Images are grouped into products by filename stem — `AW24-1042_front.jpg` and
`AW24-1042_back.jpg` are two views of one product.

## How extraction works

1. **Schema-constrained output.** Every attribute is an enum drawn from the
   taxonomy, passed via `output_config.format`, so the model cannot invent a
   value. Category applicability is enforced again server-side: a neckline
   returned for trousers is dropped.
2. **Calibrated confidence.** The prompt asks for honest confidence and for
   omission over guessing, since a wrong attribute poisons catalog search.
   Values route to `auto_accept` / `needs_review` / `abstain` by per-attribute
   threshold.
3. **Product-level merge.** Attributes are pooled across images with a
   confidence-weighted vote. Agreement raises confidence; a near-tie is flagged
   as a conflict and held back from auto-accept.
4. **Failure isolation.** One unreadable image records a per-image error and
   never fails the product or the job.

## Cost

One Claude call per image. The taxonomy block is marked `cache_control:
ephemeral`, so it is cached across calls rather than re-billed each time.

## Accounts

Email + password, hashed with scrypt and a per-user salt; the plaintext is
never stored. Sessions are JWTs in an httpOnly cookie signed with `MASTER_KEY`.

**API keys are strictly per-user** — one account cannot list, use, or delete
another's. Keys are encrypted AES-256-GCM at rest. Note the trust boundary:
`MASTER_KEY` lives on this server, so an operator with server access can
decrypt stored keys. Encryption protects the file at rest, not from the
operator.

## Limits

- 8 MB per image, 24 images per request
- Jobs are in-memory and expire after an hour — swap `JobStore` for Postgres or
  Redis to survive a restart
