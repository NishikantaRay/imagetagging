import {
  createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ProviderId } from './providers/index.js';

/* Keys are encrypted at rest with AES-256-GCM. Note the trust boundary: the
 * master key lives on this server, so anyone with server access can decrypt.
 * Encryption protects the file at rest (backups, a stolen disk, a leaked
 * volume) — it does not protect a user's key from the operator. */

const STORE_PATH = process.env.KEYSTORE_PATH ?? '.data/keys.json';
const ALGO = 'aes-256-gcm';

function masterKey(): Buffer {
  const secret = process.env.MASTER_KEY;
  if (!secret) {
    throw new Error(
      'MASTER_KEY is not set. Generate one with `openssl rand -hex 32` and set it before storing keys.',
    );
  }
  // Accept either 32 raw bytes as hex, or any passphrase (hashed to 32 bytes).
  if (/^[0-9a-f]{64}$/i.test(secret)) return Buffer.from(secret, 'hex');
  return createHash('sha256').update(secret).digest();
}

export const masterKeyConfigured = (): boolean => Boolean(process.env.MASTER_KEY);

interface StoredKey {
  id: string;
  /** Owner. Keys are strictly per-user; there is no shared pool. */
  userId: string;
  provider: ProviderId;
  label: string;
  /** Last four characters, for display. The key itself is never returned. */
  hint: string;
  iv: string;
  tag: string;
  ciphertext: string;
  created_at: string;
  last_used_at: string | null;
}

interface StoreFile { version: 1; keys: StoredKey[] }

function load(): StoreFile {
  if (!existsSync(STORE_PATH)) return { version: 1, keys: [] };
  try {
    return JSON.parse(readFileSync(STORE_PATH, 'utf8')) as StoreFile;
  } catch {
    return { version: 1, keys: [] };
  }
}

function persist(file: StoreFile): void {
  mkdirSync(dirname(STORE_PATH), { recursive: true });
  // 0600: owner-only, so another local user can't read the ciphertext.
  writeFileSync(STORE_PATH, JSON.stringify(file, null, 2), { mode: 0o600 });
}

export function encrypt(plaintext: string): Pick<StoredKey, 'iv' | 'tag' | 'ciphertext'> {
  const iv = randomBytes(12); // GCM standard nonce length
  const cipher = createCipheriv(ALGO, masterKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decrypt(rec: Pick<StoredKey, 'iv' | 'tag' | 'ciphertext'>): string {
  const decipher = createDecipheriv(ALGO, masterKey(), Buffer.from(rec.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(rec.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(rec.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export interface PublicKey {
  id: string;
  provider: ProviderId;
  label: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

const toPublic = (k: StoredKey): PublicKey => ({
  id: k.id, provider: k.provider, label: k.label, hint: k.hint,
  created_at: k.created_at, last_used_at: k.last_used_at,
});

export function saveKey(
  userId: string, provider: ProviderId, apiKey: string, label?: string,
): PublicKey {
  const file = load();
  const rec: StoredKey = {
    id: `key_${randomUUID().slice(0, 12)}`,
    userId,
    provider,
    label: label?.trim() || `${provider} key`,
    hint: apiKey.slice(-4),
    ...encrypt(apiKey),
    created_at: new Date().toISOString(),
    last_used_at: null,
  };
  // One active key per provider per user keeps the mental model simple.
  file.keys = file.keys.filter((k) => !(k.provider === provider && k.userId === userId));
  file.keys.push(rec);
  persist(file);
  return toPublic(rec);
}

export function listKeys(userId: string): PublicKey[] {
  return load().keys.filter((k) => k.userId === userId).map(toPublic);
}

export function deleteKey(userId: string, id: string): boolean {
  const file = load();
  const before = file.keys.length;
  // Scoped by owner, so an id from another account can't be deleted.
  file.keys = file.keys.filter((k) => !(k.id === id && k.userId === userId));
  if (file.keys.length === before) return false;
  persist(file);
  return true;
}

/** Decrypt the stored key for a provider, recording use. Returns undefined when
 *  none is stored, so the caller can fall back to a server env key. */
export function useKey(userId: string, provider: ProviderId): string | undefined {
  const file = load();
  const rec = file.keys.find((k) => k.provider === provider && k.userId === userId);
  if (!rec) return undefined;
  try {
    const plain = decrypt(rec);
    // At most once a minute, so concurrent requests don't keep rewriting the file.
    if (!rec.last_used_at || Date.now() - Date.parse(rec.last_used_at) > 60_000) {
      rec.last_used_at = new Date().toISOString();
      persist(file);
    }
    return plain;
  } catch {
    // Wrong MASTER_KEY or tampered file — fail closed rather than guess.
    return undefined;
  }
}

/** Constant-time compare, for verifying a round-trip in tests. */
export const sameSecret = (a: string, b: string): boolean => {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};
