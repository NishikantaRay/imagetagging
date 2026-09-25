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
   Reviewers can correct or reject each value. Corrections are keyed
   `${garmentId}:${attribute}` and, on saved runs, persisted to the set.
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

## Content studio (sample data)

Every run, in Demo or Real AI mode, gets a set of content features. The
content is **sample output**, generated in the browser by
[lib/enrich.ts](../web/src/lib/enrich.ts) from each product's tags using
templates and a seed. It is deterministic (the same product always gets the
same text), it follows reviewer corrections (fix a tag and the title
changes), and it leaves out abstained tags. No model writes it, and it never
calls the API.

In the product view, tabs next to **Tags**:

| Tab | What it shows |
|---|---|
| Copy | Product title, description and key features. Brand name and tone (neutral, premium, playful) are adjustable |
| SEO & search | Meta title (60) and description (155) with character counters, URL slug, keywords, site-search tags (shopper vocabulary), and FAQs with `FAQPage` JSON-LD |
| Images | Per image: shot type, presentation, background, crop, and alt text (125). Also an **image editor** that really crops, zooms and resizes in a canvas and downloads a PNG (square, crop to garment, zoom 2×; 1600/800/400 px). "White background" is only a brightness lift, not a cut-out |
| Languages | Title and tags in French, German, Spanish and Italian, from a small word list. Words it doesn't know stay in English |
| Channels | Titles for Shopify, Amazon, Zalando and Google Merchant Center with each channel's length limit, plus the attributes a channel needs but the product lacks |
| PIM & fields | Tags mapped to PIM field and value codes, and **smart fields** computed by rules (season, care group, layering, dress code, filter colour) |

**Every generated value is editable** on the product, with **Reset** back
to the generated value:

- Text: title, description, meta title and description, URL slug, alt text,
  translated titles, and channel titles and descriptions
- Lists (chips; type and press Enter or comma to add, × or Backspace to
  remove): key features, keywords, site-search tags, translated tags
- FAQs: edit, add or remove questions; the JSON-LD follows
- Shot details: shot, presentation, background and crop are dropdowns
- PIM values and smart-field values: inline inputs

Edited fields show a periwinkle stripe and approved ones a green stripe.
Edits and approvals are held in memory for the run and cleared by **Start
over** or a new run.

**Configure** (on every content tab) opens the content rules, which apply to
all products. They are saved in the browser (`localStorage`,
`ce-content-rules`):

| Rule | Effect |
|---|---|
| Brand, tone | Brand name in titles; neutral, premium or playful copy |
| Product title | Which words make the title and in what order: brand, colour, pattern, fit, length, fabric, sleeve, neckline, garment |
| Meta title ending | Suffix, with `{brand}` replaced (default ` \| {brand}`) |
| Meta description closing line | Default `Free returns.` |
| Slug ends with SKU | On by default |
| Languages | Which of French, German, Spanish, Italian to generate |
| Channels | Which channels to generate, and each one's title length limit |
| PIM field names | Target field name per tag, e.g. `color` → `Farbe` |

A product's own edits always win over the rules. Readiness counts only the
languages and channels that are switched on.

- **Catalog health** (above the product grid) shows KPIs (tags filled,
  auto-accepted, needs a person, content approved, estimated time saved at 6
  min per product) and a *gap fill* chart. The chart's "supplier feed" bars
  are **seeded sample numbers**, not measurements.
- **Integrations** (header) lists sample connectors (Shopify, WooCommerce,
  Adobe Commerce, Akeneo, Salsify, inriver, Bynder, Algolia, Google Merchant
  Center, S3). Connect and Sync are simulated: nothing is sent anywhere. The
  connected state is kept in `localStorage` (`ce-integrations`).
- **The sample catalog opens automatically.** The first time `/app` loads in
  Demo mode with nothing on screen, it loads seven bundled photos (two SKUs,
  an on-model shot, and a size chart that gets gated) and tags them, so the
  console opens in a working state. A banner says it's the sample, with
  **Upload your own photos**. Sample runs are never saved to a set. **Or try
  the sample catalog** on the upload screen loads it again.
- **Ready to publish.** Each product gets a 0–100 readiness score
  ([lib/readiness.ts](../web/src/lib/readiness.ts)): settled tags weigh 40%,
  copy and SEO 15% each, alt text 12%, and languages, channels and PIM 6% each.
  It's shown in the product header (with a checklist that jumps to each tab),
  as badges on the tabs (`3 to review`, `2/3`, ✓) and on every grid card. The
  grid filters by **All / Needs attention / Ready** and sorts least-ready
  first by default.
- **Catalog page** (`/app?view=catalog`, **Catalog** in the header). A
  page of its own with a **Table / Cards** switch (table by default,
  remembered in `localStorage` as `ce-catalog-layout`), search, the readiness
  filter and sort. Clicking a product opens it in the Workspace. The
  Workspace itself keeps Catalog health and the product cards, with an
  **Open catalog table →** link. Every view has its own URL (`?view=catalog`,
  `sets`, `integrations`), so pages can be linked and Back works.
  - *Cards* show the photo, readiness, and up to four key values of the main
    garment (colour, pattern, length, fabric…). Corrected values are shown in
    periwinkle, and values that need review get an amber dot.
  - *Table* ([CatalogTable.tsx](../web/src/components/CatalogTable.tsx)) has
    **one row per garment and one column per attribute**. Each cell shows its
    value with a status dot: auto-accepted, needs review, abstained,
    corrected or rejected. `—` means not found, and `n/a` means the
    attribute doesn't apply to that garment. Click a cell to pick a new
    value, **Reject** it, or **Undo**. This is the same correction as in the
    product view, so it updates readiness and content, and it saves to the
    set. Column headers show how many rows are filled (`9/11`). **Columns**
    hides and shows attributes, and search matches SKU, garment or any value.
    The product column stays pinned while the table scrolls sideways.
- **Navigation.** The header splits navigation (Workspace, Catalog, Saved
  sets, Integrations) from utilities (mode, Fields, Keys, account, theme). Product
  photos stay pinned on wide screens while the tabs scroll.
- **Export → content** downloads a JSON file with every product's generated
  content, your edits applied, the list of approved fields, and
  `"sample": true`.

## Saved sets

Signed-in users' results are saved on the server
([SetsPanel.tsx](../web/src/components/SetsPanel.tsx)). Signed-out Demo runs
happen in the browser and are never saved.

- **Save to.** Above the Tag button, choose **New set** (optionally named;
  the default name is `Run <date time>`) or any existing set.
- **Sets** (header button) lists every set with product and image counts and
  its auto-accept rate. From there you can open, rename or delete a set.
- **Opening a set** loads its products and corrections, and points each image
  at its API URL under its server id (`useUploads.loadRemote`, with no
  24-image cap). Nothing is downloaded up front; the browser fetches an image
  when it is shown. These images can't be re-tagged, and switching mode
  closes the set.
- **Corrections** on a saved run are written to the server as they happen
  (`PUT`/`DELETE /v1/sets/:id/corrections`), so review can stop and pick up
  later.
- **Add images** (on a saved run) returns to intake with the current set
  preselected, so the next upload is appended to it.
- **Start over** clears the screen and resets the target to a new set.

## Accounts, keys and fields

| UI | Component | API |
|---|---|---|
| Sign in / sign up | `AuthPanel` | `/v1/auth/*` |
| Provider setup wizard: pick, paste, verify | `SetupFlow` | `POST /v1/keys`, then `POST /v1/verify` |
| Settings: provider, model, stored keys | `SettingsDialog` | `/v1/keys`, `/health` |
| SDK keys (secret shown once) | `SdkKeys` | `/v1/api-keys` |
| Field editor + prompt, with templates | `FieldEditor` | `/v1/schema` |

**Signed-out field edits** are saved in `localStorage` (`ce-schema`) and used
by the in-browser engine. At sign-in they are saved as the account's schema
(`PUT /v1/schema`), so server runs use them too, and the local copy is cleared.
If that save fails validation, the console shows the reason and keeps the
local copy, which the field editor loads so it can be fixed and saved.
Signed-in saves go straight to the account and don't touch `localStorage`.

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
│  ├─ SetsPanel.tsx      saved sets list + "Save to" picker
│  ├─ ContentStudio.tsx  Copy / SEO / Images / Languages / Channels / PIM tabs
│  ├─ ImageEditor.tsx    canvas crop, zoom and resize with PNG download
│  ├─ CatalogDashboard.tsx, IntegrationsPanel.tsx
│  ├─ HeroAnimation, EntryCards, graphics/Diagrams   (landing page)
│  └─ ThemeProvider, ThemeToggle, Logo, primitives
└─ lib/
   ├─ apiClient.ts       every HTTP call + wire→UI adapter
   ├─ types.ts           UI domain types
   ├─ taxonomy.ts, defaultFields.ts, garments.ts, fieldTemplates.ts
   ├─ extract.ts, detect.ts, color.ts, product.ts, grouping.ts   (Demo engine)
   ├─ enrich.ts          sample content generator (titles, SEO, alt text, FAQs, i18n, channels, PIM)
   ├─ exportResults.ts, localSchema.ts, useUploads.ts, useMode.ts, hues.ts
```

## Legacy prototype (`demo/`)

[demo/index.html](../demo/index.html) and [demo/app.js](../demo/app.js) are
the original zero-build prototype: a single page with its own copy of the
taxonomy and a fully client-side mock (model label `heads-2026.09-r3`).
Open `demo/index.html` directly in a browser. It does not talk to the API.
It is superseded by `web/` and kept for reference.
