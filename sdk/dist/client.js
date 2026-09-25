import { ConnectionError, HangerError, errorFromResponse } from './errors.js';
const MIME = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', gif: 'image/gif',
};
const guessType = (filename) => MIME[filename.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** `process` is undefined in browsers and some edge runtimes. */
const env = (name) => typeof process !== 'undefined' ? process.env?.[name] : undefined;
export class Hanger {
    baseUrl;
    apiKey;
    timeout;
    maxRetries;
    doFetch;
    constructor(options = {}) {
        this.apiKey = options.apiKey ?? env('HANGER_API_KEY');
        this.baseUrl = (options.baseUrl
            ?? env('HANGER_BASE_URL')
            ?? 'http://localhost:4000').replace(/\/+$/, '');
        this.timeout = options.timeout ?? 120_000;
        this.maxRetries = options.maxRetries ?? 2;
        this.doFetch = options.fetch ?? globalThis.fetch;
        if (typeof this.doFetch !== 'function') {
            throw new TypeError('No fetch implementation found. Use Node 18+, or pass one via `fetch`.');
        }
    }
    /** Tag one or more products. Images are grouped into products by filename
     *  stem, so `SKU_front.jpg` and `SKU_back.jpg` merge into one result.
     *  Retried only on a 429: after a 5xx or a timeout the server may already
     *  have run (and billed) some of the images. */
    async tag(images, options = {}) {
        const { form, query } = this.upload('tag', images, options);
        return this.request('POST', `/v1/tag${query}`, { body: form, signal: options.signal, retry: 'rate-limit' });
    }
    /** Start a batch job and return at once. Poll with `getJob()` or use
     *  `waitForJob()`. When saving (see `TagOptions.save`), each finished
     *  product is saved to the job's set as it completes. Not retried: a retry
     *  could start a second job. */
    async submitJob(images, options = {}) {
        const { form, query } = this.upload('submitJob', images, options);
        return this.request('POST', `/v1/jobs${query}`, { body: form, signal: options.signal, retry: 'none' });
    }
    /** Status, progress, token usage, and the products finished so far. */
    getJob(id, signal) {
        return this.request('GET', `/v1/jobs/${encodeURIComponent(id)}`, { signal });
    }
    /** Your 25 most recent jobs. */
    async listJobs(signal) {
        return (await this.request('GET', '/v1/jobs', { signal })).jobs;
    }
    /** Poll a job until it completes or fails. Resolves with the final job
     *  either way; check `job.status`. */
    async waitForJob(id, options = {}) {
        const interval = options.intervalMs ?? 2000;
        const deadline = Date.now() + (options.timeoutMs ?? 30 * 60_000);
        for (;;) {
            const job = await this.getJob(id, options.signal);
            options.onProgress?.(job);
            if (job.status === 'completed' || job.status === 'failed' || job.status === 'canceled')
                return job;
            if (Date.now() + interval > deadline) {
                throw new ConnectionError(`Job ${id} was still ${job.status} when waitForJob timed out.`);
            }
            await sleep(interval);
        }
    }
    /** The built-in taxonomy: every attribute, its values, and which garment
     *  categories it applies to. */
    taxonomy(signal) {
        return this.request('GET', '/v1/taxonomy', { signal });
    }
    /** Replace the account's field set (send every field you want to keep)
     *  and, optionally, the system instructions. `prompt: null` restores the
     *  default instructions. */
    updateSchema(fields, prompt = null, signal) {
        return this.request('PUT', '/v1/schema', { json: { fields, prompt }, signal });
    }
    /** Restore the default fields and instructions. */
    resetSchema(signal) {
        return this.request('POST', '/v1/schema/reset', { signal });
    }
    upload(method, images, options) {
        if (images.length === 0) {
            throw new TypeError(`Pass at least one image to ${method}().`);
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
        if (options.setId)
            query.set('set_id', options.setId);
        if (options.setName)
            query.set('set_name', options.setName);
        if (options.save !== undefined)
            query.set('save', String(options.save));
        return { form, query: query.size ? `?${query}` : '' };
    }
    /** Service status, the active model, and which providers are usable. */
    health(signal) {
        return this.request('GET', '/health', { signal });
    }
    /** The account's current field set and instructions. */
    getSchema(signal) {
        return this.request('GET', '/v1/schema', { signal });
    }
    /** Saved result sets, most recently updated first. */
    async listSets(signal) {
        const res = await this.request('GET', '/v1/sets', { signal });
        return res.sets;
    }
    /** One set with every saved product and the reviewer corrections. */
    getSet(id, signal) {
        return this.request('GET', `/v1/sets/${encodeURIComponent(id)}`, { signal });
    }
    createSet(name, signal) {
        return this.request('POST', '/v1/sets', { json: { name }, signal });
    }
    renameSet(id, name, signal) {
        return this.request('PATCH', `/v1/sets/${encodeURIComponent(id)}`, { json: { name }, signal });
    }
    /** Deletes the set, its products, corrections and stored images. */
    async deleteSet(id, signal) {
        await this.request('DELETE', `/v1/sets/${encodeURIComponent(id)}`, { signal });
    }
    /** Remove one product, with its images and corrections, from a set. */
    async deleteProduct(setId, productId, signal) {
        await this.request('DELETE', `/v1/sets/${encodeURIComponent(setId)}/products/${encodeURIComponent(productId)}`, { signal });
    }
    /** The original bytes of an image saved in a set. */
    getSetImage(setId, imageId, signal) {
        return this.request('GET', `/v1/sets/${encodeURIComponent(setId)}/images/${encodeURIComponent(imageId)}`, { signal, binary: true });
    }
    /** Record a reviewer decision on one attribute. `value: null` records a
     *  rejection: the value was wrong and should be cleared downstream. */
    saveCorrection(setId, correction, signal) {
        return this.request('PUT', `/v1/sets/${encodeURIComponent(setId)}/corrections`, {
            json: {
                product_id: correction.productId, category: correction.category,
                attribute: correction.attribute, value: correction.value, display: correction.display ?? null,
            },
            signal,
        });
    }
    /** Undo a correction. Resolves quietly when there was none. */
    async clearCorrection(setId, target, signal) {
        const qs = new URLSearchParams({
            product_id: target.productId, category: target.category, attribute: target.attribute,
        });
        try {
            await this.request('DELETE', `/v1/sets/${encodeURIComponent(setId)}/corrections?${qs}`, { signal });
        }
        catch (err) {
            if (err instanceof HangerError && err.status === 404)
                return;
            throw err;
        }
    }
    async request(method, path, init = {}) {
        const policy = init.retry ?? 'all';
        const maxRetries = policy === 'none' ? 0 : this.maxRetries;
        const headers = {};
        if (this.apiKey)
            headers.authorization = `Bearer ${this.apiKey}`;
        let payload = init.body;
        if (init.json !== undefined) {
            headers['content-type'] = 'application/json';
            payload = JSON.stringify(init.json);
        }
        let lastError;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            // Our own timeout, combined with any caller-supplied signal.
            const timer = new AbortController();
            const timeoutId = setTimeout(() => timer.abort(), this.timeout);
            const signals = [timer.signal, init.signal].filter(Boolean);
            try {
                const response = await this.doFetch(`${this.baseUrl}${path}`, {
                    method,
                    headers,
                    body: payload,
                    signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
                });
                if (response.ok) {
                    if (response.status === 204)
                        return null;
                    if (init.binary) {
                        return {
                            data: await response.arrayBuffer(),
                            contentType: response.headers.get('content-type') ?? 'application/octet-stream',
                        };
                    }
                    return (await response.json());
                }
                // Retry only what might succeed on a second try.
                const retryable = response.status === 429
                    || (policy === 'all' && response.status >= 500);
                if (retryable && attempt < maxRetries) {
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
                if (err instanceof HangerError)
                    throw err;
                lastError = err;
                // The request may have reached the server; only `all` retries it.
                if (policy === 'all' && attempt < maxRetries) {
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
