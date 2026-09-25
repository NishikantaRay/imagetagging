# Configuration

## API (`api/`)

At startup the API loads `api/.env` if it exists ([api/src/env.ts](../api/src/env.ts),
using Node's `process.loadEnvFile`). Variables already set in the real
environment win over the file. The file is optional; exporting the variables
in your shell works as well.

```bash
cd api
cp .env.example .env     # every key starts empty; fill in the ones you use
npm run dev
```

An empty provider key (`ANTHROPIC_API_KEY=`) counts as unset, so that
provider is disabled rather than called with a blank key.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Listen port |
| `CORS_ORIGIN` | reflect any origin | Allowed browser origin. Set it to the console URL (for example `http://localhost:3000`). Credentials are always allowed |
| `MASTER_KEY` | unset | **Turns on accounts, sessions, SDK keys and BYOK storage.** It signs the JWTs and derives the AES-256-GCM key. A 64-char hex string is used as raw bytes; anything else is SHA-256 hashed. Generate one with `openssl rand -hex 32` |
| `ANTHROPIC_API_KEY` | unset | Server-wide Anthropic key |
| `OPENAI_API_KEY` | unset | Server-wide OpenAI key |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` | unset | Server-wide Gemini key (either name works) |
| `USERS_PATH` | `.data/users.json` | Accounts |
| `API_KEYS_PATH` | `.data/api-keys.json` | SDK key hashes |
| `KEYSTORE_PATH` | `.data/keys.json` | Encrypted provider keys |
| `SCHEMA_PATH` | `.data/schemas.json` | Per-user fields and prompts |
| `DB_PATH` | `.data/hanger.db` | SQLite database for saved result sets |
| `IMAGES_DIR` | `.data/images` | Image files for saved sets, named by SHA-256 |
| `NODE_ENV` | — | `production` marks the session cookie `Secure` (HTTPS only) |

Relative paths resolve against the API's **working directory**. Files are
created on first write with mode `0600`.

### What `MASTER_KEY` changes

| | Without `MASTER_KEY` | With `MASTER_KEY` |
|---|---|---|
| Register / login | `503 configuration_error` | Works |
| Bearer / cookie auth | Ignored, everyone is anonymous | Enforced |
| BYOK `/v1/keys` | `503` | Works |
| Provider keys | Env vars (open to everyone) or `x-provider-key` | Env vars for signed-in callers only, per-user stored keys, or `x-provider-key` |
| Jobs listing | Everyone sees the anonymous jobs | Each caller sees their own |
| Saved result sets | Not available (no accounts) | Signed-in runs are saved |
| Fields | Defaults only | Per-user `/v1/schema` |

> **Rotating `MASTER_KEY`** invalidates every session, and stored BYOK keys
> can no longer be decrypted: `useKey()` fails closed and the provider shows as
> not ready. Users must re-enter their keys. SDK keys (hashed, not encrypted)
> and passwords are unaffected.

### Startup log

```
[api] listening on :4000
[api] providers from env: anthropic, openai | default: anthropic
[api] key storage: enabled (AES-256-GCM)
```

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | `tsx watch src/server.ts`, which reloads on change |
| `npm run build` | `tsc` → `dist/` |
| `npm start` | `node dist/server.js` |
| `npm run typecheck` | `tsc --noEmit` |

There are no automated tests yet (`npm test` is a placeholder).

## Web console (`web/`)

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | API base URL. Inlined at **build** time, so rebuild after changing it |

## SDK

| Variable | Default | Purpose |
|---|---|---|
| `HANGER_API_KEY` | — | Used when `apiKey` is not passed |
| `HANGER_BASE_URL` | `http://localhost:4000` | Used when `baseUrl` is not passed |

## Deployment notes

- Run a **single API instance**. Jobs live in memory and the JSON stores have
  no locking, so two instances would each have their own jobs and could
  overwrite each other's files.
- The API needs **Node 22.5+** (for `node:sqlite`).
- Put the `.data/` directory on a persistent volume and back it up. It holds
  the database, image files and JSON stores. Back up the `.db`, `-wal` and
  `-shm` files together, or use `sqlite3 hanger.db ".backup out.db"`. Treat the
  backup as sensitive: it holds password hashes and encrypted keys.
- For a cross-site console (a different registrable domain from the API),
  `sameSite: 'lax'` cookies will **not** be sent on `fetch`. Host the console
  and API on the same site, or change the cookie policy.
- Terminate TLS in front of the API and set `NODE_ENV=production`.
