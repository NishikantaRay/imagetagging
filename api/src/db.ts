import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PATH = process.env.DB_PATH ?? '.data/hanger.db';

/** Ordered migrations. Each runs once; `user_version` records how far we got,
 *  so appending a new entry is the whole upgrade story. */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE sets (
     id         TEXT PRIMARY KEY,
     owner      TEXT NOT NULL,
     name       TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX sets_owner ON sets(owner, updated_at);

   CREATE TABLE set_products (
     id               TEXT PRIMARY KEY,
     set_id           TEXT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
     name             TEXT NOT NULL,
     request_id       TEXT NOT NULL,
     provider         TEXT NOT NULL,
     model            TEXT NOT NULL,
     taxonomy_version TEXT NOT NULL,
     data             TEXT NOT NULL,
     attributes       INTEGER NOT NULL,
     auto_accept      INTEGER NOT NULL,
     needs_review     INTEGER NOT NULL,
     abstain          INTEGER NOT NULL,
     created_at       TEXT NOT NULL
   );
   CREATE INDEX set_products_set ON set_products(set_id);

   CREATE TABLE set_images (
     id         TEXT PRIMARY KEY,
     set_id     TEXT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
     product_id TEXT NOT NULL REFERENCES set_products(id) ON DELETE CASCADE,
     filename   TEXT NOT NULL,
     media_type TEXT NOT NULL,
     sha256     TEXT NOT NULL,
     bytes      INTEGER NOT NULL
   );
   CREATE INDEX set_images_set ON set_images(set_id);
   CREATE INDEX set_images_sha ON set_images(sha256);

   CREATE TABLE corrections (
     set_id     TEXT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
     product_id TEXT NOT NULL REFERENCES set_products(id) ON DELETE CASCADE,
     category   TEXT NOT NULL,
     attribute  TEXT NOT NULL,
     value      TEXT,
     display    TEXT,
     updated_at TEXT NOT NULL,
     PRIMARY KEY (product_id, category, attribute)
   );`,
];

function open(): DatabaseSync {
  mkdirSync(dirname(PATH), { recursive: true });
  const db = new DatabaseSync(PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const { user_version: at } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = at; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return db;
}

export const db = open();

/** Run `fn` in a transaction, rolling back if it throws. */
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
