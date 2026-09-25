import { ConnectionError, HangerError, errorFromResponse } from './errors.js';
import type {
  Correction, FieldDef, Health, ImageInput, Job, JobSummary, ProviderId, ResultSet, ResultSetDetail,
  ResultSetSummary, SavedSchema, Schema, SetImage, SubmittedJob, TagResponse, Taxonomy,
} from './types.js';

export interface HangerOptions {
  /** `hng_live_…`, from the console. Falls back to HANGER_API_KEY. */
  apiKey?: string;
  /** Defaults to HANGER_BASE_URL, then http://localhost:4000. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Default 120_000. */
  timeout?: number;
  /** Retries on 429 and 5xx. Default 2. */
  maxRetries?: number;
  /** Swap in a custom fetch, e.g. one with a proxy agent. */
  fetch?: typeof globalThis.fetch;
}

export interface TagOptions {
  /** Which engine runs the extraction. Defaults to the account's provider. */
  provider?: ProviderId;
  /** A specific model id; defaults to the provider's own default. */
  model?: string;
  /** Append the results to this saved set. */
  setId?: string;
  /** Name for a new set. Ignored when `setId` is given. */
  setName?: string;
  /** With an API key, results are saved only when you pass `setId`,
   *  `setName` or `save: true`. `save: false` never saves. */
  save?: boolean;
  signal?: AbortSignal;
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif',
};

const guessType = (filename: string): string =>
  MIME[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `process` is undefined in browsers and some edge runtimes. */
const env = (name: string): string | undefined =>
  typeof process !== 'undefined' ? process.env?.[name] : undefined;

/** How a request may be retried. `all` retries 429, 5xx and connection
 *  errors. `rate-limit` retries only a 429, which the server sends before
 *  doing any work: use it for billed calls, where a retry after a 5xx or a
 *  timeout could run (and bill) the same images twice. */
type RetryPolicy = 'all' | 'rate-limit' | 'none';

export class Hanger {
  readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly doFetch: typeof globalThis.fetch;

  constructor(options: HangerOptions = {}) {
    this.apiKey = options.apiKey ?? env('HANGER_API_KEY');
    this.baseUrl = (options.baseUrl
      ?? env('HANGER_BASE_URL')
      ?? 'http://localhost:4000').replace(/\/+$/, '');
    this.timeout = options.timeout ?? 120_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.doFetch = options.fetch ?? globalThis.fetch;

    if (typeof this.doFetch !== 'function') {
      throw new TypeError(
        'No fetch implementation found. Use Node 18+, or pass one via `fetch`.',
      );
    }
  }

  /** Tag one or more products. Images are grouped into products by filename
   *  stem, so `SKU_front.jpg` and `SKU_back.jpg` merge into one result.
   *  Retried only on a 429: after a 5xx or a timeout the server may already
   *  have run (and billed) some of the images. */
  async tag(images: readonly ImageInput[], options: TagOptions = {}): Promise<TagResponse> {
    const { form, query } = this.upload('tag', images, options);
    return this.request<TagResponse>('POST', `/v1/tag${query}`, { body: form, signal: options.signal, retry: 'rate-limit' });
  }

  /** Start a batch job and return at once. Poll with `getJob()` or use
   *  `waitForJob()`. When saving (see `TagOptions.save`), each finished
   *  product is saved to the job's set as it completes. Not retried: a retry
   *  could start a second job. */
  async submitJob(images: readonly ImageInput[], options: TagOptions = {}): Promise<SubmittedJob> {
    const { form, query } = this.upload('submitJob', images, options);
    return this.request<SubmittedJob>('POST', `/v1/jobs${query}`, { body: form, signal: options.signal, retry: 'none' });
  }

  /** Status, progress, token usage, and the products finished so far. */
  getJob(id: string, signal?: AbortSignal): Promise<Job> {
    return this.request<Job>('GET', `/v1/jobs/${encodeURIComponent(id)}`, { signal });
  }

  /** Your 25 most recent jobs. */
  async listJobs(signal?: AbortSignal): Promise<JobSummary[]> {
    return (await this.request<{ jobs: JobSummary[] }>('GET', '/v1/jobs', { signal })).jobs;
  }

  /** Poll a job until it completes or fails. Resolves with the final job
   *  either way; check `job.status`. */
  async waitForJob(id: string, options: {
    intervalMs?: number; timeoutMs?: number; signal?: AbortSignal;
    onProgress?: (job: Job) => void;
  } = {}): Promise<Job> {
    const interval = options.intervalMs ?? 2000;
    const deadline = Date.now() + (options.timeoutMs ?? 30 * 60_000);
    for (;;) {
      const job = await this.getJob(id, options.signal);
      options.onProgress?.(job);
      if (job.status === 'completed' || job.status === 'failed' || job.status === 'canceled') return job;
      if (Date.now() + interval > deadline) {
        throw new ConnectionError(`Job ${id} was still ${job.status} when waitForJob timed out.`);
      }
      await sleep(interval);
    }
  }

  /** The built-in taxonomy: every attribute, its values, and which garment
   *  categories it applies to. */
  taxonomy(signal?: AbortSignal): Promise<Taxonomy> {
    return this.request<Taxonomy>('GET', '/v1/taxonomy', { signal });
  }

  /** Replace the account's field set (send every field you want to keep)
   *  and, optionally, the system instructions. `prompt: null` restores the
   *  default instructions. */
  updateSchema(fields: readonly FieldDef[], prompt: string | null = null, signal?: AbortSignal): Promise<SavedSchema> {
    return this.request<SavedSchema>('PUT', '/v1/schema', { json: { fields, prompt }, signal });
  }

  /** Restore the default fields and instructions. */
  resetSchema(signal?: AbortSignal): Promise<SavedSchema> {
    return this.request<SavedSchema>('POST', '/v1/schema/reset', { signal });
  }

  private upload(method: string, images: readonly ImageInput[], options: TagOptions) {
    if (images.length === 0) {
      throw new TypeError(`Pass at least one image to ${method}().`);
    }

    const form = new FormData();
    for (const img of images) {
      const type = img.contentType ?? guessType(img.filename);
      const blob = img.data instanceof Blob
        ? img.data
        // A fresh Uint8Array copy keeps Blob happy across Node versions.
        : new Blob([new Uint8Array(img.data as ArrayBuffer)], { type });
      form.append('images', blob, img.filename);
    }

    const query = new URLSearchParams();
    if (options.provider) query.set('provider', options.provider);
    if (options.model) query.set('model', options.model);
    if (options.setId) query.set('set_id', options.setId);
    if (options.setName) query.set('set_name', options.setName);
    if (options.save !== undefined) query.set('save', String(options.save));
    return { form, query: query.size ? `?${query}` : '' };
  }

  /** Service status, the active model, and which providers are usable. */
  health(signal?: AbortSignal): Promise<Health> {
    return this.request<Health>('GET', '/health', { signal });
  }

  /** The account's current field set and instructions. */
  getSchema(signal?: AbortSignal): Promise<Schema> {
    return this.request<Schema>('GET', '/v1/schema', { signal });
  }

  /** Saved result sets, most recently updated first. */
  async listSets(signal?: AbortSignal): Promise<ResultSetSummary[]> {
    const res = await this.request<{ sets: ResultSetSummary[] }>('GET', '/v1/sets', { signal });
    return res.sets;
  }

  /** One set with every saved product and the reviewer corrections. */
  getSet(id: string, signal?: AbortSignal): Promise<ResultSetDetail> {
    return this.request<ResultSetDetail>('GET', `/v1/sets/${encodeURIComponent(id)}`, { signal });
  }

  createSet(name: string, signal?: AbortSignal): Promise<ResultSet> {
    return this.request<ResultSet>('POST', '/v1/sets', { json: { name }, signal });
  }

  renameSet(id: string, name: string, signal?: AbortSignal): Promise<ResultSet> {
    return this.request<ResultSet>('PATCH', `/v1/sets/${encodeURIComponent(id)}`, { json: { name }, signal });
  }

  /** Deletes the set, its products, corrections and stored images. */
  async deleteSet(id: string, signal?: AbortSignal): Promise<void> {
    await this.request<null>('DELETE', `/v1/sets/${encodeURIComponent(id)}`, { signal });
  }

  /** Remove one product, with its images and corrections, from a set. */
  async deleteProduct(setId: string, productId: string, signal?: AbortSignal): Promise<void> {
    await this.request<null>('DELETE',
      `/v1/sets/${encodeURIComponent(setId)}/products/${encodeURIComponent(productId)}`, { signal });
  }

  /** The original bytes of an image saved in a set. */
  getSetImage(setId: string, imageId: string, signal?: AbortSignal): Promise<SetImage> {
    return this.request<SetImage>('GET',
      `/v1/sets/${encodeURIComponent(setId)}/images/${encodeURIComponent(imageId)}`, { signal, binary: true });
  }

  /** Record a reviewer decision on one attribute. `value: null` records a
   *  rejection: the value was wrong and should be cleared downstream. */
  saveCorrection(setId: string, correction: {
    productId: string; category: string; attribute: string;
    value: string | null; display?: string | null;
  }, signal?: AbortSignal): Promise<Correction> {
    return this.request<Correction>('PUT', `/v1/sets/${encodeURIComponent(setId)}/corrections`, {
      json: {
        product_id: correction.productId, category: correction.category,
        attribute: correction.attribute, value: correction.value, display: correction.display ?? null,
      },
      signal,
    });
  }

  /** Undo a correction. Resolves quietly when there was none. */
  async clearCorrection(setId: string, target: {
    productId: string; category: string; attribute: string;
  }, signal?: AbortSignal): Promise<void> {
    const qs = new URLSearchParams({
      product_id: target.productId, category: target.category, attribute: target.attribute,
    });
    try {
      await this.request<null>('DELETE', `/v1/sets/${encodeURIComponent(setId)}/corrections?${qs}`, { signal });
    } catch (err) {
      if (err instanceof HangerError && err.status === 404) return;
      throw err;
    }
  }

  private async request<T>(
    method: string,
    path: string,
    init: { body?: BodyInit; json?: unknown; signal?: AbortSignal; retry?: RetryPolicy; binary?: boolean } = {},
  ): Promise<T> {
    const policy = init.retry ?? 'all';
    const maxRetries = policy === 'none' ? 0 : this.maxRetries;
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    let payload = init.body;
    if (init.json !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(init.json);
    }

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      // Our own timeout, combined with any caller-supplied signal.
      const timer = new AbortController();
      const timeoutId = setTimeout(() => timer.abort(), this.timeout);
      const signals = [timer.signal, init.signal].filter(Boolean) as AbortSignal[];

      try {
        const response = await this.doFetch(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: payload,
          signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
        });

        if (response.ok) {
          if (response.status === 204) return null as T;
          if (init.binary) {
            return {
              data: await response.arrayBuffer(),
              contentType: response.headers.get('content-type') ?? 'application/octet-stream',
            } as T;
          }
          return (await response.json()) as T;
        }

        // Retry only what might succeed on a second try.
        const retryable = response.status === 429
          || (policy === 'all' && response.status >= 500);
        if (retryable && attempt < maxRetries) {
          await sleep(2 ** attempt * 500);
          continue;
        }
        const body: unknown = await response.json().catch(() => null);
        throw errorFromResponse(
          response.status, body, response.headers.get('x-request-id') ?? undefined,
        );
      } catch (err) {
        // A caller's abort is intentional; surface it unchanged.
        if (init.signal?.aborted) throw err;
        if (err instanceof HangerError) throw err;

        lastError = err;
        // The request may have reached the server; only `all` retries it.
        if (policy === 'all' && attempt < maxRetries) {
          await sleep(2 ** attempt * 500);
          continue;
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }

    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new ConnectionError(`Could not reach ${this.baseUrl}: ${detail}`);
  }
}
