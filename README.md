# Hanger — Catalog Enrichment Engine

Hanger turns apparel product photos into structured, normalized catalog
attributes, such as neckline, sleeve length, pattern and colour family. Every
value is an id from a versioned taxonomy, never free text. Each value comes with
a confidence and a routing status (`auto_accept`, `needs_review`, `abstain`),
so a catalog team can write the confident values straight through and send the
rest to a person.

The product spec lives in [FEATURES.md](FEATURES.md). This repository is a
working implementation of the spec's early phases: a multi-provider vision API,
a typed SDK and a web console.

## What it does

| | Real (API + model) | Sample data (generated locally) |
|---|---|---|
| **Tagging** | Garments and taxonomy attributes per photo, merged across a product's photos, with confidence and `auto_accept` / `needs_review` / `abstain` routing | Demo mode in the console |
| **Review** | Correct or reject any tag; corrections are saved on result sets | — |
| **Result sets** | Named, saved collections of tagged products with their photos (SQLite) | — |
| **Content** | — | Titles, descriptions, SEO fields and slug, keywords, search tags, FAQs with JSON-LD, alt text, shot details, 4 languages, 4 marketplace channels, PIM mapping, smart fields. Every value is editable; the rules are configurable |
| **Workflow** | — | Ready-to-publish score per product, approvals, catalog health dashboard, image crop/zoom/resize, sample integrations |

The console opens on a bundled sample catalog, so every feature can be
tried without uploading anything or setting up a key.

## Repository layout

| Path | What it is | Stack |
|---|---|---|
| [api/](api/) | The tagging service: auth, BYOK key storage, extraction, multi-image merge, and sync and batch endpoints | Node 18+, Express 5, TypeScript |
| [sdk/](sdk/) | `@hanger/sdk` 0.2.1: typed client for every endpoint, batch-job polling, and the local sample-content generator | TypeScript, zero runtime deps |
| [web/](web/) | Landing page and the tagging console at `/app` | Next.js 15, React 19, Tailwind 4 |
| [demo/](demo/) | The original single-file prototype (static HTML + JS, fully client-side) | Vanilla JS |
| [docs/](docs/) | Detailed documentation (start below) | — |

## Quick start

You can run everything with no provider keys. The API falls back to a
deterministic `mock` provider, and the console has an in-browser Demo mode.

```bash
# 1. API on :4000
cd api
cp .env.example .env          # optional: add provider keys and a MASTER_KEY (loaded at startup)
npm install
npm run dev

# 2. Console on :3000
cd ../web
npm install
npm run dev                   # open http://localhost:3000/app
```

Tag a product from the command line:

```bash
curl -X POST http://localhost:4000/v1/tag \
  -F images=@AW24-1042_front.jpg \
  -F images=@AW24-1042_back.jpg
```

Both files share the stem `AW24-1042`, so they merge into **one** product.

To enable accounts, stored keys and SDK keys, set `MASTER_KEY`
(`openssl rand -hex 32`). See [docs/configuration.md](docs/configuration.md).

## Documentation

| Doc | Read it when you want to… |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Understand how a request becomes attributes: grouping, extraction, normalization, merge, routing |
| [docs/api-reference.md](docs/api-reference.md) | Call the HTTP API directly: every endpoint, payload, status code and error |
| [docs/taxonomy-and-fields.md](docs/taxonomy-and-fields.md) | Learn the attribute vocabulary and thresholds, or define custom fields and prompts |
| [docs/providers.md](docs/providers.md) | Choose between Anthropic, OpenAI, Gemini and the mock, or add a new provider |
| [docs/sdk.md](docs/sdk.md) | Integrate from TypeScript/Node with `@hanger/sdk` |
| [docs/web-console.md](docs/web-console.md) | Work on or operate the Next.js console |
| [docs/configuration.md](docs/configuration.md) | Set environment variables and understand on-disk data |
| [docs/security.md](docs/security.md) | Review auth, key handling and trust boundaries |
| [docs/known-issues.md](docs/known-issues.md) | See current gaps between the code, the spec and production readiness |

Package-level READMEs: [api/README.md](api/README.md), [sdk/README.md](sdk/README.md),
[web/README.md](web/README.md).

## Status

This is a prototype. Signed-in users' results are saved as named **result
sets** in SQLite (`api/.data/hanger.db`, with images alongside it).
Accounts and keys are still JSON files under `api/.data/`, batch job status is
held in memory, and confidence is the model's self-report (it is not yet fit
against a labelled set). The API needs **Node 22.5+**. [docs/known-issues.md](docs/known-issues.md)
lists the gaps.
