'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eyebrow } from './primitives';
import {
  createApiKey, listApiKeys, revokeApiKey, type ApiKeyRecord,
} from '@/lib/apiClient';

/** Manage programmatic credentials for the SDK. The secret is shown once, at
 *  creation, because only a hash is stored server-side. */
export function SdkKeys({ signedIn }: { signedIn: boolean }) {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    if (signedIn) void listApiKeys().then(setKeys);
  }, [signedIn]);

  useEffect(refresh, [refresh]);

  if (!signedIn) {
    return (
      <p className="rounded-xl border border-line bg-raised/60 px-4 py-3 text-[12.5px] leading-relaxed text-ink-3">
        Sign in to create an API key for the SDK.
      </p>
    );
  }

  const create = async () => {
    setBusy(true);
    setError(null);
    const result = await createApiKey(name.trim() || 'SDK key');
    setBusy(false);
    if ('error' in result) { setError(result.error); return; }
    setFresh(result.secret);
    setName('');
    refresh();
  };

  return (
    <div className="flex flex-col gap-3">
      {fresh ? (
        <div className="rounded-xl border border-ok/45 bg-ok-soft px-4 py-3">
          <p className="text-[12px] font-medium text-ok">
            Copy this now — it will not be shown again.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-panel px-2.5 py-1.5 font-mono text-[11.5px]">
              {fresh}
            </code>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(fresh);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                } catch {
                  setError('Copy failed — select the key and copy it manually.');
                }
              }}
              className="shrink-0 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[11.5px] transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button" onClick={() => setFresh(null)} aria-label="Dismiss"
              className="shrink-0 rounded px-1.5 text-[15px] leading-none text-ink-3 hover:text-ink"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}

      {keys.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line-2 rounded-xl border border-line">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5">
              <span className="text-[13px] font-medium">{k.name}</span>
              <span className="font-mono text-[11px] text-ink-3">hng_live_{k.hint}…</span>
              <span className="ml-auto text-[11px] text-ink-3">
                {k.last_used_at ? 'used' : 'never used'}
              </span>
              <button
                type="button"
                onClick={async () => { await revokeApiKey(k.id); refresh(); }}
                className="rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-3 transition-colors hover:border-danger hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex gap-2">
        <input
          id="sdk-key-name"
          value={name}
          onChange={(e) => { setName(e.target.value); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void create(); }}
          placeholder="What is this key for? e.g. nightly backfill"
          className="min-w-0 flex-1 rounded-lg border border-line bg-ground px-3 py-2 text-[12.5px] outline-none transition-colors placeholder:text-ink-3 focus:border-accent"
        />
        <button
          type="button" onClick={() => void create()} disabled={busy}
          className="shrink-0 rounded-lg bg-accent px-3.5 py-2 text-[12.5px] font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {busy ? 'Creating…' : 'Create key'}
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-[12px] text-danger">{error}</p>
      ) : null}

      <div className="rounded-xl border border-line bg-raised/50 px-4 py-3">
        <Eyebrow>Using the SDK</Eyebrow>
        <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-ink-2">{`npm i @hanger/sdk

import { Hanger } from '@hanger/sdk';

const hanger = new Hanger({ apiKey: 'hng_live_…' });
const res = await hanger.tag([
  { filename: 'SKU_front.jpg', data: buffer },
]);`}</pre>
      </div>
    </div>
  );
}
