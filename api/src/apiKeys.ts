import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const PATH = process.env.API_KEYS_PATH ?? '.data/api-keys.json';
const PREFIX = 'hng_live_';

/** Programmatic credentials for the SDK. Only a SHA-256 hash is stored, so a
 *  leaked file cannot be replayed against the API — the plaintext is shown
 *  once at creation and never again. */
interface StoredApiKey {
  id: string;
  userId: string;
  name: string;
  /** First 8 chars after the prefix, for display. */
  hint: string;
  hash: string;
  created_at: string;
  last_used_at: string | null;
}

interface KeyFile { version: 1; keys: StoredApiKey[] }

function load(): KeyFile {
  if (!existsSync(PATH)) return { version: 1, keys: [] };
  try {
    return JSON.parse(readFileSync(PATH, 'utf8')) as KeyFile;
  } catch {
    return { version: 1, keys: [] };
  }
}

function persist(file: KeyFile): void {
  mkdirSync(dirname(PATH), { recursive: true });
  writeFileSync(PATH, JSON.stringify(file, null, 2), { mode: 0o600 });
}

const hashKey = (raw: string): string =>
  createHash('sha256').update(raw).digest('hex');

export interface PublicApiKey {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

const toPublic = (k: StoredApiKey): PublicApiKey => ({
  id: k.id, name: k.name, hint: k.hint,
  created_at: k.created_at, last_used_at: k.last_used_at,
});

export interface CreatedApiKey {
  key: PublicApiKey;
  /** Shown once. We cannot recover it later. */
  secret: string;
}

export function createApiKey(userId: string, name?: string): CreatedApiKey {
  const secret = PREFIX + randomBytes(24).toString('base64url');
  const rec: StoredApiKey = {
    id: `ak_${randomUUID().slice(0, 12)}`,
    userId,
    name: name?.trim() || 'SDK key',
    hint: secret.slice(PREFIX.length, PREFIX.length + 8),
    hash: hashKey(secret),
    created_at: new Date().toISOString(),
    last_used_at: null,
  };
  const file = load();
  file.keys.push(rec);
  persist(file);
  return { key: toPublic(rec), secret };
}

export function listApiKeys(userId: string): PublicApiKey[] {
  return load().keys.filter((k) => k.userId === userId).map(toPublic);
}

export function revokeApiKey(userId: string, id: string): boolean {
  const file = load();
  const before = file.keys.length;
  file.keys = file.keys.filter((k) => !(k.id === id && k.userId === userId));
  if (file.keys.length === before) return false;
  persist(file);
  return true;
}

/** Resolve a bearer token to its owner. Compares in constant time so the
 *  lookup cannot be used as an oracle. */
export function userIdForApiKey(raw: string): string | null {
  if (!raw.startsWith(PREFIX)) return null;
  const candidate = Buffer.from(hashKey(raw), 'hex');
  const file = load();
  for (const k of file.keys) {
    const stored = Buffer.from(k.hash, 'hex');
    if (stored.length === candidate.length && timingSafeEqual(stored, candidate)) {
      // Rewriting the file on every request races with key creation and
      // revocation; a minute's precision is plenty for "last used".
      if (!k.last_used_at || Date.now() - Date.parse(k.last_used_at) > 60_000) {
        k.last_used_at = new Date().toISOString();
        persist(file);
      }
      return k.userId;
    }
  }
  return null;
}
