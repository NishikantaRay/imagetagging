# Web console

A Next.js 15 (App Router) + React 19 + Tailwind 4 app in [web/](../web/).

| Route | File | What it is |
|---|---|---|
| `/` | [src/app/page.tsx](../web/src/app/page.tsx) | Marketing landing page with the hero animation and diagrams |
| `/app` | [src/app/app/page.tsx](../web/src/app/app/page.tsx) → [DemoPanel](../web/src/components/DemoPanel.tsx) | The tagging console |

```bash
cd web
npm install
NEXT_PUBLIC_API_URL=http://localhost:4000 npm run dev   # :3000
npm run build && npm start                              # production
npm run lint
```

`NEXT_PUBLIC_API_URL` is the **only** config, and it is baked in at build
time. The API must allow the console's origin: set `CORS_ORIGIN` on the API
to the console URL. Credentials are always sent (`credentials: 'include'`),
so the session cookie works.

## Modes

The console has a **Demo / Real AI** switch in the header. The choice is saved
in `localStorage` under `ce-mode`.

| Mode | Signed out | Signed in |
|---|---|---|
| **Demo** | In-browser engine, no network | Server `mock` provider, so the user's saved custom fields apply |
| **Real AI** | Prompts sign-in first (keys belong to accounts) | The selected provider with the user's BYOK or env key. Opens provider setup if none is ready |

If a server call fails, the console shows the error and falls back to the
in-browser engine so the page never ends up empty.

### The in-browser Demo engine

This is a self-contained re-implementation of the pipeline in
[src/lib/](../web/src/lib/), so the console works as a static page:

| Step | File | Real or simulated |
|---|---|---|
| Grouping by SKU stem | `grouping.ts` | Real, same idea as the server |
| Quality gating | `extract.ts` `gateImage` | Aspect ratio > 2.2 or < 0.4 → `size_chart`; shortest side < 256 px → `low_resolution`; repeat hash → `near_duplicate`. The other flags are random (about 10%) |
| Image role | `extract.ts` | Simulated: the first image is `primary`, the rest random |
| Colour | `color.ts` | **Real**: samples pixels in the garment box, converts to CIE Lab and bins to the nearest family, with confidence from the gap to the runner-up |
| Other attributes | `extract.ts`, `detect.ts` | Simulated. Seeded by an FNV-1a hash of the image bytes (mulberry32 RNG), so they are deterministic |
| Merge | `product.ts` | Real, a confidence-weighted merge over detections |

Do not present Demo-mode values (other than colour) as model output.

## Main flows

1. **Intake.** Drag and drop or pick files (max 24, max 8 per product,
   [useUploads.ts](../web/src/lib/useUploads.ts)). Each file is decoded to read
   its size and hash. The pending product grouping is shown before running.
2. **Run.** The console calls `tagImages()` in
   [apiClient.ts](../web/src/lib/apiClient.ts), which posts to `/v1/tag`
   and **adapts the wire format** into the UI's `Product` / `Detection` /
   `ImageResult` types. The server's `img_00N` ids are mapped back to the
   local upload ids by filename. If every image fails with an auth-like error,
   the console shows "rejected the API key".
3. **Review.** A product grid, then a gallery with bounding boxes
   (`ImageCanvas`) and the attribute list (`AttributeList`, `EditableChip`).
   Reviewers can correct or reject each value. Corrections are held in memory
   per run, keyed `${garmentId}:${attribute}`.
4. **Export.** CSV or JSON via [exportResults.ts](../web/src/lib/exportResults.ts),
   with corrections folded in:

   | Column | Notes |
   |---|---|
   | `product`, `garment`, `attribute` | The attribute label, not its id |
   | `value` | Display text. Multi-valued attributes are joined with `; ` |
   | `confidence` | 2 decimals |
   | `status` | `auto_accept` / `needs_review` / `abstain` / `corrected` / `rejected` |
   | `source` | `vlm` / `classifier` / `human` |
   | `evidence_image`, `corrected` | `corrected` is `yes`/`no` |

   Rejected values are exported with an **empty** value instead of being
   dropped, so a PIM import clears the stale field.

## Accounts, keys and fields

| UI | Component | API |
|---|---|---|
| Sign in / sign up | `AuthPanel` | `/v1/auth/*` |
| Provider setup wizard: pick, paste, verify | `SetupFlow` | `POST /v1/keys`, then `POST /v1/verify` |
| Settings: provider, model, stored keys | `SettingsDialog` | `/v1/keys`, `/health` |
| SDK keys (secret shown once) | `SdkKeys` | `/v1/api-keys` |
| Field editor + prompt, with templates | `FieldEditor` | `/v1/schema` |

**Signed-out field edits** are saved in `localStorage` (`ce-schema`) and used
by the in-browser engine. `lib/localSchema.ts` has a `mergeLocalInto()` helper
meant to carry those edits into the server schema at sign-in, but nothing
calls it yet, so today they stay browser-only (see
[known-issues.md](known-issues.md)).

The theme (light/dark/system) is saved under `ce-theme`. An inline script
applies it before hydration so the page doesn't flash.

## Code map

```
web/src/
├─ app/                  layout, landing page, /app route, globals.css (design tokens)
├─ components/
│  ├─ DemoPanel.tsx      console shell, run orchestration, intake, results
│  ├─ ProductGrid / ProductGallery / ImageCanvas / AttributeList / EditableChip
│  ├─ AuthPanel / SetupFlow / SettingsDialog / SdkKeys / FieldEditor
│  ├─ HeroAnimation, EntryCards, graphics/Diagrams   (landing page)
│  └─ ThemeProvider, ThemeToggle, Logo, primitives
└─ lib/
   ├─ apiClient.ts       every HTTP call + wire→UI adapter
   ├─ types.ts           UI domain types
   ├─ taxonomy.ts, defaultFields.ts, garments.ts, fieldTemplates.ts
   ├─ extract.ts, detect.ts, color.ts, product.ts, grouping.ts   (Demo engine)
   ├─ exportResults.ts, localSchema.ts, useUploads.ts, useMode.ts, hues.ts
```

## Legacy prototype (`demo/`)

[demo/index.html](../demo/index.html) and [demo/app.js](../demo/app.js) are
the original zero-build prototype: a single page with its own copy of the
taxonomy and a fully client-side mock (model label `heads-2026.09-r3`).
Open `demo/index.html` directly in a browser. It does not talk to the API.
It is superseded by `web/` and kept for reference.
