'use client';

import { useEffect, useState } from 'react';
import { Logo } from './Logo';
import { saveKey, type ApiHealth, type ProviderInfo } from '@/lib/apiClient';

/** Guided BYOK setup: pick a provider, paste a key, verify it works. The key is
 *  checked against the real API before we let the user into the console, so a
 *  bad key fails here rather than halfway through a batch. */
export function SetupFlow({ health, onDone, onCancel, onVerify }: {
  health: ApiHealth;
  onDone: (providerId: string) => void;
  onCancel: () => void;
  /** Runs a one-image probe to confirm the key is accepted. */
  onVerify: (providerId: string) => Promise<string | null>;
}) {
  const real = health.providers.filter((p) => p.id !== 'mock');
  const [provider, setProvider] = useState<string>(
    real.find((p) => p.ready)?.id ?? real[0]?.id ?? 'anthropic',
  );
  const [value, setValue] = useState('');
  const [phase, setPhase] = useState<'idle' | 'saving' | 'verifying' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  const selected = real.find((p) => p.id === provider);
  const alreadyReady = selected?.ready === true;

  useEffect(() => { setError(null); }, [provider]);

  const go = async () => {
    setError(null);
    try {
      if (!alreadyReady || value.trim()) {
        if (!value.trim()) {
          setError('Paste a key, or pick a provider that already has one.');
          return;
        }
        setPhase('saving');
        await saveKey(provider, value.trim());
      }
      setPhase('verifying');
      const failure = await onVerify(provider);
      if (failure) {
        setError(failure);
        setPhase('idle');
        return;
      }
      setPhase('done');
      onDone(provider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that key.');
      setPhase('idle');
    }
  };

  const busy = phase === 'saving' || phase === 'verifying';

  return (
    <div className="mx-auto max-w-[560px] py-10">
      <button
        type="button"
        onClick={onCancel}
        className="mb-6 text-[13px] text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        ← Back
      </button>

      <Logo size={30} />
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Connect your AI</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
        Pick a provider and paste an API key. It is encrypted before it touches disk and never
        shown again. You are billed by the provider for what you run.
      </p>

      {!health.key_storage ? (
        <p className="mt-5 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-[12.5px] leading-relaxed text-warn">
          The server has no <code className="font-mono">MASTER_KEY</code>, so keys cannot be stored.
          Set one (<code className="font-mono">openssl rand -hex 32</code>) and restart the API.
        </p>
      ) : null}

      <ol className="mt-7 flex flex-col gap-5">
        <li>
          <Step n={1} title="Choose a provider" />
          <div className="mt-2.5 flex flex-wrap gap-2">
            {real.map((p) => (
              <ProviderCard
                key={p.id} provider={p}
                selected={p.id === provider}
                onSelect={() => setProvider(p.id)}
              />
            ))}
          </div>
        </li>

        <li>
          <Step n={2} title={alreadyReady ? 'Key already stored' : 'Paste your API key'} />
          <div className="mt-2.5 flex flex-col gap-2">
            <input
              id="setup-key"
              type="password"
              value={value}
              onChange={(e) => { setValue(e.target.value); setError(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void go(); }}
              placeholder={
                alreadyReady
                  ? 'Leave blank to keep the stored key'
                  : selected?.keyPrefix ? `${selected.keyPrefix}…` : 'API key'
              }
              autoComplete="off"
              spellCheck={false}
              disabled={!health.key_storage}
              className="w-full rounded-xl border border-line bg-panel px-4 py-3 font-mono text-[13px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent disabled:opacity-50"
            />
            {selected?.keyUrl ? (
              <p className="text-[12px] text-ink-3">
                Get one at{' '}
                <a href={selected.keyUrl} target="_blank" rel="noreferrer"
                  className="text-accent underline underline-offset-2">
                  {new URL(selected.keyUrl).host}
                </a>
              </p>
            ) : null}
          </div>
        </li>
      </ol>

      {error ? (
        <p role="alert" className="mt-5 rounded-xl border border-danger/40 bg-danger-soft px-4 py-3 text-[12.5px] leading-relaxed text-danger">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => void go()}
        disabled={busy || !health.key_storage}
        className="mt-6 w-full rounded-xl bg-accent px-5 py-3.5 text-[14px] font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {phase === 'saving' ? 'Saving…'
          : phase === 'verifying' ? 'Checking the key…'
          : 'Connect and continue'}
      </button>
      <p className="mt-2.5 text-center text-[11.5px] text-ink-3">
        We send one small test image to confirm the key works.
      </p>
    </div>
  );
}

function Step({ n, title }: { n: number; title: string }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <span className="tnum font-mono text-[11px] text-accent">0{n}</span>
      <h2 className="text-[14px] font-medium">{title}</h2>
    </div>
  );
}

function ProviderCard({ provider, selected, onSelect }: {
  provider: ProviderInfo; selected: boolean; onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`flex min-w-[152px] flex-1 flex-col gap-1 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        selected ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:border-accent'
      }`}
    >
      <span className="flex items-center gap-1.5 text-[13px] font-medium">
        {provider.label}
        {provider.ready ? (
          <span className="h-1.5 w-1.5 rounded-full bg-ok" title="Key already stored" />
        ) : null}
      </span>
      <span className="font-mono text-[11px] text-ink-3">
        {provider.models[0]?.label ?? `${provider.models.length} models`}
      </span>
    </button>
  );
}
