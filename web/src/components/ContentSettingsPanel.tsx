'use client';

import { useEffect } from 'react';
import { Eyebrow } from './primitives';
import {
  ALL_TITLE_TOKENS, CHANNEL_DEFS, LANG_LABEL, PIM_DEFAULTS, TITLE_TOKEN_LABEL, defaultSettings,
  type GenerationSettings, type Lang, type TitleToken,
} from '@/lib/enrich';

/** The rules every product's content is generated from. Changes apply to all
 *  products at once; per-product edits made in the tabs still win. */
export function ContentSettingsPanel({ settings, onChange, onClose }: {
  settings: GenerationSettings;
  onChange: (s: GenerationSettings) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (patch: Partial<GenerationSettings>) => onChange({ ...settings, ...patch });
  const order = settings.titleOrder;
  const unused = ALL_TITLE_TOKENS.filter((t) => !order.includes(t));
  const move = (i: number, by: number) => {
    const next = [...order];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    set({ titleOrder: next });
  };

  const input = 'rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[12.5px] text-ink focus-visible:border-accent focus-visible:outline-none';

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/25" role="presentation" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-labelledby="cfg-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[460px] flex-col overflow-y-auto border-l border-line bg-ground shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-ground px-5 py-4">
          <div>
            <h2 id="cfg-title" className="font-serif text-[22px] leading-tight">Content rules</h2>
            <p className="text-[11.5px] text-ink-3">Applies to every product. Edits made on a product still win.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="ml-auto rounded-lg px-2 py-1 text-[16px] text-ink-3 hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            ×
          </button>
        </div>

        <div className="flex flex-col gap-7 px-5 py-5">
          <Block title="Voice">
            <label htmlFor="cfg-brand" className="flex flex-col gap-1 text-[12px] text-ink-2">
              Brand name
              <input id="cfg-brand" value={settings.brand} maxLength={40} onChange={(e) => set({ brand: e.target.value })} className={input} />
            </label>
            <div className="flex items-center gap-2 text-[12px] text-ink-2">
              Tone
              <div className="flex rounded-full border border-line p-0.5">
                {(['neutral', 'premium', 'playful'] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={settings.tone === t} onClick={() => set({ tone: t })}
                    className={`rounded-full px-2.5 py-0.5 text-[11.5px] capitalize ${settings.tone === t ? 'bg-accent text-accent-ink' : 'text-ink-3 hover:text-ink'}`}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </Block>

          <Block title="Product title" hint="Words in order; missing tags are skipped">
            <ol className="flex flex-col gap-1">
              {order.map((t, i) => (
                <li key={t} className="flex items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[12.5px]">
                  <span className="tnum w-4 font-mono text-[11px] text-ink-3">{i + 1}</span>
                  <span className="flex-1">{TITLE_TOKEN_LABEL[t]}</span>
                  <button type="button" aria-label={`Move ${TITLE_TOKEN_LABEL[t]} up`} disabled={i === 0} onClick={() => move(i, -1)}
                    className="rounded px-1.5 text-ink-3 hover:bg-raised hover:text-ink disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Move ${TITLE_TOKEN_LABEL[t]} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}
                    className="rounded px-1.5 text-ink-3 hover:bg-raised hover:text-ink disabled:opacity-30">↓</button>
                  <button type="button" aria-label={`Remove ${TITLE_TOKEN_LABEL[t]}`} disabled={order.length === 1}
                    onClick={() => set({ titleOrder: order.filter((x) => x !== t) })}
                    className="rounded px-1.5 text-ink-3 hover:bg-raised hover:text-danger disabled:opacity-30">×</button>
                </li>
              ))}
            </ol>
            {unused.length ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-ink-3">Add</span>
                {unused.map((t: TitleToken) => (
                  <button key={t} type="button" onClick={() => set({ titleOrder: [...order, t] })}
                    className="rounded-full border border-dashed border-line px-2.5 py-0.5 text-[11.5px] text-ink-2 hover:border-accent hover:text-ink">
                    + {TITLE_TOKEN_LABEL[t]}
                  </button>
                ))}
              </div>
            ) : null}
          </Block>

          <Block title="SEO">
            <label htmlFor="cfg-suffix" className="flex flex-col gap-1 text-[12px] text-ink-2">
              Meta title ending <span className="text-[11px] text-ink-3">{'{brand}'} is replaced with the brand name</span>
              <input id="cfg-suffix" value={settings.metaSuffix} maxLength={40} onChange={(e) => set({ metaSuffix: e.target.value })} className={`${input} font-mono`} />
            </label>
            <label htmlFor="cfg-cta" className="flex flex-col gap-1 text-[12px] text-ink-2">
              Meta description closing line
              <input id="cfg-cta" value={settings.cta} maxLength={60} onChange={(e) => set({ cta: e.target.value })} className={input} />
            </label>
            <label htmlFor="cfg-sku" className="flex items-center gap-2 text-[12.5px] text-ink-2">
              <input id="cfg-sku" type="checkbox" checked={settings.slugIncludesSku}
                onChange={(e) => set({ slugIncludesSku: e.target.checked })} className="accent-[var(--color-accent)]" />
              End the URL slug with the SKU
            </label>
          </Block>

          <Block title="Languages">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(LANG_LABEL) as Lang[]).map((l) => {
                const on = settings.languages.includes(l);
                return (
                  <button key={l} type="button" aria-pressed={on}
                    onClick={() => set({ languages: on ? settings.languages.filter((x) => x !== l) : [...settings.languages, l] })}
                    className={`rounded-full px-3 py-1 text-[12px] transition-colors ${on ? 'bg-accent text-accent-ink' : 'border border-line text-ink-2 hover:text-ink'}`}>
                    {LANG_LABEL[l]}
                  </button>
                );
              })}
            </div>
          </Block>

          <Block title="Channels" hint="Title length limit per channel">
            <ul className="flex flex-col gap-1.5">
              {CHANNEL_DEFS.map((c) => {
                const cs = settings.channels[c.id] ?? { enabled: true, titleLimit: c.titleLimit };
                return (
                  <li key={c.id} className="flex items-center gap-2 text-[12.5px]">
                    <input id={`cfg-ch-${c.id}`} type="checkbox" checked={cs.enabled}
                      onChange={(e) => set({ channels: { ...settings.channels, [c.id]: { ...cs, enabled: e.target.checked } } })}
                      className="accent-[var(--color-accent)]" />
                    <label htmlFor={`cfg-ch-${c.id}`} className="flex-1 text-ink-2">{c.label}</label>
                    <input id={`cfg-ch-${c.id}-limit`} type="number" min={20} max={500} value={cs.titleLimit} aria-label={`${c.label} title limit`}
                      disabled={!cs.enabled}
                      onChange={(e) => set({ channels: { ...settings.channels, [c.id]: { ...cs, titleLimit: Math.max(20, Math.min(500, Number(e.target.value) || c.titleLimit)) } } })}
                      className={`${input} tnum w-[76px] font-mono disabled:opacity-40`} />
                  </li>
                );
              })}
            </ul>
          </Block>

          <Block title="PIM field names" hint="What each tag is called in your PIM">
            <ul className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
              {Object.keys(PIM_DEFAULTS).map((attr) => (
                <li key={attr} className="contents">
                  <label htmlFor={`cfg-pim-${attr}`} className="font-mono text-[11.5px] text-ink-3">{attr}</label>
                  <input id={`cfg-pim-${attr}`} value={settings.pimFields[attr] ?? ''} placeholder={PIM_DEFAULTS[attr]}
                    onChange={(e) => set({ pimFields: { ...settings.pimFields, [attr]: e.target.value } })}
                    className={`${input} font-mono`} />
                </li>
              ))}
            </ul>
          </Block>

          <button type="button" onClick={() => onChange(defaultSettings())}
            className="self-start rounded-full border border-line px-3 py-1.5 text-[12px] text-ink-2 hover:border-danger hover:text-danger">
            Reset all rules to defaults
          </button>
        </div>
      </aside>
    </div>
  );
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2">
        <Eyebrow>{title}</Eyebrow>
        {hint ? <span className="text-[11px] text-ink-3">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}
