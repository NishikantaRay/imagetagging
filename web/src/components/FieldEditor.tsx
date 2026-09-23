'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eyebrow } from './primitives';
import {
  getSchema, resetSchema, saveSchema,
  type FieldDef, type UserSchema,
} from '@/lib/apiClient';
import { FIELD_TEMPLATES, templateToField } from '@/lib/fieldTemplates';
import { readLocalSchema, writeLocalSchema } from '@/lib/localSchema';
import { DEFAULT_FIELDS } from '@/lib/defaultFields';

const slug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Manage the field set the engine extracts, and the instructions it runs
 *  under. The JSON schema is always generated from these fields server-side,
 *  so no prompt edit can produce a value outside them. */
export function FieldEditor({ onClose, signedIn, onSaved }: {
  onClose: () => void;
  /** Signed-out edits live in the browser and sync on sign-in. */
  signedIn: boolean;
  onSaved?: (fields: FieldDef[], prompt: string | null) => void;
}) {
  const [schema, setSchema] = useState<UserSchema | null>(null);
  const [fields, setFields] = useState<FieldDef[]>([]);
  const [prompt, setPrompt] = useState('');
  const [tab, setTab] = useState<'fields' | 'add' | 'prompt'>('fields');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const hydrate = useCallback((s: UserSchema | null) => {
    if (!s) return;
    setSchema(s);
    setFields(s.fields);
    setPrompt(s.prompt ?? '');
  }, []);

  useEffect(() => {
    if (signedIn) {
      void getSchema().then((s) => {
        // Local edits made before signing in win, so nothing is lost.
        const local = readLocalSchema();
        hydrate(local && s ? { ...s, fields: local.fields, prompt: local.prompt } : s);
      });
      return;
    }
    const local = readLocalSchema();
    hydrate({
      fields: local?.fields ?? DEFAULT_FIELDS(),
      prompt: local?.prompt ?? null,
      default_prompt: '',
      categories: ['shirt', 'dress', 'trousers', 'skirt', 'jacket', 'shoes', 'bag'],
    });
  }, [hydrate, signedIn]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const addBlank = () => {
    let n = 1;
    while (fields.some((f) => f.id === `custom_field_${n}`)) n++;
    setFields((f) => [...f, {
      id: `custom_field_${n}`, label: `Custom field ${n}`, enabled: true,
      cardinality: 'single', values: [], categories: [], custom: true,
    }]);
    setTab('fields');
  };

  const addTemplate = (id: string) => {
    const t = FIELD_TEMPLATES.find((x) => x.id === id);
    if (!t || fields.some((f) => f.id === t.id)) return;
    setFields((f) => [...f, templateToField(t)]);
  };

  /** Renaming a custom field rewrites its id, so rows are keyed by position
   *  rather than id — otherwise React remounts the row on every keystroke and
   *  the input loses focus. */

  const save = async () => {
    setBusy(true);
    setError(null);
    const clean = prompt.trim() || null;

    // Always keep a local copy, so the browser engine and a future sign-in
    // both see the same field set.
    writeLocalSchema(fields, clean);

    if (signedIn) {
      const message = await saveSchema(fields, clean);
      setBusy(false);
      if (message) { setError(message); return; }
    } else {
      // Validate locally so signed-out users get the same guardrails.
      const bad = fields.find((f) => f.enabled && f.values.length < 2);
      setBusy(false);
      if (bad) {
        setError(`Field "${bad.label}" needs at least two allowed values.`);
        return;
      }
    }
    onSaved?.(fields, clean);
    setSaved(true);
    setTimeout(() => setSaved(false), 2200);
  };

  const enabled = fields.filter((f) => f.enabled).length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/45 p-4 py-8"
      onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Extraction fields"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[720px] rounded-2xl border border-line bg-panel shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold">Extraction fields</h2>
            <p className="mt-0.5 text-[12px] text-ink-3">
              {enabled} of {fields.length} fields run on every image.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="rounded p-1 text-[18px] leading-none text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            ×
          </button>
        </header>

        <div className="flex gap-1 border-b border-line px-5">
          {(['fields', 'add', 'prompt'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} aria-selected={tab === t}
              role="tab"
              className={`-mb-px border-b-2 px-2.5 py-2 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                tab === t ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink-2'
              }`}>
              {t === 'fields' ? 'Fields' : t === 'add' ? 'Add a field' : 'Instructions'}
            </button>
          ))}
        </div>

        <div className="max-h-[58vh] overflow-y-auto px-5 py-4">
          {tab === 'fields' ? (
            <>
              <ul className="flex flex-col gap-2">
                {fields.map((f, i) => (
                  <FieldRow key={i} field={f} categories={schema?.categories ?? []}
                    onChange={(patch) => setFields((all) =>
                      all.map((x, k) => (k === i ? { ...x, ...patch } : x)))}
                    onRemove={() => setFields((all) => all.filter((_, k) => k !== i))} />
                ))}
              </ul>
              <button type="button" onClick={() => setTab('add')}
                className="mt-3 w-full rounded-xl border border-dashed border-line px-4 py-2.5 text-[13px] text-ink-2 transition-colors hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                + Add a field
              </button>
            </>
          ) : tab === 'add' ? (
            <>
              <Eyebrow>Ready-made fields</Eyebrow>
              <p className="mb-3 mt-1.5 text-[12px] leading-relaxed text-ink-3">
                Common catalog fields, fully defined. Add one and edit it like any other.
              </p>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {FIELD_TEMPLATES.map((t) => {
                  const added = fields.some((f) => f.id === t.id);
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => addTemplate(t.id)}
                        disabled={added}
                        className={`flex w-full flex-col items-start gap-1 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                          added
                            ? 'cursor-default border-line bg-raised/60'
                            : 'border-line bg-panel hover:border-accent'
                        }`}
                      >
                        <span className="flex w-full items-center gap-2">
                          <span className={`text-[13px] font-medium ${added ? 'text-ink-3' : ''}`}>
                            {t.label}
                          </span>
                          <span className={`ml-auto text-[11px] ${added ? 'text-ok' : 'text-accent'}`}>
                            {added ? 'added' : '+ add'}
                          </span>
                        </span>
                        <span className="text-[11.5px] leading-snug text-ink-3">{t.hint}</span>
                        <span className="font-mono text-[10.5px] text-ink-3">
                          {t.values.slice(0, 3).join(' · ')}
                          {t.values.length > 3 ? ` +${t.values.length - 3}` : ''}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" onClick={addBlank}
                className="mt-3 w-full rounded-xl border border-dashed border-line px-4 py-2.5 text-[13px] text-ink-2 transition-colors hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                Create a blank field instead
              </button>
            </>
          ) : (
            <>
              <Eyebrow>System instructions</Eyebrow>
              <p className="mb-2 mt-1.5 text-[12px] leading-relaxed text-ink-3">
                Your field list and its allowed values are appended automatically, and the response
                schema is generated from them &mdash; so editing this text changes how the model
                reasons, never what it is allowed to return.
              </p>
              <textarea
                id="schema-prompt"
                value={prompt}
                onChange={(e) => { setPrompt(e.target.value); setError(null); }}
                rows={14}
                placeholder={schema?.default_prompt ?? ''}
                spellCheck={false}
                className="w-full rounded-xl border border-line bg-ground px-3.5 py-3 font-mono text-[12px] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-accent"
              />
              <p className="mt-1.5 text-[11.5px] text-ink-3">
                Leave empty to use the default instructions.
                {!signedIn ? ' Saved in this browser until you sign in.' : ''}
              </p>
            </>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
          <button type="button"
            onClick={async () => { hydrate(await resetSchema()); setError(null); }}
            className="rounded-lg border border-line px-3 py-1.5 text-[12px] text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Reset to defaults
          </button>
          {error ? (
            <p role="alert" className="flex-1 text-[12px] text-danger">{error}</p>
          ) : saved ? (
            <p role="status" className="flex-1 text-[12px] text-ok">Saved — used on your next run.</p>
          ) : <span className="flex-1" />}
          <button type="button" onClick={() => void save()} disabled={busy}
            className="rounded-lg bg-accent px-4 py-1.5 text-[13px] font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </div>
    </div>
  );
}

function FieldRow({ field, categories, onChange, onRemove }: {
  field: FieldDef;
  categories: string[];
  onChange: (patch: Partial<FieldDef>) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Raw text while editing; committed as ids on blur.
  const [draft, setDraft] = useState(field.values.join(', '));
  useEffect(() => { setDraft(field.values.join(', ')); }, [field.values]);
  return (
    <li className={`rounded-xl border px-3.5 py-2.5 transition-colors ${
      field.enabled ? 'border-line bg-panel' : 'border-line bg-raised/60'
    }`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input
          type="checkbox" checked={field.enabled} id={`f-${field.id}`}
          onChange={(e) => onChange({ enabled: e.target.checked })}
          className="h-3.5 w-3.5 accent-[var(--color-accent)]"
        />
        <label htmlFor={`f-${field.id}`} className={`text-[13px] font-medium ${field.enabled ? '' : 'text-ink-3'}`}>
          {field.label}
        </label>
        {field.custom ? (
          <span className="rounded-full bg-h3-soft px-1.5 py-px text-[10px] font-medium text-h3">custom</span>
        ) : null}
        <span className="font-mono text-[11px] text-ink-3">
          {field.values.length} value{field.values.length === 1 ? '' : 's'} · {field.cardinality}
        </span>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="ml-auto rounded px-1.5 py-0.5 text-[11.5px] text-ink-3 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
          {open ? 'Done' : 'Edit'}
        </button>
      </div>

      {open ? (
        <div className="mt-3 flex flex-col gap-2.5 border-t border-line-2 pt-3">
          <div className="flex flex-wrap gap-2">
            <Labelled label="Name">
              <input value={field.label}
                onChange={(e) => onChange({ label: e.target.value })}
                onBlur={(e) => {
                  if (field.custom) onChange({ id: slug(e.target.value) || field.id });
                }}
                className="w-[180px] rounded-lg border border-line bg-ground px-2.5 py-1.5 text-[12.5px] outline-none focus:border-accent" />
            </Labelled>
            <Labelled label="Values">
              <select value={field.cardinality}
                onChange={(e) => onChange({ cardinality: e.target.value as 'single' | 'multi' })}
                className="rounded-lg border border-line bg-ground px-2.5 py-1.5 text-[12.5px] outline-none focus:border-accent">
                <option value="single">One value</option>
                <option value="multi">Several</option>
              </select>
            </Labelled>
          </div>

          <Labelled label="Allowed values — comma separated">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => onChange({
                values: draft.split(',').map((v) => slug(v)).filter(Boolean),
              })}
              placeholder="light, mid weight, heavy"
              className="w-full rounded-lg border border-line bg-ground px-2.5 py-1.5 font-mono text-[12px] outline-none placeholder:text-ink-3 focus:border-accent" />
          </Labelled>

          <Labelled label="Applies to — none selected means every category">
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => {
                const on = field.categories.includes(c);
                return (
                  <button key={c} type="button" aria-pressed={on}
                    onClick={() => onChange({
                      categories: on
                        ? field.categories.filter((x) => x !== c)
                        : [...field.categories, c],
                    })}
                    className={`rounded-full px-2.5 py-1 text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                      on ? 'bg-accent font-medium text-accent-ink' : 'border border-line text-ink-3 hover:text-ink'
                    }`}>
                    {c}
                  </button>
                );
              })}
            </div>
          </Labelled>

          {field.custom ? (
            <button type="button" onClick={onRemove}
              className="self-start rounded-lg border border-line px-2.5 py-1 text-[11.5px] text-danger transition-colors hover:border-danger focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
              Delete field
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11.5px] text-ink-3">{label}</span>
      {children}
    </label>
  );
}
