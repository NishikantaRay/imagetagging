import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { db, tx } from './db.js';
import type { ProductResult } from './jobs.js';
import type { InputImage } from './pipeline.js';

/** Image bytes live on disk, named by content hash, so the same photo saved
 *  into several sets is stored once. The database holds the metadata. */
const IMAGES_DIR = process.env.IMAGES_DIR ?? '.data/images';

export interface ResultSet {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface SetListing extends ResultSet {
  product_count: number;
  image_count: number;
  summary: {
    attributes: number; auto_accept: number; needs_review: number; abstain: number;
    coverage_pct: number;
  };
}

/** Where a saved product came from, kept alongside its result. */
export interface RunInfo {
  request_id: string;
  provider: string;
  model: string;
  taxonomy_version: string;
}

export interface SavedProduct extends ProductResult, RunInfo {
  created_at: string;
}

export interface Correction {
  product_id: string;
  category: string;
  attribute: string;
  /** null records a rejection: the value was wrong and should be cleared. */
  value: string | null;
  display: string | null;
  updated_at: string;
}

const now = () => new Date().toISOString();

export function validateSetName(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'Give the set a name.';
  if (name.trim().length > 120) return 'Keep set names under 120 characters.';
  return null;
}

export const defaultSetName = (): string =>
  `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;

export function createSet(owner: string, name: string): ResultSet {
  const set: ResultSet = {
    id: `set_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    name: name.trim(), created_at: now(), updated_at: now(),
  };
  db.prepare('INSERT INTO sets (id, owner, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(set.id, owner, set.name, set.created_at, set.updated_at);
  return set;
}

/** Owner-scoped lookup: another user's set is indistinguishable from a missing one. */
export function getSet(owner: string, id: string): ResultSet | null {
  const row = db.prepare('SELECT id, name, created_at, updated_at FROM sets WHERE id = ? AND owner = ?')
    .get(id, owner) as ResultSet | undefined;
  return row ?? null;
}

export function listSets(owner: string): SetListing[] {
  const rows = db.prepare(`
    SELECT s.id, s.name, s.created_at, s.updated_at,
      (SELECT COUNT(*) FROM set_products p WHERE p.set_id = s.id) AS product_count,
      (SELECT COUNT(*) FROM set_images i WHERE i.set_id = s.id) AS image_count,
      (SELECT COALESCE(SUM(attributes), 0) FROM set_products p WHERE p.set_id = s.id) AS attributes,
      (SELECT COALESCE(SUM(auto_accept), 0) FROM set_products p WHERE p.set_id = s.id) AS auto_accept,
      (SELECT COALESCE(SUM(needs_review), 0) FROM set_products p WHERE p.set_id = s.id) AS needs_review,
      (SELECT COALESCE(SUM(abstain), 0) FROM set_products p WHERE p.set_id = s.id) AS abstain
    FROM sets s WHERE s.owner = ? ORDER BY s.updated_at DESC`).all(owner) as Array<
      ResultSet & Record<'product_count' | 'image_count' | 'attributes' | 'auto_accept' | 'needs_review' | 'abstain', number>>;

  return rows.map((r) => ({
    id: r.id, name: r.name, created_at: r.created_at, updated_at: r.updated_at,
    product_count: r.product_count, image_count: r.image_count,
    summary: {
      attributes: r.attributes, auto_accept: r.auto_accept,
      needs_review: r.needs_review, abstain: r.abstain,
      coverage_pct: r.attributes ? Math.round((r.auto_accept / r.attributes) * 100) : 0,
    },
  }));
}

export function renameSet(owner: string, id: string, name: string): ResultSet | null {
  const res = db.prepare('UPDATE sets SET name = ?, updated_at = ? WHERE id = ? AND owner = ?')
    .run(name.trim(), now(), id, owner);
  return res.changes ? getSet(owner, id) : null;
}

export function readSet(owner: string, id: string) {
  const set = getSet(owner, id);
  if (!set) return null;
  const products = (db.prepare(`
    SELECT data, request_id, provider, model, taxonomy_version, created_at
    FROM set_products WHERE set_id = ? ORDER BY rowid`).all(id) as unknown as Array<RunInfo & { data: string; created_at: string }>)
    .map(({ data, ...run }): SavedProduct => ({ ...(JSON.parse(data) as ProductResult), ...run }));
  const corrections = db.prepare(`
    SELECT product_id, category, attribute, value, display, updated_at
    FROM corrections WHERE set_id = ? ORDER BY updated_at`).all(id) as unknown as Correction[];
  return { ...set, products, corrections };
}

function writeImage(buffer: Buffer): string {
  const sha = createHash('sha256').update(buffer).digest('hex');
  const path = join(IMAGES_DIR, sha);
  if (!existsSync(path)) {
    mkdirSync(IMAGES_DIR, { recursive: true });
    writeFileSync(path, buffer, { mode: 0o600 });
  }
  return sha;
}

/** Append one tagged product, with its source images, to a set. */
export function saveProduct(
  setId: string, product: ProductResult, images: readonly InputImage[], run: RunInfo,
): void {
  // Hash and write files before the transaction; an orphan file is harmless,
  // a row pointing at a missing file is not.
  const shas = new Map(images.map((img) => [img.imageId, writeImage(img.buffer)]));
  const s = product.summary;
  tx(() => {
    db.prepare(`
      INSERT INTO set_products (id, set_id, name, request_id, provider, model, taxonomy_version,
        data, attributes, auto_accept, needs_review, abstain, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(product.product_id, setId, product.name, run.request_id, run.provider, run.model,
        run.taxonomy_version, JSON.stringify(product),
        s.attributes, s.auto_accept, s.needs_review, s.abstain, now());
    const insert = db.prepare(`
      INSERT INTO set_images (id, set_id, product_id, filename, media_type, sha256, bytes)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const img of images) {
      insert.run(img.imageId, setId, product.product_id, img.filename, img.mediaType,
        shas.get(img.imageId)!, img.buffer.length);
    }
    db.prepare('UPDATE sets SET updated_at = ? WHERE id = ?').run(now(), setId);
  });
}

export function readImage(owner: string, setId: string, imageId: string):
  { mediaType: string; filename: string; data: Buffer } | null {
  if (!getSet(owner, setId)) return null;
  const row = db.prepare('SELECT media_type, filename, sha256 FROM set_images WHERE id = ? AND set_id = ?')
    .get(imageId, setId) as { media_type: string; filename: string; sha256: string } | undefined;
  if (!row) return null;
  const path = join(IMAGES_DIR, row.sha256);
  if (!existsSync(path)) return null;
  return { mediaType: row.media_type, filename: row.filename, data: readFileSync(path) };
}

/** Remove image files that no saved row references any more. */
function sweepFiles(shas: readonly string[]): void {
  const inUse = db.prepare('SELECT 1 FROM set_images WHERE sha256 = ? LIMIT 1');
  for (const sha of new Set(shas)) {
    if (inUse.get(sha)) continue;
    try { unlinkSync(join(IMAGES_DIR, sha)); } catch { /* already gone */ }
  }
}

export function deleteSet(owner: string, id: string): boolean {
  if (!getSet(owner, id)) return false;
  const shas = (db.prepare('SELECT sha256 FROM set_images WHERE set_id = ?').all(id) as Array<{ sha256: string }>)
    .map((r) => r.sha256);
  db.prepare('DELETE FROM sets WHERE id = ?').run(id);
  sweepFiles(shas);
  return true;
}

export function deleteProduct(owner: string, setId: string, productId: string): boolean {
  if (!getSet(owner, setId)) return false;
  const shas = (db.prepare('SELECT sha256 FROM set_images WHERE product_id = ? AND set_id = ?')
    .all(productId, setId) as Array<{ sha256: string }>).map((r) => r.sha256);
  const res = tx(() => {
    const r = db.prepare('DELETE FROM set_products WHERE id = ? AND set_id = ?').run(productId, setId);
    if (r.changes) db.prepare('UPDATE sets SET updated_at = ? WHERE id = ?').run(now(), setId);
    return r;
  });
  sweepFiles(shas);
  return res.changes > 0;
}

/** Record a reviewer's decision. Returns null when the product isn't in the set. */
export function putCorrection(
  owner: string, setId: string,
  c: { product_id: string; category: string; attribute: string; value: string | null; display: string | null },
): Correction | null {
  if (!getSet(owner, setId)) return null;
  const inSet = db.prepare('SELECT 1 FROM set_products WHERE id = ? AND set_id = ?').get(c.product_id, setId);
  if (!inSet) return null;
  const at = now();
  db.prepare(`
    INSERT INTO corrections (set_id, product_id, category, attribute, value, display, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (product_id, category, attribute)
    DO UPDATE SET value = excluded.value, display = excluded.display, updated_at = excluded.updated_at`)
    .run(setId, c.product_id, c.category, c.attribute, c.value, c.display, at);
  return { ...c, updated_at: at };
}

export function clearCorrection(
  owner: string, setId: string, productId: string, category: string, attribute: string,
): boolean {
  if (!getSet(owner, setId)) return false;
  const res = db.prepare(`
    DELETE FROM corrections WHERE set_id = ? AND product_id = ? AND category = ? AND attribute = ?`)
    .run(setId, productId, category, attribute);
  return res.changes > 0;
}
