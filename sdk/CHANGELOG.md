# Changelog

## 0.2.0 (2026-09-23)

**Breaking**
- `Attribute.values` is now `readonly string[]` (taxonomy ids), matching what
  the API sends. The `AttributeValue` type is removed.
- `toRows()` uses `display` for every attribute. It used to print
  `"undefined; undefined"` for multi-valued ones.

**Added**
- Saved sets: `listSets()`, `getSet()`, `createSet()`, `renameSet()`,
  `deleteSet()`, `deleteProduct()`, `getSetImage()`. The `tag()` options
  `setId`, `setName` and `save`, and `TagResponse.set`.
- Batch jobs: `submitJob()` (never retried), `getJob()`, `listJobs()`,
  `waitForJob()`.
- Review: `saveCorrection()`, `clearCorrection()`.
- Fields: `updateSchema()`, `resetSchema()`, `taxonomy()`.
- `generateContent()` and `defaultContentSettings()`: local sample content
  (titles, copy, SEO, FAQs, alt text, shot details, translations, channel
  titles, PIM mapping, smart fields) with configurable rules. No network call.

## 0.1.0

- First release: `tag()`, `health()`, `getSchema()`, `toRows()`,
  `needsReview()`, `collectAttributes()`, typed errors, retries and timeouts.
