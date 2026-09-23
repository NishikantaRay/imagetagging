# Hanger web console

This Next.js 15 app holds the Hanger landing page (`/`) and the tagging
console (`/app`).

```bash
npm install
npm run dev          # http://localhost:3000
```

The console talks to the API at `NEXT_PUBLIC_API_URL` (default
`http://localhost:4000`). You can use it without the API: **Demo** mode runs a
deterministic in-browser engine. **Real AI** mode needs the API, an account
(`MASTER_KEY` set on the API) and a provider key.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |

What's in the console:
- **Workspace:** tag, review and correct, with a ready-to-publish score per
  product. It opens on the bundled sample catalog.
- **Content tabs** (sample data): Copy, SEO & search, Images (alt text, shot
  details, crop/zoom/resize), Languages, Channels, and PIM & fields. Every
  value is editable, and **Configure** sets the rules for all products.
- **Catalog health** dashboard, **Saved sets** (signed in), and sample
  **Integrations**.
- **Export:** CSV, JSON, or a content JSON file.

Full documentation: [docs/web-console.md](../docs/web-console.md). It covers
the modes, the Demo engine, the content studio, the review and export flow,
and a code map.
