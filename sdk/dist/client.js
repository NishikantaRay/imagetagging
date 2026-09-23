import { ConnectionError, errorFromResponse } from './errors.js';
const MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', gif: 'image/gif',
};
const guessType = (filename) => MIME[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export class Hanger {
    baseUrl;
    apiKey;
    timeout;
    maxRetries;
    doFetch;
    constructor(options = {}) {
        this.apiKey = options.apiKey ?? process.env.HANGER_API_KEY;
        this.baseUrl = (options.baseUrl
            ?? process.env.HANGER_BASE_URL
            ?? 'http://localhost:4000').replace(/\/+$/, '');
        this.timeout = options.timeout ?? 120_000;
        this.maxRetries = options.maxRetries ?? 2;
        this.doFetch = options.fetch ?? globalThis.fetch;
        if (typeof this.doFetch !== 'function') {
            throw new TypeError('No fetch implementation found. Use Node 18+, or pass one via `fetch`.');
        }
    }
    /** Tag one or more products. Images are grouped into products by filename
     *  stem, so `SKU_front.jpg` and `SKU_back.jpg` merge into one result. */
    async tag(images, options = {}) {
        if (images.length === 0) {
            throw new TypeError('Pass at least one image to tag().');
        }
        const form = new FormData();
        for (const img of images) {
            const type = img.contentType ?? guessType(img.filename);
            const blob = img.data instanceof Blob
                ? img.data
                // A fresh Uint8Array copy keeps Blob happy across Node versions.
                : new Blob([new Uint8Array(img.data)], { type });
            form.append('images', blob, img.filename);
        }
        const query = new URLSearchParams();
        if (options.provider)
            query.set('provider', options.provider);
        if (options.model)
            query.set('model', options.model);
        return this.request('POST', `/v1/tag${query.size ? `?${query}` : ''}`, { body: form, signal: options.signal });
    }
    /** Service status, the active model, and which providers are usable. */
    health(signal) {
        return this.request('GET', '/health', { signal });
    }
    /** The account's current field set and instructions. */
    getSchema(signal) {
        return this.request('GET', '/v1/schema', { signal });
    }
    async request(method, path, init = {}) {
        const headers = {};
        if (this.apiKey)
            headers.authorization = `Bearer ${this.apiKey}`;
        let lastError;
        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
            // Our own timeout, combined with any caller-supplied signal.
            const timer = new AbortController();
            const timeoutId = setTimeout(() => timer.abort(), this.timeout);
            const signals = [timer.signal, init.signal].filter(Boolean);
            try {
                const response = await this.doFetch(`${this.baseUrl}${path}`, {
                    method,
                    headers,
                    body: init.body,
                    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
                });
                if (response.ok) {
                    return (await response.json());
                }
                // Retry only what might succeed on a second try.
                const retryable = response.status === 429 || response.status >= 500;
                if (retryable && attempt < this.maxRetries) {
                    await sleep(2 ** attempt * 500);
                    continue;
                }
                const body = await response.json().catch(() => null);
                throw errorFromResponse(response.status, body, response.headers.get('x-request-id') ?? undefined);
            }
            catch (err) {
                // A caller's abort is intentional; surface it unchanged.
                if (init.signal?.aborted)
                    throw err;
                if (err instanceof Error && err.name === 'HangerError')
                    throw err;
                if (err && typeof err === 'object' && 'status' in err)
                    throw err;
                lastError = err;
                if (attempt < this.maxRetries) {
                    await sleep(2 ** attempt * 500);
                    continue;
                }
            }
            finally {
                clearTimeout(timeoutId);
            }
        }
        const detail = lastError instanceof Error ? lastError.message : String(lastError);
        throw new ConnectionError(`Could not reach ${this.baseUrl}: ${detail}`);
    }
}
