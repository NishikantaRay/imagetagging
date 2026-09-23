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

Full documentation: [docs/web-console.md](../docs/web-console.md). It covers
the modes, the Demo engine, the review and export flow, and a code map.
