'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eyebrow } from './primitives';
import { SdkKeys } from './SdkKeys';
import {
  deleteKey, listKeys, saveKey,
  type ApiHealth, type ProviderInfo, type StoredKey,
} from '@/lib/apiClient';

export function SettingsDialog({ health, onClose, onChanged }: {
  health: ApiHealth;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [keys, setKeys] = useState<StoredKey[]>([]);
  const [provider, setProvider] = useState<string>(
    health.providers.find((p) => p.id !== 'mock' && !p.ready)?.id
    ?? health.providers.find((p) => p.id !== 'mock')?.id
    ?? 'anthropic',
  );
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'providers' | 'sdk'>('providers');

  const refresh = useCallback(() => {
    if (health.key_storage) void listKeys().then(setKeys);
  }, [health.key_storage]);

  useEffect(refresh, [refresh]);

  // Escape closes, matching every other dialog people use.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const selected = health.providers.find((p) => p.id === provider);

  const submit = async () => {
    if (!value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await saveKey(provider, value.trim());
      setValue('');
      refresh();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/45 p-4 py-10"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Provider settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[560px] rounded-2xl border border-line bg-panel shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold">Keys</h2>
            <p className="mt-0.5 text-[12px] text-ink-3">
              Provider keys run the models; SDK keys let your code call this API.
            </p>
          </div>
          <button
            type="button" onClick={onClose} aria-label="Close settings"
            className="rounded p-1 text-[18px] leading-none text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            ×
          </button>
        </header>

        <div className="flex gap-1 border-b border-line px-5">
          {(['providers', 'sdk'] as const).map((t) => (
            <button
              key={t} type="button" role="tab" aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-2.5 py-2 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                tab === t ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'
              }`}
            >
              {t === 'providers' ? 'Provider keys' : 'SDK keys'}
            </button>
          ))}
        </div>

        <div className="px-5 py-4">
          {tab === 'sdk' ? (
            <SdkKeys signedIn={Boolean(health.user)} />
          ) : (
          <>
          <Eyebrow>Available providers</Eyebrow>
          <ul className="mb-5 mt-2 flex flex-col gap-1.5">
            {health.providers.map((p) => (
              <ProviderRow
                key={p.id} provider={p}
                storedKey={keys.find((k) => k.provider === p.id)}
                onRemove={async (id) => { await deleteKey(id); refresh(); onChanged(); }}
              />
            ))}
          </ul>

          {health.key_storage ? (
            <>
              <Eyebrow>Add a key</Eyebrow>
              <div className="mt-2 flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {health.providers.filter((p) => p.id !== 'mock').map((p) => (
                    <button
                      key={p.id} type="button" onClick={() => setProvider(p.id)}
                      aria-pressed={provider === p.id}
                      className={`rounded-full px-3 py-1.5 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                        provider === p.id
                          ? 'bg-accent font-medium text-accent-ink'
                          : 'border border-line text-ink-2 hover:border-accent'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    id="provider-key"
                    type="password"
                    value={value}
                    onChange={(e) => { setValue(e.target.value); setError(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
                    placeholder={selected?.keyPrefix ? `${selected.keyPrefix}…` : 'API key'}
                    autoComplete="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 rounded-lg border border-line bg-ground px-3 py-2 font-mono text-[12.5px] text-ink outline-none placeholder:text-ink-3 focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={busy || !value.trim()}
                    className="rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {busy ? 'Saving…' : 'Save'}
                  </button>
                </div>

                {error ? (
                  <p role="alert" className="rounded border border-danger/40 bg-danger-soft px-2.5 py-1.5 text-[12px] text-danger">
                    {error}
                  </p>
                ) : null}

                {selected?.keyUrl ? (
                  <p className="text-[11.5px] text-ink-3">
                    Get a {selected.label} key at{' '}
                    <a
                      href={selected.keyUrl} target="_blank" rel="noreferrer"
                      className="text-accent underline underline-offset-2"
                    >
                      {new URL(selected.keyUrl).host}
                    </a>
                    . It is encrypted with AES-256-GCM before it touches disk.
                  </p>
                ) : null}
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5 text-[12px] leading-relaxed text-warn">
              Key storage is off because the server has no <code className="font-mono">MASTER_KEY</code>.
              Generate one with <code className="font-mono">openssl rand -hex 32</code>, set it, and
              restart the API to store keys.
            </p>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
}

function ProviderRow({ provider, storedKey, onRemove }: {
  provider: ProviderInfo;
  storedKey: StoredKey | undefined;
  onRemove: (id: string) => Promise<void>;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-line px-3.5 py-2.5">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${provider.ready ? 'bg-ok' : 'bg-line'}`} aria-hidden />
      <span className="text-[13px] font-medium text-ink">{provider.label}</span>
      <span className="font-mono text-[11px] text-ink-3">
        {provider.models.length} {provider.models.length === 1 ? 'model' : 'models'}
      </span>

      {provider.ready ? (
        <span className={`rounded-full px-1.5 py-px text-[10.5px] font-medium ${
          provider.source === 'byok' ? 'bg-accent-soft text-accent' : 'bg-ok-soft text-ok'
        }`}>
          {provider.source === 'byok' ? 'your key' : 'server key'}
        </span>
      ) : (
        <span className="text-[11.5px] text-ink-3">no key</span>
      )}

      {storedKey ? (
        <div className="ml-auto flex items-center gap-2">
          <span className="font-mono text-[11px] text-ink-3">···{storedKey.hint}</span>
          <button
            type="button"
            onClick={() => void onRemove(storedKey.id)}
            className="rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-3 hover:border-danger hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            Remove
          </button>
        </div>
      ) : null}
    </li>
  );
}
