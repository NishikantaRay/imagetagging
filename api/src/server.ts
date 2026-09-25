// Must stay first: other modules read process.env at import time.
import './env.js';
import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  createApiKey, listApiKeys, revokeApiKey, userIdForApiKey,
} from './apiKeys.js';
import {
  COOKIE_NAME, authenticate, cookieOptions, findUserById, issueToken, register,
  validateCredentials, verifyToken, type User,
} from './auth.js';
import { jobs, type ProductResult } from './jobs.js';
import {
  deleteKey, listKeys, masterKeyConfigured, saveKey, useKey,
} from './keystore.js';
import { runProduct, type InputImage, type ProductInput } from './pipeline.js';
import {
  defaultFields, getSchema, resetSchema, saveSchema, validateFields,
  type FieldDef,
} from './schemaStore.js';
import { DEFAULT_PROVIDER, PROVIDERS, getProvider, type ProviderId } from './providers/index.js';
import { DEFAULT_PROMPT } from './providers/prompt.js';
import {
  clearCorrection, createSet, defaultSetName, deleteProduct, deleteSet, getSet, listSets,
  putCorrection, readImage, readSet, renameSet, saveProduct, validateSetName,
  type ResultSet,
} from './sets.js';
import {
  GARMENT_ATTRIBUTES, GARMENT_CATEGORIES, TAXONOMY, TAXONOMY_VERSION,
} from './taxonomy.js';

const PORT = Number(process.env.PORT ?? 4000);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_PER_REQUEST = 24;
/** Formats every provider accepts. Anything else would fail per image at the
 *  vendor, so it is refused up front instead. */
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** Resolve which provider, model and key a request should run with.
 *  Precedence: explicit request > stored BYOK key > server env key. */
interface Resolved {
  provider: ReturnType<typeof getProvider>;
  model?: string;
  apiKey?: string;
  fields: FieldDef[];
  prompt: string | null;
  /** May fall back to the operator's env key. */
  envAllowed: boolean;
}

/** Bad client input, surfaced as a 400 by the error handler. */
class InvalidRequest extends Error {}

function resolve(req: Request): Resolved {
  const body = req.body as { provider?: string; model?: string } | undefined;
  const id = (body?.provider
    ?? (req.query.provider as string | undefined)
    ?? DEFAULT_PROVIDER) as ProviderId;
  let provider;
  try {
    provider = getProvider(id);
  } catch {
    throw new InvalidRequest(
      `Unknown provider: ${id}. Use one of ${PROVIDERS.map((p) => p.info.id).join(', ')}.`);
  }

  // A key sent per-request wins, then the signed-in user's stored key, then
  // the server's own env key.
  const header = req.get('x-provider-key') ?? undefined;
  const stored = req.user && masterKeyConfigured() ? useKey(req.user.id, id) : undefined;
  // Signed-in users get their own field set; anonymous runs use the defaults.
  const schema = req.user ? getSchema(req.user.id) : null;
  return {
    provider,
    model: body?.model ?? (req.query.model as string | undefined),
    apiKey: header ?? stored,
    fields: schema?.fields ?? defaultFields(),
    prompt: schema?.prompt ?? null,
    // Once accounts exist, anonymous callers must not spend the operator's
    // keys. Without MASTER_KEY there are no accounts, so it is a local
    // single-user setup and env keys stay open.
    envAllowed: Boolean(req.user) || !masterKeyConfigured() || provider.info.id === 'mock',
  };
}

function ready(r: Resolved): boolean {
  return Boolean(r.apiKey) || (r.envAllowed && r.provider.isConfigured());
}

const app = express();
// Credentials must be allowed for the session cookie to travel.
app.use(cors({ origin: process.env.CORS_ORIGIN ?? true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

/** Attaches req.user when a valid session cookie is present. */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      /** True when the caller authenticated with an API key rather than a cookie. */
      viaApiKey?: boolean;
    }
  }
}

app.use((req, res, next) => {
  if (!masterKeyConfigured()) return next();

  // SDK clients send `Authorization: Bearer hng_live_…`; browsers send a cookie.
  const auth = req.get('authorization');
  if (auth?.startsWith('Bearer ')) {
    const userId = userIdForApiKey(auth.slice(7).trim());
    if (!userId) {
      res.status(401).json({
        error: { type: 'unauthorized', message: 'That API key is not valid or has been revoked.' },
      });
      return;
    }
    req.user = findUserById(userId) ?? undefined;
    req.viaApiKey = true;
    return next();
  }

  const token = (req.cookies as Record<string, string> | undefined)?.[COOKIE_NAME];
  if (token) req.user = verifyToken(token) ?? undefined;
  next();
});

function requireAuth(req: Request, res: Response): User | null {
  if (req.user) return req.user;
  res.status(401).json({ error: { type: 'unauthorized', message: 'Sign in to continue.' } });
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_IMAGES_PER_REQUEST },
  fileFilter: (_req, file, cb) => {
    if (ACCEPTED_TYPES.has(file.mimetype)) return cb(null, true);
    cb(new InvalidRequest(
      `${file.originalname} is ${file.mimetype || 'an unknown type'}. Send JPEG, PNG, WebP or GIF images.`));
  },
});

/** Group files into products by SKU-style filename stem, matching how catalog
 *  batches are named: `AW24-1042_front.jpg`. */
function groupByStem(files: Express.Multer.File[]): ProductInput[] {
  const stemOf = (name: string): string | null => {
    const base = name.replace(/\.[a-z0-9]+$/i, '');
    const m = base.match(/^(.*?)[_\-\s]+(front|back|side|detail|alt|flat|model|\d{1,2})$/i);
    return m && m[1] && m[1].length >= 2 ? m[1] : null;
  };

  // Ids are unique across requests, because a saved set collects many runs.
  const uid = () => randomUUID().replaceAll('-', '').slice(0, 12);
  const groups = new Map<string, InputImage[]>();
  for (const f of files) {
    const stem = stemOf(f.originalname) ?? f.originalname.replace(/\.[a-z0-9]+$/i, '');
    const list = groups.get(stem) ?? [];
    list.push({
      imageId: `img_${uid()}`,
      filename: f.originalname,
      buffer: f.buffer,
      mediaType: f.mimetype,
    });
    groups.set(stem, list);
  }

  return [...groups.entries()].map(([name, images]) => ({
    productId: `prod_${uid()}`, name, images,
  }));
}

function requireReady(r: Resolved, res: Response): boolean {
  if (ready(r)) return true;
  if (!r.envAllowed && r.provider.isConfigured()) {
    res.status(401).json({
      error: {
        type: 'unauthorized',
        message: `Sign in or use an API key to run ${r.provider.info.label}, or send your own key as x-provider-key.`,
      },
    });
    return false;
  }
  res.status(503).json({
    error: {
      type: 'missing_credentials',
      provider: r.provider.info.id,
      message: `No API key for ${r.provider.info.label}. Add one in Settings, send it as x-provider-key, or set the server env var.`,
    },
  });
  return false;
}

/** Where a run's results are saved: into `set_id` when given, otherwise a new
 *  set named `set_name`. Console (cookie) runs save by default; API-key runs
 *  save only when they name a set or pass `save=true`, so scripted calls
 *  don't pile up sets. `save=false` always opts out. Anonymous runs are never
 *  saved. Responds and returns undefined on a bad request. */
interface SaveTarget { setId?: string; newName?: string }

function saveTarget(req: Request, res: Response): SaveTarget | null | undefined {
  const body = req.body as Record<string, unknown> | undefined;
  const pick = (k: string) => {
    const v = body?.[k] ?? req.query[k];
    return typeof v === 'string' && v.trim() ? v.trim() : undefined;
  };
  const setId = pick('set_id');
  const setName = pick('set_name');
  const save = pick('save');
  if (save === 'false') return null;

  if (!req.user) {
    if (setId || setName) {
      res.status(401).json({ error: { type: 'unauthorized', message: 'Sign in to save results to a set.' } });
      return undefined;
    }
    return null;
  }
  if (setId) {
    if (!getSet(req.user.id, setId)) {
      res.status(404).json({ error: { type: 'not_found', message: `No set ${setId}` } });
      return undefined;
    }
    return { setId };
  }
  if (req.viaApiKey && !setName && save !== 'true') return null;
  if (setName) {
    const invalid = validateSetName(setName);
    if (invalid) {
      res.status(400).json({ error: { type: 'invalid_request', message: invalid } });
      return undefined;
    }
  }
  return { newName: setName ?? defaultSetName() };
}

function openTarget(user: User, t: SaveTarget): ResultSet {
  return t.setId ? getSet(user.id, t.setId)! : createSet(user.id, t.newName!);
}

/* ---------- meta ---------- */

app.get('/health', (req, res) => {
  const stored = req.user && masterKeyConfigured() ? listKeys(req.user.id) : [];
  // Mirrors resolve(): anonymous callers can't use env keys once accounts exist.
  const envOpen = Boolean(req.user) || !masterKeyConfigured();
  const providers = PROVIDERS.map((p) => {
    const env = p.isConfigured() && (envOpen || p.info.id === 'mock');
    const byok = stored.some((k) => k.provider === p.info.id);
    return {
      ...p.info,
      /** Usable by this caller: via the operator's env, or a stored BYOK key. */
      ready: env || byok,
      source: env ? 'env' : byok ? 'byok' : null,
    };
  });
  res.json({
    status: 'ok',
    model: getProvider(DEFAULT_PROVIDER).info.defaultModel,
    taxonomy_version: TAXONOMY_VERSION,
    default_provider: DEFAULT_PROVIDER,
    key_storage: masterKeyConfigured(),
    user: req.user ?? null,
    providers,
    inference: providers.some((p) => p.ready && p.id !== 'mock'),
  });
});

/* ---------- auth ---------- */

app.post('/v1/auth/register', async (req, res) => {
  if (!masterKeyConfigured()) {
    res.status(503).json({ error: { type: 'configuration_error', message: 'MASTER_KEY is not set, so accounts cannot be created.' } });
    return;
  }
  const { email, password, name } = req.body as
    { email?: string; password?: string; name?: string };
  if (!email || !password) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Email and password are required.' } });
    return;
  }
  const invalid = validateCredentials(email, password);
  if (invalid) {
    res.status(400).json({ error: { type: 'invalid_request', message: invalid } });
    return;
  }
  const result = await register(email, password, name);
  if ('error' in result) {
    res.status(409).json({ error: { type: 'conflict', message: result.error } });
    return;
  }
  res.cookie(COOKIE_NAME, issueToken(result.user), cookieOptions);
  res.status(201).json({ user: result.user });
});

app.post('/v1/auth/login', async (req, res) => {
  if (!masterKeyConfigured()) {
    res.status(503).json({ error: { type: 'configuration_error', message: 'MASTER_KEY is not set, so sign-in is unavailable.' } });
    return;
  }
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'Email and password are required.' } });
    return;
  }
  const result = await authenticate(email, password);
  if ('error' in result) {
    res.status(401).json({ error: { type: 'unauthorized', message: result.error } });
    return;
  }
  res.cookie(COOKIE_NAME, issueToken(result.user), cookieOptions);
  res.json({ user: result.user });
});

app.post('/v1/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.status(204).end();
});

app.get('/v1/auth/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

/* ---------- SDK credentials ---------- */

/** Minting credentials is a session-only action, so a leaked SDK key cannot
 *  escalate by creating more keys. */
function requireSession(req: Request, res: Response): User | null {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (req.viaApiKey) {
    res.status(403).json({
      error: { type: 'forbidden', message: 'Sign in from the console to manage API keys.' },
    });
    return null;
  }
  return user;
}

app.get('/v1/api-keys', (req, res) => {
  const user = requireSession(req, res);
  if (!user) return;
  res.json({ keys: listApiKeys(user.id) });
});

app.post('/v1/api-keys', (req, res) => {
  const user = requireSession(req, res);
  if (!user) return;
  const { name } = req.body as { name?: string };
  const created = createApiKey(user.id, name);
  // The secret appears in this response only.
  res.status(201).json(created);
});

app.delete('/v1/api-keys/:id', (req, res) => {
  const user = requireSession(req, res);
  if (!user) return;
  res.status(revokeApiKey(user.id, req.params.id) ? 204 : 404).end();
});

/* ---------- BYOK: keys are encrypted at rest, never returned ---------- */

app.get('/v1/keys', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (!masterKeyConfigured()) {
    res.status(503).json({ error: { type: 'configuration_error', message: 'MASTER_KEY is not set, so keys cannot be stored. Generate one with `openssl rand -hex 32`.' } });
    return;
  }
  res.json({ keys: listKeys(user.id) });
});

app.post('/v1/keys', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (!masterKeyConfigured()) {
    res.status(503).json({ error: { type: 'configuration_error', message: 'MASTER_KEY is not set, so keys cannot be stored.' } });
    return;
  }
  const { provider, api_key: apiKey, label } = req.body as
    { provider?: string; api_key?: string; label?: string };

  if (typeof provider !== 'string' || typeof apiKey !== 'string' || !provider || !apiKey.trim()) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'provider and api_key are required.' } });
    return;
  }
  let info;
  try {
    info = getProvider(provider).info;
  } catch {
    res.status(400).json({ error: { type: 'invalid_request', message: `Unknown provider: ${provider}` } });
    return;
  }
  if (info.id === 'mock') {
    res.status(400).json({ error: { type: 'invalid_request', message: 'The local mock needs no key.' } });
    return;
  }
  const trimmed = apiKey.trim();
  if (info.keyPrefix && !trimmed.startsWith(info.keyPrefix)) {
    res.status(400).json({ error: { type: 'invalid_request', message: `A ${info.label} key normally starts with "${info.keyPrefix}". Check you pasted the right one.` } });
    return;
  }
  res.status(201).json({ key: saveKey(user.id, info.id, trimmed, label) });
});

/** Confirm a provider's credentials actually work, by running one tiny image
 *  through it. Cheap, and it surfaces a bad key at setup rather than mid-batch. */
app.post('/v1/verify', async (req: Request, res: Response) => {
  const resolved = resolve(req);
  if (!ready(resolved)) {
    const error = !resolved.envAllowed && resolved.provider.isConfigured()
      ? `Sign in to check ${resolved.provider.info.label}.`
      : `No key stored for ${resolved.provider.info.label}.`;
    res.status(400).json({ ok: false, error });
    return;
  }
  // 1x1 PNG — enough to exercise auth without a real inference bill.
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  try {
    await resolved.provider.extract({
      buffer: pixel, mediaType: 'image/png',
      model: resolved.model, apiKey: resolved.apiKey,
      fields: resolved.fields, prompt: resolved.prompt,
    });
    res.json({ ok: true, provider: resolved.provider.info.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const auth = /401|403|authentication|invalid.*key|unauthor|permission/i.test(message);
    res.status(200).json({
      ok: false,
      provider: resolved.provider.info.id,
      error: auth
        ? `${resolved.provider.info.label} rejected that key.`
        : `${resolved.provider.info.label} could not be reached: ${message.slice(0, 160)}`,
    });
  }
});

app.delete('/v1/keys/:id', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.status(deleteKey(user.id, req.params.id) ? 204 : 404).end();
});

/** The taxonomy is a first-class versioned artifact, so clients can fetch it
 *  rather than hardcoding a copy (§2.2). */
app.get('/v1/taxonomy', (_req, res) => {
  res.json({
    taxonomy_version: TAXONOMY_VERSION,
    attributes: TAXONOMY,
    categories: GARMENT_ATTRIBUTES,
  });
});

/* ---------- extraction schema: the user's own fields + prompt ---------- */

app.get('/v1/schema', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const schema = getSchema(user.id);
  res.json({ ...schema, default_prompt: DEFAULT_PROMPT, categories: GARMENT_CATEGORIES });
});

app.put('/v1/schema', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { fields, prompt } = req.body as { fields?: unknown; prompt?: string | null };
  const invalid = validateFields(fields);
  if (invalid) {
    res.status(400).json({ error: { type: 'invalid_request', message: invalid } });
    return;
  }
  if (prompt != null && typeof prompt !== 'string') {
    res.status(400).json({ error: { type: 'invalid_request', message: 'prompt must be text.' } });
    return;
  }
  if (typeof prompt === 'string' && prompt.length > 8000) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'That prompt is over 8000 characters.' } });
    return;
  }
  res.json(saveSchema(user.id, fields as FieldDef[], prompt ?? null));
});

app.post('/v1/schema/reset', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({ ...resetSchema(user.id), default_prompt: DEFAULT_PROMPT });
});

/* ---------- §3.1 synchronous API ---------- */

app.post('/v1/tag', upload.array('images', MAX_IMAGES_PER_REQUEST),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const resolved = resolve(req);
      if (!requireReady(resolved, res)) return;
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (files.length === 0) {
        res.status(400).json({ error: { type: 'invalid_request', message: 'No images uploaded. Send multipart/form-data with one or more `images` fields.' } });
        return;
      }

      const target = saveTarget(req, res);
      if (target === undefined) return;

      const started = Date.now();
      const products = groupByStem(files);
      const results: ProductResult[] = [];
      for (const product of products) {
        results.push(await runProduct(resolved.provider, product, {
          concurrency: 4, model: resolved.model, apiKey: resolved.apiKey,
          fields: resolved.fields, prompt: resolved.prompt,
        }));
      }

      const run = {
        request_id: `req_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        taxonomy_version: TAXONOMY_VERSION,
        provider: resolved.provider.info.id,
        model: resolved.model ?? resolved.provider.info.defaultModel,
      };
      // Saved only once every product is done, so a failed request leaves no half set.
      let set: ResultSet | null = null;
      if (target && req.user) {
        set = openTarget(req.user, target);
        products.forEach((p, i) => saveProduct(set!.id, results[i]!, p.images, run));
      }

      res.json({
        ...run,
        generated_at: new Date().toISOString(),
        latency_ms: Date.now() - started,
        set: set ? { id: set.id, name: set.name } : null,
        products: results,
      });
    } catch (err) {
      next(err);
    }
  });

/* ---------- §3.2 batch API ---------- */

app.post('/v1/jobs', upload.array('images', MAX_IMAGES_PER_REQUEST),
  (req: Request, res: Response) => {
    const resolved = resolve(req);
    if (!requireReady(resolved, res)) return;
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      res.status(400).json({ error: { type: 'invalid_request', message: 'No images uploaded.' } });
      return;
    }

    const target = saveTarget(req, res);
    if (target === undefined) return;
    // Created up front so the client can open the set while the job fills it.
    const set = target && req.user ? openTarget(req.user, target) : null;
    const run = {
      request_id: `req_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      taxonomy_version: TAXONOMY_VERSION,
      provider: resolved.provider.info.id,
      model: resolved.model ?? resolved.provider.info.defaultModel,
    };

    const products = groupByStem(files);
    const job = jobs.create(files.length, req.user?.id ?? null);
    res.status(202).json({
      job_id: job.id, status: job.status, total_images: job.total_images,
      set: set ? { id: set.id, name: set.name } : null,
    });

    // Run after responding — the client polls for progress.
    void (async () => {
      jobs.update(job.id, { status: 'running' });
      try {
        for (const product of products) {
          const result = await runProduct(resolved.provider, product, {
            concurrency: 2, // batch yields to synchronous traffic
            model: resolved.model,
            apiKey: resolved.apiKey,
            fields: resolved.fields,
            prompt: resolved.prompt,
            onImageDone: (failed, usage) => {
              const j = jobs.get(job.id);
              if (!j) return;
              jobs.update(job.id, {
                processed_images: j.processed_images + 1,
                failed_images: j.failed_images + (failed ? 1 : 0),
                usage: {
                  input_tokens: j.usage.input_tokens + usage.inputTokens,
                  output_tokens: j.usage.output_tokens + usage.outputTokens,
                },
              });
            },
          });
          // Saved per product, so finished work survives a restart or expiry.
          if (set) saveProduct(set.id, result, product.images, run);
          const j = jobs.get(job.id);
          if (!j) return; // job expired
          jobs.update(job.id, { products: [...j.products, result] });
        }
        jobs.update(job.id, { status: 'completed' });
      } catch (err) {
        jobs.update(job.id, {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  });

/** Jobs belong to whoever created them. Anonymous runs are only listable when
 *  there are no accounts at all (local single-user setup). */
app.get('/v1/jobs', (req, res) => {
  const owner = req.user?.id ?? null;
  const visible = owner || !masterKeyConfigured() ? jobs.list(owner) : [];
  res.json({
    jobs: visible.map((j) => ({
      job_id: j.id, status: j.status, created_at: j.created_at,
      processed_images: j.processed_images, total_images: j.total_images,
    })),
  });
});

app.get('/v1/jobs/:id', (req, res) => {
  const found = jobs.get(req.params.id);
  // Someone else's job looks exactly like a missing one.
  const job = found && found.owner === (req.user?.id ?? null) ? found : undefined;
  if (!job) {
    res.status(404).json({ error: { type: 'not_found', message: `No job ${req.params.id}` } });
    return;
  }
  // Partial results are available while the job runs (§2.6).
  res.json({
    job_id: job.id,
    status: job.status,
    created_at: job.created_at,
    updated_at: job.updated_at,
    progress: {
      processed: job.processed_images,
      total: job.total_images,
      failed: job.failed_images,
      pct: job.total_images ? Math.round((job.processed_images / job.total_images) * 100) : 0,
    },
    usage: job.usage,
    products: job.products,
    ...(job.error ? { error: job.error } : {}),
  });
});

/* ---------- saved result sets ---------- */

app.get('/v1/sets', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({ sets: listSets(user.id) });
});

app.post('/v1/sets', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { name } = req.body as { name?: unknown };
  const invalid = validateSetName(name);
  if (invalid) {
    res.status(400).json({ error: { type: 'invalid_request', message: invalid } });
    return;
  }
  res.status(201).json(createSet(user.id, name as string));
});

app.get('/v1/sets/:id', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const set = readSet(user.id, req.params.id);
  if (!set) {
    res.status(404).json({ error: { type: 'not_found', message: `No set ${req.params.id}` } });
    return;
  }
  res.json(set);
});

app.patch('/v1/sets/:id', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { name } = req.body as { name?: unknown };
  const invalid = validateSetName(name);
  if (invalid) {
    res.status(400).json({ error: { type: 'invalid_request', message: invalid } });
    return;
  }
  const set = renameSet(user.id, req.params.id, name as string);
  if (!set) {
    res.status(404).json({ error: { type: 'not_found', message: `No set ${req.params.id}` } });
    return;
  }
  res.json(set);
});

app.delete('/v1/sets/:id', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.status(deleteSet(user.id, req.params.id) ? 204 : 404).end();
});

app.delete('/v1/sets/:id/products/:productId', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.status(deleteProduct(user.id, req.params.id, req.params.productId) ? 204 : 404).end();
});

app.get('/v1/sets/:id/images/:imageId', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const img = readImage(user.id, req.params.id, req.params.imageId);
  if (!img) {
    res.status(404).json({ error: { type: 'not_found', message: 'No such image in this set.' } });
    return;
  }
  res.set('content-type', img.mediaType);
  res.set('cache-control', 'private, max-age=86400, immutable');
  res.send(img.data);
});

/** Reviewer corrections. `value: null` records a rejection. */
app.put('/v1/sets/:id/corrections', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const c = req.body as {
    product_id?: unknown; category?: unknown; attribute?: unknown; value?: unknown; display?: unknown;
  };
  const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
  if (!text(c.product_id, 64) || !text(c.category, 40) || !text(c.attribute, 40)
    || !(c.value === null || text(c.value, 400))
    || !(c.display === null || c.display === undefined || text(c.display, 400))) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'product_id, category and attribute are required; value is text or null.' } });
    return;
  }
  const saved = putCorrection(user.id, req.params.id, {
    product_id: c.product_id as string, category: c.category as string,
    attribute: c.attribute as string, value: c.value as string | null,
    display: (c.display as string | null | undefined) ?? null,
  });
  if (!saved) {
    res.status(404).json({ error: { type: 'not_found', message: 'No such product in this set.' } });
    return;
  }
  res.json(saved);
});

app.delete('/v1/sets/:id/corrections', (req, res) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const q = req.query as Record<string, string | undefined>;
  if (!q.product_id || !q.category || !q.attribute) {
    res.status(400).json({ error: { type: 'invalid_request', message: 'product_id, category and attribute are required.' } });
    return;
  }
  res.status(clearCorrection(user.id, req.params.id, q.product_id, q.category, q.attribute) ? 204 : 404).end();
});

/* ---------- errors ---------- */

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError || err instanceof InvalidRequest) {
    res.status(400).json({ error: { type: 'invalid_request', message: err.message } });
    return;
  }
  const message = err instanceof Error ? err.message : 'unexpected error';
  console.error('[api]', message);
  res.status(500).json({ error: { type: 'internal_error', message } });
});

app.listen(PORT, () => {
  const ready = PROVIDERS.filter((p) => p.isConfigured()).map((p) => p.info.id);
  console.log(`[api] listening on :${PORT}`);
  console.log(`[api] providers from env: ${ready.length ? ready.join(', ') : 'none'} | default: ${DEFAULT_PROVIDER}`);
  console.log(`[api] key storage: ${masterKeyConfigured() ? 'enabled (AES-256-GCM)' : 'disabled (set MASTER_KEY)'}`);
});
