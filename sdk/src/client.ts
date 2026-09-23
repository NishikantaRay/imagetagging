import { ConnectionError, errorFromResponse } from './errors.js';
import type {
  Health, ImageInput, ProviderId, Schema, TagResponse,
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
  signal?: AbortSignal;
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif',
};

const guessType = (filename: string): string =>
  MIME[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Hanger {
  readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly doFetch: typeof globalThis.fetch;

  constructor(options: HangerOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.HANGER_API_KEY;
    this.baseUrl = (options.baseUrl
      ?? process.env.HANGER_BASE_URL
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
   *  stem, so `SKU_front.jpg` and `SKU_back.jpg` merge into one result. */
  async tag(images: readonly ImageInput[], options: TagOptions = {}): Promise<TagResponse> {
    if (images.length === 0) {
      throw new TypeError('Pass at least one image to tag().');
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

    return this.request<TagResponse>(
      'POST',
      `/v1/tag${query.size ? `?${query}` : ''}`,
      { body: form, signal: options.signal },
    );
  }

  /** Service status, the active model, and which providers are usable. */
  health(signal?: AbortSignal): Promise<Health> {
    return this.request<Health>('GET', '/health', { signal });
  }

  /** The account's current field set and instructions. */
  getSchema(signal?: AbortSignal): Promise<Schema> {
    return this.request<Schema>('GET', '/v1/schema', { signal });
  }

  private async request<T>(
    method: string,
    path: string,
    init: { body?: BodyInit; signal?: AbortSignal } = {},
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      // Our own timeout, combined with any caller-supplied signal.
      const timer = new AbortController();
      const timeoutId = setTimeout(() => timer.abort(), this.timeout);
      const signals = [timer.signal, init.signal].filter(Boolean) as AbortSignal[];

      try {
        const response = await this.doFetch(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: init.body,
          signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
        });

        if (response.ok) {
          return (await response.json()) as T;
        }

        // Retry only what might succeed on a second try.
        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < this.maxRetries) {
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
        if (err instanceof Error && err.name === 'HangerError') throw err;
        if (err && typeof err === 'object' && 'status' in err) throw err;

        lastError = err;
        if (attempt < this.maxRetries) {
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
