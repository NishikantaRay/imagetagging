'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Correction } from './EditableChip';
import type { Corrections } from './AttributeList';
import { GARMENTS } from '@/lib/garments';
import { BAND_META, bandOf, type Readiness } from '@/lib/readiness';
import { DISPLAY_ORDER, TAXONOMY, attributeLabel } from '@/lib/taxonomy';
import type {
  AggregatedAttribute, AttributeId, OutputAttributeId, Product, ProductGarment, Status, UploadItem,
} from '@/lib/types';

const COLOR_CHOICES = ['black', 'white', 'grey', 'beige', 'brown', 'red', 'pink', 'orange',
  'yellow', 'green', 'teal', 'blue', 'navy', 'purple'];

const title = (v: string) => v.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** One row per garment: the unit a catalog attribute actually belongs to. */
interface Row { product: Product; garment: ProductGarment; first: boolean }

type CellState = 'auto_accept' | 'needs_review' | 'abstain' | 'corrected' | 'rejected' | 'missing' | 'na';

const DOT: Record<CellState, string> = {
  auto_accept: 'bg-ok', needs_review: 'bg-warn', abstain: 'bg-mute',
  corrected: 'bg-accent', rejected: 'bg-danger', missing: 'bg-line', na: 'bg-transparent',
};

const STATE_LABEL: Record<CellState, string> = {
  auto_accept: 'Auto-accepted', needs_review: 'Needs review', abstain: 'Abstained',
  corrected: 'Corrected', rejected: 'Rejected', missing: 'Not found', na: 'Not applicable',
};

function applies(garment: ProductGarment, id: OutputAttributeId): boolean {
  if (id === 'color') return true;
  const def = GARMENTS[garment.category];
  // Custom fields have no applicability table here; show them wherever they came back.
  return def ? (def.attributes as readonly string[]).includes(id) || !(id in TAXONOMY) : true;
}

function cellOf(garment: ProductGarment, id: OutputAttributeId, corrections: Corrections) {
  const a = garment.attributes.find((x) => x.attribute === id) as AggregatedAttribute | undefined;
  const fix = corrections[`${garment.id}:${id}`];
  if (fix?.value === null) return { state: 'rejected' as CellState, text: a ? display(a) : '', attr: a };
  if (fix) return { state: 'corrected' as CellState, text: fix.display ?? fix.value ?? '', attr: a };
  if (!a) return { state: (applies(garment, id) ? 'missing' : 'na') as CellState, text: '', attr: a };
  return { state: a.status as Status as CellState, text: display(a), attr: a };
}

const display = (a: AggregatedAttribute) =>
  a.kind === 'multi' ? a.values.map((v) => v.display).join(', ') : a.display;

/** The catalog as a spreadsheet: every garment a row, every attribute a
 *  column, each value editable where it sits. */
export function CatalogTable({ products, items, readiness, corrections, onCorrect, onOpen, query }: {
  products: readonly Product[];
  items: readonly UploadItem[];
  readiness: Readonly<Record<string, Readiness>>;
  corrections: Corrections;
  onCorrect: (key: string, c: Correction) => void;
  onOpen: (productId: string) => void;
  query: string;
}) {
  const rows: Row[] = useMemo(() => products.flatMap((p) =>
    p.garments.map((g, i) => ({ product: p, garment: g, first: i === 0 }))), [products]);

  const allColumns: OutputAttributeId[] = useMemo(() => {
    const seen = new Set<string>();
    for (const r of rows) for (const a of r.garment.attributes) seen.add(a.attribute);
    const known = DISPLAY_ORDER.filter((id) => seen.has(id));
    const custom = [...seen].filter((id) => !(DISPLAY_ORDER as readonly string[]).includes(id)) as OutputAttributeId[];
    return [...known, ...custom];
  }, [rows]);

  const [hidden, setHidden] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const columns = allColumns.filter((c) => !hidden.includes(c));

  const q = query.trim().toLowerCase();
  const shown = q
    ? rows.filter((r) => r.product.name.toLowerCase().includes(q)
      || r.garment.label.toLowerCase().includes(q)
      || columns.some((c) => cellOf(r.garment, c, corrections).text.toLowerCase().includes(q)))
    : rows;

  const fill = (id: OutputAttributeId) => {
    const applicable = rows.filter((r) => applies(r.garment, id));
    const filled = applicable.filter((r) => {
      const s = cellOf(r.garment, id, corrections).state;
      return s !== 'missing' && s !== 'rejected';
    });
    return { filled: filled.length, of: applicable.length };
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-3">
        {(['auto_accept', 'needs_review', 'abstain', 'corrected', 'rejected'] as const).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${DOT[s]}`} />{STATE_LABEL[s]}
          </span>
        ))}
        <span className="relative ml-auto">
          <button type="button" onClick={() => setPickerOpen((v) => !v)} aria-expanded={pickerOpen}
            className="rounded-lg border border-line px-2.5 py-1 text-[11.5px] text-ink-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
            Columns · {columns.length}/{allColumns.length}
          </button>
          {pickerOpen ? (
            <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[220px] rounded-xl border border-line bg-panel p-2 shadow-xl">
              {allColumns.map((c) => (
                <label key={c} htmlFor={`col-${c}`} className="flex items-center gap-2 rounded-md px-2 py-1 text-[12px] text-ink-2 hover:bg-raised">
                  <input id={`col-${c}`} type="checkbox" checked={!hidden.includes(c)}
                    onChange={() => setHidden((h) => (h.includes(c) ? h.filter((x) => x !== c) : [...h, c]))}
                    className="accent-[var(--color-accent)]" />
                  {attributeLabel(c)}
                </label>
              ))}
            </div>
          ) : null}
        </span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-panel">
        <table className="w-full border-separate border-spacing-0 text-left text-[12.5px]">
          <thead>
            <tr className="text-[11px] text-ink-3">
              <th scope="col" className="sticky left-0 z-20 border-b border-line bg-panel px-3 py-2.5 font-medium">Product</th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-medium">Garment</th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-medium">Ready</th>
              {columns.map((c) => {
                const f = fill(c);
                return (
                  <th key={c} scope="col" className="whitespace-nowrap border-b border-line px-3 py-2.5 font-medium">
                    {attributeLabel(c)}
                    <span className="tnum ml-1.5 font-mono text-[10px] font-normal text-ink-3/80" title={`${f.filled} of ${f.of} rows filled`}>
                      {f.filled}/{f.of}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={columns.length + 3} className="px-3 py-10 text-center text-ink-3">No rows match &ldquo;{query}&rdquo;.</td></tr>
            ) : shown.map((r) => {
              const cover = items.find((i) => i.id === r.product.imageIds[0]);
              const score = readiness[r.product.id]?.score ?? 0;
              const band = BAND_META[bandOf(score)];
              return (
                <tr key={r.garment.id} className="group">
                  <td className={`sticky left-0 z-10 border-b border-line-2 bg-panel px-3 py-2 group-hover:bg-raised ${r.first ? '' : 'text-ink-3'}`}>
                    <button type="button" onClick={() => onOpen(r.product.id)}
                      className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent">
                      {cover ? <img src={cover.url} alt="" className="h-10 w-8 shrink-0 rounded object-cover object-top" /> : <span className="h-10 w-8 shrink-0 rounded bg-raised" />}
                      <span className={`max-w-[150px] truncate font-mono text-[12px] ${r.first ? 'text-ink hover:text-accent' : ''}`} title={r.product.name}>
                        {r.product.name}
                      </span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap border-b border-line-2 px-3 py-2 group-hover:bg-raised">
                    <span className="inline-flex items-center gap-1.5">
                      {r.garment.swatch ? <span aria-hidden className="h-2.5 w-2.5 rounded-full ring-1 ring-inset ring-black/15" style={{ background: r.garment.swatch }} /> : null}
                      {r.garment.label}
                    </span>
                  </td>
                  <td className="whitespace-nowrap border-b border-line-2 px-3 py-2 group-hover:bg-raised">
                    <span className="flex items-center gap-2" title={band.label}>
                      <span className="h-1 w-10 overflow-hidden rounded-full bg-line">
                        <span className={`block h-full ${band.bar}`} style={{ width: `${score}%` }} />
                      </span>
                      <span className="tnum font-mono text-[11.5px]">{score}%</span>
                    </span>
                  </td>
                  {columns.map((c) => (
                    <td key={c} className="border-b border-line-2 px-1.5 py-1.5 group-hover:bg-raised">
                      <Cell garment={r.garment} attribute={c} corrections={corrections} onCorrect={onCorrect} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cell({ garment, attribute, corrections, onCorrect }: {
  garment: ProductGarment;
  attribute: OutputAttributeId;
  corrections: Corrections;
  onCorrect: (key: string, c: Correction) => void;
}) {
  const [open, setOpen] = useState(false);
  // The table scrolls sideways, which would clip an absolutely placed menu,
  // so the menu is fixed to the viewport at the cell's position.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const { state, text, attr } = cellOf(garment, attribute, corrections);
  const key = `${garment.id}:${attribute}`;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const menuH = 280, menuW = 200;
    setPos({
      top: r.bottom + menuH > window.innerHeight ? Math.max(8, r.top - menuH - 4) : r.bottom + 4,
      left: Math.min(r.left, window.innerWidth - menuW - 8),
    });
    setOpen((v) => !v);
  };

  if (state === 'na') return <span className="block px-2 text-[11px] text-ink-3/60">n/a</span>;

  const def = attribute === 'color' ? null : TAXONOMY[attribute as AttributeId];
  const options = def ? def.values : attribute === 'color' ? COLOR_CHOICES.map((v) => ({ value: v, display: title(v) })) : [];
  const conf = attr ? ` · ${attr.confidence.toFixed(2)}` : '';

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={toggle} aria-expanded={open}
        title={`${STATE_LABEL[state]}${conf}. Click to change.`}
        className={`flex w-full min-w-[96px] items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-left transition-colors hover:bg-panel hover:ring-1 hover:ring-line focus-visible:outline-2 focus-visible:outline-accent ${
          state === 'rejected' ? 'text-ink-3 line-through' : state === 'corrected' ? 'font-medium text-accent' : state === 'missing' ? 'text-ink-3' : 'text-ink'}`}>
        <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[state]}`} />
        <span className="max-w-[160px] truncate">{text || '—'}</span>
        <span className="sr-only">{STATE_LABEL[state]}</span>
      </button>
      {open && pos ? (
        <div role="listbox" style={{ top: pos.top, left: pos.left }}
          className="fixed z-50 max-h-[280px] w-[200px] overflow-y-auto rounded-xl border border-line bg-panel p-1 shadow-xl">
          <p className="px-2 py-1 text-[10.5px] uppercase tracking-[0.08em] text-ink-3">{attributeLabel(attribute)}</p>
          {options.map((o) => (
            <button key={o.value} type="button" role="option" aria-selected={text === o.display}
              onClick={() => { onCorrect(key, { value: o.value, display: o.display }); setOpen(false); }}
              className={`block w-full rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-raised ${text === o.display ? 'font-medium text-accent' : 'text-ink-2'}`}>
              {o.display}
            </button>
          ))}
          <div className="mt-1 flex gap-1 border-t border-line-2 pt-1">
            {attr && state !== 'rejected' ? (
              <button type="button" onClick={() => { onCorrect(key, { value: null, display: null }); setOpen(false); }}
                className="flex-1 rounded-md px-2 py-1 text-left text-[12px] text-danger hover:bg-danger-soft">Reject</button>
            ) : null}
            {state === 'corrected' || state === 'rejected' ? (
              <button type="button" onClick={() => { onCorrect(key, { value: '', display: '' }); setOpen(false); }}
                className="flex-1 rounded-md px-2 py-1 text-left text-[12px] text-ink-2 hover:bg-raised">Undo</button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
