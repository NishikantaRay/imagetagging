'use client';

import { useState } from 'react';
import { Logo } from './Logo';
import { signIn, signUp, type AuthUser } from '@/lib/apiClient';

/** Sign-in / sign-up. One form, two modes — a separate page for each would be
 *  more clicks for the same three fields. */
export function AuthPanel({ onDone, onCancel, keyStorage }: {
  onDone: (user: AuthUser) => void;
  onCancel?: () => void;
  keyStorage: boolean;
}) {
  const [mode, setMode] = useState<'in' | 'up'>('up');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = mode === 'up'
      ? await signUp(email, password, name)
      : await signIn(email, password);
    setBusy(false);
    if ('error' in result) setError(result.error);
    else onDone(result.user);
  };

  return (
    <div className="mx-auto max-w-[420px] py-12">
      {onCancel ? (
        <button
          type="button" onClick={onCancel}
          className="mb-6 text-[13px] text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          ← Back
        </button>
      ) : null}

      <Logo size={30} />
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">
        {mode === 'up' ? 'Create an account' : 'Welcome back'}
      </h1>
      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">
        {mode === 'up'
          ? 'Your keys, your field set, and your corrections stay private to your account.'
          : 'Sign in to reach your saved keys.'}
      </p>

      {!keyStorage ? (
        <p className="mt-5 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-[12.5px] leading-relaxed text-warn">
          The server has no <code className="font-mono">MASTER_KEY</code>, so accounts are
          unavailable. Set one and restart the API.
        </p>
      ) : null}

      <form onSubmit={submit} className="mt-7 flex flex-col gap-3">
        {mode === 'up' ? (
          <Field id="auth-name" label="Name" value={name} onChange={setName}
            type="text" autoComplete="name" placeholder="Optional" disabled={!keyStorage} />
        ) : null}
        <Field id="auth-email" label="Email" value={email} onChange={setEmail}
          type="email" autoComplete="email" required disabled={!keyStorage} />
        <Field id="auth-password" label="Password" value={password} onChange={setPassword}
          type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
          required disabled={!keyStorage}
          hint={mode === 'up' ? 'At least 8 characters' : undefined} />

        {error ? (
          <p role="alert" className="rounded-xl border border-danger/40 bg-danger-soft px-4 py-2.5 text-[12.5px] text-danger">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy || !keyStorage}
          className="mt-1 rounded-xl bg-accent px-5 py-3 text-[14px] font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {busy ? 'One moment…' : mode === 'up' ? 'Create account' : 'Sign in'}
        </button>
      </form>

      <p className="mt-5 text-center text-[12.5px] text-ink-3">
        {mode === 'up' ? 'Already have an account?' : 'New here?'}{' '}
        <button
          type="button"
          onClick={() => { setMode(mode === 'up' ? 'in' : 'up'); setError(null); }}
          className="text-accent underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {mode === 'up' ? 'Sign in' : 'Create one'}
        </button>
      </p>
    </div>
  );
}

function Field({ id, label, value, onChange, type, autoComplete, required, disabled, placeholder, hint }: {
  id: string; label: string; value: string; onChange: (v: string) => void;
  type: string; autoComplete: string; required?: boolean; disabled?: boolean;
  placeholder?: string; hint?: string;
}) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-ink-2">{label}</span>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        className="rounded-xl border border-line bg-panel px-4 py-2.5 text-[13.5px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent disabled:opacity-50"
      />
      {hint ? <span className="text-[11.5px] text-ink-3">{hint}</span> : null}
    </label>
  );
}
