import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';

const scryptAsync = promisify(scrypt) as (
  pw: string, salt: Buffer, len: number,
) => Promise<Buffer>;

const USERS_PATH = process.env.USERS_PATH ?? '.data/users.json';
const TOKEN_TTL = '7d';

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
}

interface StoredUser extends User {
  /** scrypt(password, salt) — the plaintext is never stored. */
  salt: string;
  hash: string;
}

interface UsersFile { version: 1; users: StoredUser[] }

function load(): UsersFile {
  if (!existsSync(USERS_PATH)) return { version: 1, users: [] };
  try {
    return JSON.parse(readFileSync(USERS_PATH, 'utf8')) as UsersFile;
  } catch {
    return { version: 1, users: [] };
  }
}

function persist(file: UsersFile): void {
  mkdirSync(dirname(USERS_PATH), { recursive: true });
  writeFileSync(USERS_PATH, JSON.stringify(file, null, 2), { mode: 0o600 });
}

function jwtSecret(): string {
  const s = process.env.MASTER_KEY;
  if (!s) throw new Error('MASTER_KEY is required to sign sessions.');
  return s;
}

const publicUser = (u: StoredUser): User =>
  ({ id: u.id, email: u.email, name: u.name, created_at: u.created_at });

async function derive(password: string, salt: Buffer): Promise<Buffer> {
  return scryptAsync(password, salt, 64);
}

export function validateCredentials(email: string, password: string): string | null {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Enter a valid email address.';
  if (password.length < 8) return 'Use at least 8 characters for your password.';
  return null;
}

export async function register(
  email: string, password: string, name?: string,
): Promise<{ user: User } | { error: string }> {
  const normalized = email.trim().toLowerCase();
  const file = load();
  if (file.users.some((u) => u.email === normalized)) {
    return { error: 'An account with that email already exists. Try signing in.' };
  }
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  const user: StoredUser = {
    id: `usr_${randomUUID().slice(0, 12)}`,
    email: normalized,
    name: name?.trim() || normalized.split('@')[0]!,
    created_at: new Date().toISOString(),
    salt: salt.toString('base64'),
    hash: hash.toString('base64'),
  };
  file.users.push(user);
  persist(file);
  return { user: publicUser(user) };
}

export async function authenticate(
  email: string, password: string,
): Promise<{ user: User } | { error: string }> {
  const normalized = email.trim().toLowerCase();
  const found = load().users.find((u) => u.email === normalized);
  // Always run the KDF so a missing account and a wrong password cost the same.
  const salt = found ? Buffer.from(found.salt, 'base64') : randomBytes(16);
  const candidate = await derive(password, salt);
  if (!found) return { error: 'Email or password is incorrect.' };

  const expected = Buffer.from(found.hash, 'base64');
  const ok = candidate.length === expected.length && timingSafeEqual(candidate, expected);
  return ok ? { user: publicUser(found) } : { error: 'Email or password is incorrect.' };
}

/** Look up a user by id, for API-key authenticated requests. */
export function findUserById(id: string): User | null {
  const found = load().users.find((u) => u.id === id);
  return found ? publicUser(found) : null;
}

export function issueToken(user: User): string {
  return jwt.sign({ sub: user.id, email: user.email }, jwtSecret(), { expiresIn: TOKEN_TTL });
}

export function verifyToken(token: string): User | null {
  try {
    const payload = jwt.verify(token, jwtSecret()) as { sub?: string };
    if (!payload.sub) return null;
    const found = load().users.find((u) => u.id === payload.sub);
    return found ? publicUser(found) : null;
  } catch {
    return null;
  }
}

export const COOKIE_NAME = 'ce_session';

/** httpOnly so page scripts can't read it; sameSite=lax so it survives the
 *  normal navigation flow without being sent on cross-site POSTs. */
export const cookieOptions = {
  httpOnly: true as const,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: '/',
};
