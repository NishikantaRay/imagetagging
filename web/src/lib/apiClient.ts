'use client';

import type { AggregatedAttribute, Detection, ImageResult, Product, UploadItem } from './types';
import type { GarmentCategory } from './garments';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface ProviderInfo {
  id: string;
  label: string;
  keyUrl?: string;
  keyPrefix?: string;
  models: Array<{ id: string; label: string }>;
  defaultModel: string;
  /** Usable right now — via the server's env or a stored BYOK key. */
  ready: boolean;
  source: 'env' | 'byok' | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  created_at: string;
}

export interface ApiHealth {
  status: string;
  model: string;
  taxonomy_version: string;
  default_provider: string;
  /** False when MASTER_KEY is unset, so keys cannot be stored. */
  key_storage: boolean;
  /** Null when nobody is signed in. */
  user: AuthUser | null;
  providers: ProviderInfo[];
  /** True when at least one real (non-mock) provider can run. */
  inference: boolean;
}

export interface StoredKey {
  id: string;
  provider: string;
  label: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

/* ---------- auth ---------- */

async function authPost(path: string, body?: unknown): Promise<{ user: AuthUser } | { error: string }> {
  try {
    const res = await fetch(`${API_BASE}/v1/auth/${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (res.status === 204) return { user: null as unknown as AuthUser };
    const data = await res.json() as { user?: AuthUser; error?: { message?: string } };
    if (!res.ok) return { error: data.error?.message ?? 'Something went wrong.' };
    return { user: data.user! };
  } catch {
    return { error: 'Could not reach the service. Is the API running?' };
  }
}

export const signUp = (email: string, password: string, name?: string) =>
  authPost('register', { email, password, name });

export const signIn = (email: string, password: string) =>
  authPost('login', { email, password });

export const signOut = () => authPost('logout');

export async function listKeys(): Promise<StoredKey[]> {
  const res = await fetch(`${API_BASE}/v1/keys`, { credentials: 'include' });
  if (!res.ok) return [];
  return ((await res.json()) as { keys: StoredKey[] }).keys;
}

export async function saveKey(provider: string, apiKey: string, label?: string): Promise<StoredKey> {
  const res = await fetch(`${API_BASE}/v1/keys`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, api_key: apiKey, label }),
  });
  const body = await res.json().catch(() => null) as { key?: StoredKey; error?: { message?: string } } | null;
  if (!res.ok || !body?.key) throw new Error(body?.error?.message ?? 'Could not save that key.');
  return body.key;
}

/** Confirm the stored credentials work. Returns null on success, or a
 *  human-readable reason the key was refused. */
export async function verifyProvider(provider: string): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/v1/verify?provider=${encodeURIComponent(provider)}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    const body = await res.json() as { ok?: boolean; error?: string };
    return body.ok ? null : (body.error ?? 'That key was not accepted.');
  } catch {
    return 'Could not reach the tagging service.';
  }
}

export async function deleteKey(id: string): Promise<void> {
  await fetch(`${API_BASE}/v1/keys/${id}`, { method: 'DELETE', credentials: 'include' });
}

/** Is the backend reachable and able to run inference? */
export async function probeApi(signal?: AbortSignal): Promise<ApiHealth | null> {
  try {
    const res = await fetch(`${API_BASE}/health`, { signal, cache: 'no-store', credentials: 'include' });
    if (!res.ok) return null;
    return (await res.json()) as ApiHealth;
  } catch {
    return null;
  }
}

/* ---------- wire types ---------- */

interface WireAttribute {
  attribute: string;
  value?: string;
  values?: string[];
  display: string;
  confidence: number;
  status: AggregatedAttribute['status'];
  source: 'vlm';
  evidenceImageId: string;
  mergedFrom: number;
  conflict: { with: string; margin: number } | null;
}

interface WireGarment {
  category: GarmentCategory;
  label: string;
  detectedIn: string[];
  regionConfidence: number;
  boxes: Record<string, { x: number; y: number; w: number; h: number }>;
  attributes: WireAttribute[];
}

interface WireProduct {
  product_id: string;
  name: string;
  images: Array<{ image_id: string; filename: string; usable: boolean; quality_flags: string[]; error?: string }>;
  garments: WireGarment[];
  summary: {
    attributes: number; auto_accept: number; needs_review: number; abstain: number;
    coverage_pct: number; images_submitted: number; images_gated: number; images_failed: number;
  };
}

interface WireResponse {
  request_id: string;
  latency_ms: number;
  set: SetRef | null;
  products: WireProduct[];
}

/** A saved result set, as a run refers to it. */
export interface SetRef { id: string; name: string }

export interface ApiRun {
  products: Product[];
  perImage: ImageResult[];
  detections: Detection[];
  latencyMs: number;
  /** Per-image failures, e.g. a rejected API key. The run still succeeds at the
   *  HTTP level, so these must be surfaced or a failed run looks like an empty one. */
  imageErrors: Array<{ filename: string; message: string }>;
  /** Where the results were saved; null for unsaved runs. */
  set: SetRef | null;
}

/** Where a signed-in run is saved: a new named set, or an existing one. */
export type SaveTo = { kind: 'new'; name: string } | { kind: 'existing'; id: string } | { kind: 'none' };

/** Send every uploaded image to the service and adapt the response into the
 *  shapes the UI already renders. */
export async function tagImages(
  items: readonly UploadItem[],
  opts: { provider?: string; model?: string; saveTo?: SaveTo } = {},
): Promise<ApiRun> {
  const form = new FormData();
  // The server groups by filename stem, so send the real names.
  for (const it of items) form.append('images', it.file, it.file.name);

  const params = new URLSearchParams();
  if (opts.provider) params.set('provider', opts.provider);
  if (opts.model) params.set('model', opts.model);
  if (opts.saveTo?.kind === 'existing') params.set('set_id', opts.saveTo.id);
  if (opts.saveTo?.kind === 'new' && opts.saveTo.name.trim()) params.set('set_name', opts.saveTo.name.trim());
  if (opts.saveTo?.kind === 'none') params.set('save', 'false');
  const qs = params.toString();

  const res = await fetch(`${API_BASE}/v1/tag${qs ? `?${qs}` : ''}`, {
    method: 'POST', body: form, credentials: 'include',
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(detail?.error?.message ?? `Tagging failed (${res.status})`);
  }
  const body = (await res.json()) as WireResponse;

  // The server assigns its own image ids; map them back onto our uploads by filename.
  const byName = new Map(items.map((i) => [i.file.name, i]));
  const idMap = new Map<string, string>();
  for (const p of body.products) {
    for (const img of p.images) {
      const local = byName.get(img.filename);
      if (local) idMap.set(img.image_id, local.id);
    }
  }
  return {
    ...adaptProducts(body.products, items, (serverId) => idMap.get(serverId) ?? serverId, body.latency_ms),
    set: body.set ?? null,
  };
}

/** Adapt server products into the shapes the UI renders. `localId` maps a
 *  server image id onto the id of the UploadItem showing that image. */
function adaptProducts(
  wire: readonly WireProduct[], items: readonly UploadItem[],
  localId: (serverId: string) => string, latencyMs: number,
): Omit<ApiRun, 'set'> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const perImage: ImageResult[] = [];
  const detections: Detection[] = [];
  const products: Product[] = [];

  for (const p of wire) {
    for (const img of p.images) {
      const local = byId.get(localId(img.image_id));
      perImage.push({
        imageId: localId(img.image_id),
        filename: img.filename,
        role: 'primary',
        width: local?.width ?? 0,
        height: local?.height ?? 0,
        qualityFlags: img.quality_flags as ImageResult['qualityFlags'],
        routed: img.usable ? 'vlm' : 'excluded_from_aggregation',
        predictions: [],
      });
    }

    const garments = p.garments.map((g) => {
      const attributes = g.attributes.map(toAggregated);
      // One Detection per image the garment was found in, so boxes still render.
      const dets: Detection[] = g.detectedIn.map((serverImageId, i) => {
        const box = g.boxes[serverImageId] ?? { x: 0.2, y: 0.15, w: 0.6, h: 0.6 };
        const det: Detection = {
          id: `${p.product_id}_${g.category}_${i}`,
          imageId: localId(serverImageId),
          category: g.category,
          label: g.label,
          box,
          confidence: g.regionConfidence,
          attributes,
          swatch: swatchFor(attributes),
        };
        return det;
      });
      detections.push(...dets);
      return {
        id: `${p.product_id}_${g.category}`,
        category: g.category,
        label: g.label,
        detections: dets,
        attributes,
        swatch: dets[0]?.swatch ?? null,
        confidence: g.regionConfidence,
      };
    });

    products.push({
      id: p.product_id,
      name: p.name,
      imageIds: p.images.map((i) => localId(i.image_id)),
      garments,
      summary: {
        attributes: p.summary.attributes,
        autoAccept: p.summary.auto_accept,
        needsReview: p.summary.needs_review,
        abstain: p.summary.abstain,
        coveragePct: p.summary.coverage_pct,
        imagesSubmitted: p.summary.images_submitted,
        imagesGated: p.summary.images_gated,
        latencyMs,
      },
    });
  }

  const imageErrors = wire.flatMap((p) =>
    p.images.filter((i) => i.error).map((i) => ({ filename: i.filename, message: i.error! })));

  return { products, perImage, detections, latencyMs, imageErrors };
}

function toAggregated(a: WireAttribute): AggregatedAttribute {
  const base = {
    confidence: a.confidence,
    source: a.source,
    evidenceImageId: a.evidenceImageId,
    status: a.status,
    candidates: a.mergedFrom,
  } as const;

  if (a.values) {
    return {
      kind: 'multi',
      attribute: a.attribute as Exclude<AggregatedAttribute['attribute'], 'color'>,
      values: a.values.map((v) => ({ value: v, display: titleCase(v) })),
      cap: 3,
      conflict: null,
      ...base,
    };
  }
  const value = a.value ?? '';
  return {
    kind: 'single',
    attribute: a.attribute as AggregatedAttribute['attribute'],
    value,
    display: a.display,
    conflict: a.conflict ? { ...a.conflict, note: 'near-tie across images' } : null,
    ...(a.attribute === 'color' ? { hex: FAMILY_HEX[value] } : {}),
    ...base,
  };
}

/** Representative hex per colour family, so the UI keeps its swatches when
 *  values come from the model rather than from local pixel sampling. */
const FAMILY_HEX: Record<string, string> = {
  black: '#1b1b1d', white: '#f2f1ee', grey: '#8b8b8e', beige: '#d8c9ae',
  brown: '#6d4a2f', red: '#c0342c', pink: '#e08aad', orange: '#d9772f',
  yellow: '#ddb63a', green: '#3f7d4e', teal: '#2f7f7d', blue: '#3a5fa8',
  navy: '#26355c', purple: '#6b4a91',
};

function swatchFor(attributes: readonly AggregatedAttribute[]): string | null {
  for (const a of attributes) {
    if (a.kind !== 'single' || a.attribute !== 'color') continue;
    return a.hex ?? FAMILY_HEX[a.value] ?? null;
  }
  return null;
}

const titleCase = (v: string) =>
  v.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/* ---------- extraction schema ---------- */

export interface FieldDef {
  id: string;
  label: string;
  enabled: boolean;
  cardinality: 'single' | 'multi';
  cap?: number;
  values: string[];
  categories: string[];
  custom: boolean;
}

export interface UserSchema {
  fields: FieldDef[];
  prompt: string | null;
  default_prompt: string;
  categories: string[];
}

export async function getSchema(): Promise<UserSchema | null> {
  const res = await fetch(`${API_BASE}/v1/schema`, { credentials: 'include' });
  if (!res.ok) return null;
  return (await res.json()) as UserSchema;
}

export async function saveSchema(
  fields: FieldDef[], prompt: string | null,
): Promise<string | null> {
  const res = await fetch(`${API_BASE}/v1/schema`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fields, prompt }),
  });
  if (res.ok) return null;
  const body = await res.json().catch(() => null) as { error?: { message?: string } } | null;
  return body?.error?.message ?? 'Could not save those fields.';
}

export async function resetSchema(): Promise<UserSchema | null> {
  const res = await fetch(`${API_BASE}/v1/schema/reset`, {
    method: 'POST', credentials: 'include',
  });
  return res.ok ? ((await res.json()) as UserSchema) : null;
}

/* ---------- SDK credentials ---------- */

export interface ApiKeyRecord {
  id: string;
  name: string;
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

export async function listApiKeys(): Promise<ApiKeyRecord[]> {
  const res = await fetch(`${API_BASE}/v1/api-keys`, { credentials: 'include' });
  if (!res.ok) return [];
  return ((await res.json()) as { keys: ApiKeyRecord[] }).keys;
}

/** The secret is returned once and never again. */
export async function createApiKey(
  name: string,
): Promise<{ key: ApiKeyRecord; secret: string } | { error: string }> {
  const res = await fetch(`${API_BASE}/v1/api-keys`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const body = await res.json().catch(() => null) as
    { key?: ApiKeyRecord; secret?: string; error?: { message?: string } } | null;
  if (!res.ok || !body?.secret || !body.key) {
    return { error: body?.error?.message ?? 'Could not create a key.' };
  }
  return { key: body.key, secret: body.secret };
}

export async function revokeApiKey(id: string): Promise<void> {
  await fetch(`${API_BASE}/v1/api-keys/${id}`, { method: 'DELETE', credentials: 'include' });
}

/* ---------- saved result sets ---------- */

export interface SetListing {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  product_count: number;
  image_count: number;
  summary: { attributes: number; auto_accept: number; needs_review: number; abstain: number; coverage_pct: number };
}

export interface ServerCorrection {
  product_id: string;
  category: string;
  attribute: string;
  value: string | null;
  display: string | null;
}

async function jsonOrError<T>(res: Response, fallback: string): Promise<T> {
  const body = await res.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !body) throw new Error(body?.error?.message ?? fallback);
  return body;
}

export async function listSets(): Promise<SetListing[]> {
  const res = await fetch(`${API_BASE}/v1/sets`, { credentials: 'include', cache: 'no-store' });
  return (await jsonOrError<{ sets: SetListing[] }>(res, 'Could not load your sets.')).sets;
}

export async function renameSet(id: string, name: string): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/sets/${id}`, {
    method: 'PATCH', credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  await jsonOrError(res, 'Could not rename that set.');
}

export async function deleteSet(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/v1/sets/${id}`, { method: 'DELETE', credentials: 'include' });
  if (!res.ok) throw new Error('Could not delete that set.');
}

export interface OpenedSet {
  set: SetRef;
  run: Omit<ApiRun, 'set'>;
  /** The images as local files, keyed by their server image id. */
  files: Array<{ id: string; file: File }>;
  corrections: ServerCorrection[];
}

/** Load a saved set: its results, its images (as Files the console can
 *  decode like fresh uploads), and the reviewer corrections. */
export async function openSet(
  id: string, decode: (files: Array<{ id: string; file: File }>) => Promise<UploadItem[]>,
): Promise<OpenedSet> {
  const res = await fetch(`${API_BASE}/v1/sets/${id}`, { credentials: 'include', cache: 'no-store' });
  const body = await jsonOrError<{
    id: string; name: string; products: WireProduct[]; corrections: ServerCorrection[];
  }>(res, 'Could not open that set.');

  const files = await Promise.all(body.products.flatMap((p) => p.images).map(async (img) => {
    const r = await fetch(`${API_BASE}/v1/sets/${id}/images/${img.image_id}`, { credentials: 'include' });
    if (!r.ok) return null;
    const blob = await r.blob();
    return { id: img.image_id, file: new File([blob], img.filename, { type: blob.type }) };
  }));
  const present = files.filter((f): f is { id: string; file: File } => f !== null);
  const items = await decode(present);

  return {
    set: { id: body.id, name: body.name },
    // Saved image ids are already unique, so the UI uses them as-is.
    run: adaptProducts(body.products, items, (serverId) => serverId, 0),
    files: present,
    corrections: body.corrections,
  };
}

/** Persist one reviewer decision. `value: null` records a rejection; pass
 *  `clear` to undo a correction entirely. */
export async function saveCorrection(
  setId: string, c: { product_id: string; category: string; attribute: string },
  change: { value: string | null; display: string | null } | 'clear',
): Promise<void> {
  if (change === 'clear') {
    const qs = new URLSearchParams(c).toString();
    const res = await fetch(`${API_BASE}/v1/sets/${setId}/corrections?${qs}`, {
      method: 'DELETE', credentials: 'include',
    });
    if (!res.ok && res.status !== 404) throw new Error('Could not undo that correction.');
    return;
  }
  const res = await fetch(`${API_BASE}/v1/sets/${setId}/corrections`, {
    method: 'PUT', credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...c, ...change }),
  });
  await jsonOrError(res, 'Could not save that correction.');
}
