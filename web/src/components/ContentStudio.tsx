'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { useMemo, useState } from 'react';
import { Eyebrow } from './primitives';
import { ImageEditor } from './ImageEditor';
import { ContentSettingsPanel } from './ContentSettingsPanel';
import { sectionFields } from '@/lib/readiness';
import {
  LANG_LABEL, generateContent,
  type Faq, type GenerationSettings, type Lang, type ProductContent, type ShotDetails,
} from '@/lib/enrich';
import type { CorrectionMap } from '@/lib/exportResults';
import type { Detection, Product, UploadItem } from '@/lib/types';

export type Pane = 'tags' | 'copy' | 'seo' | 'images' | 'languages' | 'channels' | 'pim';

export const PANES: ReadonlyArray<{ id: Pane; label: string }> = [
  { id: 'tags', label: 'Tags' },
  { id: 'copy', label: 'Copy' },
  { id: 'seo', label: 'SEO & search' },
  { id: 'images', label: 'Images' },
  { id: 'languages', label: 'Languages' },
  { id: 'channels', label: 'Channels' },
  { id: 'pim', label: 'PIM & fields' },
];

/** Reviewer edits and approvals, keyed `${productId}:${field}`. List and
 *  structured fields (keywords, FAQs, shot details) are stored as JSON. */
export interface ContentState {
  edits: Record<string, string>;
  approved: Record<string, boolean>;
}

export type ContentSettings = GenerationSettings;

function parse<T>(raw: string | undefined, fallback: T): T {
  if (raw === undefined) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

/** Generated content with every reviewer edit applied, for one product. */
export function contentWithEdits(
  product: Product, items: readonly UploadItem[], corrections: CorrectionMap,
  state: ContentState, settings: ContentSettings,
): ProductContent & { approved: string[] } {
  const c = generateContent(product, items, corrections, settings);
  const raw = (field: string) => state.edits[`${product.id}:${field}`];
  const text = (field: string, fallback: string) => raw(field) ?? fallback;
  const list = (field: string, fallback: string[]) => parse(raw(field), fallback);

  const faqs = parse<Faq[]>(raw('faqs'), c.faqs);
  const translations: ProductContent['translations'] = {};
  for (const [lang, t] of Object.entries(c.translations) as Array<[Lang, { title: string; tags: string[] }]>) {
    translations[lang] = { title: text(`lang:${lang}:title`, t.title), tags: list(`lang:${lang}:tags`, t.tags) };
  }

  return {
    ...c,
    title: text('title', c.title),
    description: text('description', c.description),
    bullets: list('bullets', c.bullets),
    seo: {
      metaTitle: text('meta_title', c.seo.metaTitle),
      metaDescription: text('meta_description', c.seo.metaDescription),
      slug: text('slug', c.seo.slug),
      keywords: list('keywords', c.seo.keywords),
    },
    searchTags: list('search_tags', c.searchTags),
    faqs,
    faqJsonLd: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    }, null, 2),
    altText: Object.fromEntries(Object.entries(c.altText).map(([id, t]) => [id, text(`alt:${id}`, t)])),
    shots: c.shots.map((s) => ({ ...s, ...parse<Partial<ShotDetails>>(raw(`shot:${s.imageId}`), {}) })),
    translations,
    channels: c.channels.map((ch) => ({
      ...ch,
      title: text(`channel:${ch.channel}`, ch.title),
      description: text(`channel:${ch.channel}:description`, ch.description),
    })),
    pim: c.pim.map((row) => ({ ...row, targetValue: text(`pim:${row.target}`, row.targetValue) })),
    smartFields: c.smartFields.map((f) => ({ ...f, value: text(`smart:${f.id}`, f.value) })),
    approved: Object.entries(state.approved)
      .filter(([k, v]) => v && k.startsWith(`${product.id}:`))
      .map(([k]) => k.slice(product.id.length + 1)),
  };
}

const SHOT_OPTIONS = {
  shot: ['front', 'back', 'side', 'detail', 'full_look', 'flat_lay'],
  presentation: ['on_model', 'ghost_mannequin', 'flat_lay', 'hanger'],
  background: ['studio_white', 'studio_colour', 'lifestyle'],
  crop: ['full', 'three_quarter', 'close_up'],
} as const;

export function ContentStudio({
  pane, product, items, detections, corrections, state, settings, onSettings, onEdit, onApprove,
}: {
  pane: Exclude<Pane, 'tags'>;
  product: Product;
  items: readonly UploadItem[];
  detections: readonly Detection[];
  corrections: CorrectionMap;
  state: ContentState;
  settings: ContentSettings;
  onSettings: (s: ContentSettings) => void;
  onEdit: (field: string, value: string | null) => void;
  onApprove: (field: string, approved: boolean) => void;
}) {
  const [configOpen, setConfigOpen] = useState(false);
  const paneFields = sectionFields(product, pane, settings);
  const c = useMemo(
    () => contentWithEdits(product, items, corrections, state, settings),
    [product, items, corrections, state, settings]);
  const k = (field: string) => `${product.id}:${field}`;
  const approved = (field: string) => Boolean(state.approved[k(field)]);
  const edited = (...fields: string[]) => fields.some((f) => k(f) in state.edits);
  const reset = (...fields: string[]) => fields.forEach((f) => onEdit(f, null));

  const field = (id: string, label: string, value: string, limit?: number, rows = 2, approveId: string | null = id) => (
    <Field key={id} label={label} value={value} limit={limit} rows={rows}
      approved={approveId ? approved(approveId) : null} edited={edited(id)}
      onChange={(v) => onEdit(id, v)} onReset={() => reset(id)}
      onApprove={approveId ? (v) => onApprove(approveId, v) : undefined} />
  );
  const listField = (id: string, label: string, values: string[], hint?: string, approveId: string | null = id) => (
    <ListField key={id} label={label} hint={hint} values={values}
      approved={approveId ? approved(approveId) : null} edited={edited(id)}
      onChange={(v) => onEdit(id, JSON.stringify(v))} onReset={() => reset(id)}
      onApprove={approveId ? (v) => onApprove(approveId, v) : undefined} />
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="rounded bg-raised px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-3">Sample</span>
        <p className="min-w-0 flex-1 text-[11.5px] text-ink-3">
          Written from this product&rsquo;s tags. Every value is editable; the rules are under Configure.
        </p>
        <button type="button" onClick={() => setConfigOpen(true)}
          className="rounded-full border border-line px-3 py-1 text-[11.5px] text-ink-2 transition-colors hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          Configure
        </button>
        {paneFields.length > 0 && paneFields.every((f) => approved(f)) ? (
          <button type="button" onClick={() => paneFields.forEach((f) => onApprove(f, false))}
            className="text-[11.5px] text-ink-3 underline-offset-2 hover:text-ink hover:underline">
            Undo approvals
          </button>
        ) : paneFields.length > 0 ? (
          <button type="button" onClick={() => paneFields.forEach((f) => onApprove(f, true))}
            className="rounded-full border border-ok/40 bg-ok-soft px-3 py-1 text-[11.5px] font-medium text-ok transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Approve all ({paneFields.filter((f) => !approved(f)).length})
          </button>
        ) : null}
      </div>

      {configOpen ? (
        <ContentSettingsPanel settings={settings} onChange={onSettings} onClose={() => setConfigOpen(false)} />
      ) : null}

      {pane === 'copy' ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="copy-brand" className="flex items-center gap-2 text-[12px] text-ink-2">
              Brand
              <input id="copy-brand" value={settings.brand} maxLength={40}
                onChange={(e) => onSettings({ ...settings, brand: e.target.value })}
                className="w-[150px] rounded-lg border border-line bg-panel px-2 py-1 text-[12.5px] text-ink focus-visible:outline-2 focus-visible:outline-accent" />
            </label>
            <div className="flex items-center gap-2 text-[12px] text-ink-2">
              Tone
              <div className="flex rounded-full border border-line p-0.5">
                {(['neutral', 'premium', 'playful'] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={settings.tone === t}
                    onClick={() => onSettings({ ...settings, tone: t })}
                    className={`rounded-full px-2.5 py-0.5 text-[11.5px] capitalize ${settings.tone === t ? 'bg-accent text-accent-ink' : 'text-ink-3 hover:text-ink'}`}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {field('title', 'Product title', c.title, 90, 1)}
          {field('description', 'Description', c.description, 600, 4)}
          {listField('bullets', 'Key features', c.bullets)}
        </>
      ) : null}

      {pane === 'seo' ? (
        <>
          {field('meta_title', 'Meta title', c.seo.metaTitle, 60, 1)}
          {field('meta_description', 'Meta description', c.seo.metaDescription, 155, 3)}
          {field('slug', 'URL slug', c.seo.slug, 80, 1)}
          {listField('keywords', 'Keywords', c.seo.keywords)}
          {listField('search_tags', 'Site search tags', c.searchTags, 'Words shoppers type, mapped to this product')}
          <FaqEditor faqs={c.faqs} jsonLd={c.faqJsonLd}
            approved={approved('faqs')} edited={edited('faqs')}
            onChange={(v) => onEdit('faqs', JSON.stringify(v))} onReset={() => reset('faqs')}
            onApprove={(v) => onApprove('faqs', v)} />
        </>
      ) : null}

      {pane === 'images' ? (
        <div className="flex flex-col gap-5">
          {c.shots.map((s) => {
            const item = items.find((i) => i.id === s.imageId);
            if (!item) return null;
            const box = detections.find((d) => d.imageId === s.imageId)?.box ?? null;
            const setShot = (patch: Partial<ShotDetails>) => {
              const current = parse<Partial<ShotDetails>>(state.edits[k(`shot:${s.imageId}`)], {});
              onEdit(`shot:${s.imageId}`, JSON.stringify({ ...current, ...patch }));
            };
            return (
              <div key={s.imageId} className="grid grid-cols-[88px_minmax(0,1fr)] gap-4 rounded-xl border border-line p-3">
                <img src={item.url} alt={c.altText[s.imageId]} className="aspect-[3/4] w-full rounded-lg object-cover" />
                <div className="flex min-w-0 flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(Object.keys(SHOT_OPTIONS) as Array<keyof typeof SHOT_OPTIONS>).map((key) => (
                      <label key={key}>
                        <span className="sr-only">{key}</span>
                        <select
                          id={`shot-${s.imageId}-${key}`}
                          value={s[key]}
                          onChange={(e) => setShot({ [key]: e.target.value } as Partial<ShotDetails>)}
                          className="rounded-full border-0 bg-accent-soft px-2 py-0.5 text-[11px] text-accent focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          {SHOT_OPTIONS[key].map((o) => <option key={o} value={o}>{o.replaceAll('_', ' ')}</option>)}
                        </select>
                      </label>
                    ))}
                    <span className="tnum font-mono text-[11px] text-ink-3" title="Shot detection confidence">{s.confidence.toFixed(2)}</span>
                    {edited(`shot:${s.imageId}`) ? (
                      <button type="button" onClick={() => reset(`shot:${s.imageId}`)} className="text-[11px] text-ink-3 hover:text-ink">Reset</button>
                    ) : null}
                  </div>
                  {field(`alt:${s.imageId}`, 'Alt text', c.altText[s.imageId] ?? '', 125, 2)}
                  <ImageEditor item={item} box={box} baseName={`${product.name}-${s.shot}`} />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {pane === 'languages' ? (
        Object.keys(c.translations).length === 0 ? (
          <Empty>No languages are switched on. Turn some on under Configure.</Empty>
        ) : (
          <div className="flex flex-col gap-5">
            {(Object.entries(c.translations) as Array<[Lang, { title: string; tags: string[] }]>).map(([lang, t]) => (
              <div key={lang} className="flex flex-col gap-3 rounded-xl border border-line p-3">
                <div className="flex items-center gap-2">
                  <span className="font-serif text-[16px]">{LANG_LABEL[lang]}</span>
                  <span className="font-mono text-[11px] uppercase text-ink-3">{lang}</span>
                  <span className="ml-auto"><ApproveButton on={approved(`lang:${lang}`)} onChange={(v) => onApprove(`lang:${lang}`, v)} /></span>
                </div>
                {field(`lang:${lang}:title`, 'Title', t.title, 90, 1, null)}
                {listField(`lang:${lang}:tags`, 'Tags', t.tags, undefined, null)}
              </div>
            ))}
          </div>
        )
      ) : null}

      {pane === 'channels' ? (
        c.channels.length === 0 ? (
          <Empty>No channels are switched on. Turn some on under Configure.</Empty>
        ) : (
          <div className="flex flex-col gap-4">
            {c.channels.map((ch) => (
              <div key={ch.channel} className="flex flex-col gap-3 rounded-xl border border-line p-3">
                <div className="flex items-center gap-2">
                  <span className="font-serif text-[16px]">{ch.label}</span>
                  {ch.missing.length ? (
                    <span className="rounded-full bg-warn-soft px-2 py-px text-[11px] text-warn">missing: {ch.missing.join(', ')}</span>
                  ) : (
                    <span className="rounded-full bg-ok-soft px-2 py-px text-[11px] text-ok">ready</span>
                  )}
                </div>
                {field(`channel:${ch.channel}`, 'Title', ch.title, ch.titleLimit, 2)}
                {field(`channel:${ch.channel}:description`, 'Description', ch.description, undefined, 4, null)}
              </div>
            ))}
          </div>
        )
      ) : null}

      {pane === 'pim' ? (
        <>
          <Section title="Mapped to your PIM" hint="Field names come from Configure; values are editable here"
            action={<ApproveButton on={approved('pim')} onChange={(v) => onApprove('pim', v)} />}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="text-ink-3">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Tag</th>
                    <th className="py-1.5 pr-3 font-medium">Value</th>
                    <th className="py-1.5 pr-3 font-medium">PIM field</th>
                    <th className="py-1.5 font-medium">PIM value</th>
                  </tr>
                </thead>
                <tbody className="text-ink-2">
                  {c.pim.map((row) => (
                    <tr key={row.target} className="border-t border-line-2">
                      <td className="py-1 pr-3">{row.attribute}</td>
                      <td className="py-1 pr-3">{row.value}</td>
                      <td className="py-1 pr-3 font-mono">{row.target}</td>
                      <td className="py-1">
                        <InlineInput id={`pim-${row.target}`} value={row.targetValue} edited={edited(`pim:${row.target}`)}
                          onChange={(v) => onEdit(`pim:${row.target}`, v)} onReset={() => reset(`pim:${row.target}`)} mono />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          <Section title="Smart fields" hint="Calculated by a rule; override any value"
            action={<ApproveButton on={approved('smart')} onChange={(v) => onApprove('smart', v)} />}>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {c.smartFields.map((f) => (
                <div key={f.id} className="rounded-lg border border-line-2 px-3 py-2">
                  <dt className="text-[11px] text-ink-3">{f.label} <span className="font-mono">· {f.rule}</span></dt>
                  <dd className="mt-1">
                    <InlineInput id={`smart-${f.id}`} value={f.value} edited={edited(`smart:${f.id}`)}
                      onChange={(v) => onEdit(`smart:${f.id}`, v)} onReset={() => reset(`smart:${f.id}`)} />
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        </>
      ) : null}
    </div>
  );
}

/* ---------- building blocks ---------- */

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[13px] text-ink-3">{children}</p>;
}

function Section({ title, hint, action, children }: {
  title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Eyebrow>{title}</Eyebrow>
        {hint ? <span className="text-[11px] text-ink-3">{hint}</span> : null}
        <span className="ml-auto">{action}</span>
      </div>
      {children}
    </section>
  );
}

function ApproveButton({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)}
      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        on ? 'bg-ok-soft text-ok' : 'border border-line text-ink-3 hover:text-ink'}`}>
      {on ? '✓ Approved' : 'Approve'}
    </button>
  );
}

const stripeOf = (approved: boolean | null, edited: boolean) =>
  approved ? 'border-l-ok' : edited ? 'border-l-accent' : 'border-l-line';

/** Header shared by every editable block: label, state, and its actions. */
function FieldHead({ label, hint, edited, approved, extra, onReset, onApprove }: {
  label: string; hint?: string; edited: boolean; approved: boolean | null;
  extra?: React.ReactNode; onReset: () => void; onApprove?: (v: boolean) => void;
}) {
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-2">
      <Eyebrow>{label}</Eyebrow>
      {hint ? <span className="text-[11px] text-ink-3">{hint}</span> : null}
      {edited ? <span className="text-[10.5px] text-accent">edited</span> : null}
      <span className="ml-auto flex items-center gap-2.5">
        {extra}
        {edited ? (
          <button type="button" onClick={onReset}
            className="text-[11px] text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            Reset
          </button>
        ) : null}
        {approved !== null && onApprove ? <ApproveButton on={approved} onChange={onApprove} /> : null}
      </span>
    </div>
  );
}

function Field({ label, value, limit, rows, approved, edited, onChange, onReset, onApprove }: {
  label: string; value: string; limit?: number; rows: number;
  approved: boolean | null; edited: boolean;
  onChange: (v: string) => void; onReset: () => void; onApprove?: (v: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const shown = draft ?? value;
  const over = limit !== undefined && shown.length > limit;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch { /* clipboard refused; the text is still selectable */ }
  };

  return (
    <div className={`border-l-2 pl-3 ${stripeOf(approved, edited)}`}>
      <FieldHead label={label} edited={edited} approved={approved} onReset={onReset} onApprove={onApprove}
        extra={<>
          {limit !== undefined ? (
            <span className={`tnum font-mono text-[11px] ${over ? 'text-danger' : 'text-ink-3'}`}
              title={over ? `Over the ${limit}-character limit` : undefined}>
              {shown.length}/{limit}
            </span>
          ) : null}
          <button type="button" onClick={() => void copy()}
            className="text-[11px] text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            {copied ? 'Copied' : 'Copy'}
          </button>
        </>} />
      <textarea
        value={shown} rows={rows} aria-label={label}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null && draft !== value) onChange(draft); setDraft(null); }}
        className="w-full resize-y rounded-lg border border-line bg-panel px-3 py-2 text-[13.5px] leading-relaxed text-ink transition-colors hover:border-ink-3/40 focus-visible:border-accent focus-visible:outline-none"
      />
    </div>
  );
}

/** Chips you can remove, plus an input to add more (Enter or comma). */
function ListField({ label, hint, values, approved, edited, onChange, onReset, onApprove }: {
  label: string; hint?: string; values: string[];
  approved: boolean | null; edited: boolean;
  onChange: (v: string[]) => void; onReset: () => void; onApprove?: (v: boolean) => void;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const next = draft.split(',').map((t) => t.trim()).filter(Boolean).filter((t) => !values.includes(t));
    if (next.length) onChange([...values, ...next]);
    setDraft('');
  };
  return (
    <div className={`border-l-2 pl-3 ${stripeOf(approved, edited)}`}>
      <FieldHead label={label} hint={hint} edited={edited} approved={approved} onReset={onReset} onApprove={onApprove}
        extra={<span className="tnum font-mono text-[11px] text-ink-3">{values.length}</span>} />
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 focus-within:border-accent">
        {values.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full border border-line bg-raised/60 py-0.5 pl-2.5 pr-1 text-[12px] text-ink-2">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(values.filter((x) => x !== t))}
              className="flex h-4 w-4 items-center justify-center rounded-full text-[12px] leading-none text-ink-3 hover:bg-line hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
              ×
            </button>
          </span>
        ))}
        <input
          value={draft} aria-label={`Add to ${label}`} placeholder="Add…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
            if (e.key === 'Backspace' && !draft && values.length) onChange(values.slice(0, -1));
          }}
          onBlur={add}
          className="min-w-[90px] flex-1 bg-transparent px-1 py-0.5 text-[12.5px] text-ink placeholder:text-ink-3 focus:outline-none"
        />
      </div>
    </div>
  );
}

function FaqEditor({ faqs, jsonLd, approved, edited, onChange, onReset, onApprove }: {
  faqs: Faq[]; jsonLd: string; approved: boolean; edited: boolean;
  onChange: (v: Faq[]) => void; onReset: () => void; onApprove: (v: boolean) => void;
}) {
  const update = (i: number, patch: Partial<Faq>) => onChange(faqs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className={`border-l-2 pl-3 ${stripeOf(approved, edited)}`}>
      <FieldHead label="Product FAQs" edited={edited} approved={approved} onReset={onReset} onApprove={onApprove}
        extra={<span className="tnum font-mono text-[11px] text-ink-3">{faqs.length}</span>} />
      <ol className="flex flex-col gap-2.5">
        {faqs.map((f, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 rounded-lg border border-line bg-panel p-2.5">
            <input value={f.q} aria-label={`Question ${i + 1}`} onChange={(e) => update(i, { q: e.target.value })}
              className="bg-transparent text-[13px] font-medium text-ink focus:outline-none" />
            <button type="button" aria-label={`Remove question ${i + 1}`} onClick={() => onChange(faqs.filter((_, j) => j !== i))}
              className="row-span-2 self-start rounded px-1.5 text-[13px] text-ink-3 hover:bg-raised hover:text-danger focus-visible:outline-2 focus-visible:outline-accent">
              ×
            </button>
            <textarea value={f.a} rows={2} aria-label={`Answer ${i + 1}`} onChange={(e) => update(i, { a: e.target.value })}
              className="resize-y bg-transparent text-[12.5px] leading-relaxed text-ink-2 focus:outline-none" />
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => onChange([...faqs, { q: 'New question?', a: 'Answer.' }])}
          className="rounded-full border border-line px-3 py-1 text-[11.5px] text-ink-2 hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
          + Add question
        </button>
        <details>
          <summary className="cursor-pointer text-[11.5px] text-ink-3 hover:text-ink">FAQPage structured data (JSON-LD)</summary>
          <pre className="mt-2 max-h-[240px] overflow-auto rounded-lg bg-raised p-3 font-mono text-[11px] text-ink-2">{jsonLd}</pre>
        </details>
      </div>
    </div>
  );
}

function InlineInput({ id, value, edited, onChange, onReset, mono }: {
  id: string; value: string; edited: boolean;
  onChange: (v: string) => void; onReset: () => void; mono?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-1.5">
      <input id={id} value={draft ?? value} aria-label="Value"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null && draft !== value) onChange(draft); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className={`w-full min-w-[80px] rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[12.5px] text-ink hover:border-line focus:border-accent focus:outline-none ${
          mono ? 'font-mono' : 'font-medium'} ${edited ? 'text-accent' : ''}`} />
      {edited ? (
        <button type="button" onClick={onReset} aria-label="Reset value" className="text-[11px] text-ink-3 hover:text-ink">↺</button>
      ) : null}
    </span>
  );
}
