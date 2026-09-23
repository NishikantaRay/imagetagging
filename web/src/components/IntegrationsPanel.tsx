'use client';

import { useEffect, useState } from 'react';

type Kind = 'Store' | 'PIM' | 'DAM' | 'Search' | 'Feed' | 'Storage';

interface Connector { id: string; name: string; kind: Kind; blurb: string }

/** Sample connectors. Nothing here talks to a real system: connecting and
 *  syncing are simulated so the flow can be shown end to end. */
const CONNECTORS: readonly Connector[] = [
  { id: 'shopify', name: 'Shopify', kind: 'Store', blurb: 'Write titles, descriptions and tags to products and metafields' },
  { id: 'woocommerce', name: 'WooCommerce', kind: 'Store', blurb: 'Update product attributes and categories' },
  { id: 'magento', name: 'Adobe Commerce (Magento)', kind: 'Store', blurb: 'Map tags onto attribute sets' },
  { id: 'akeneo', name: 'Akeneo', kind: 'PIM', blurb: 'Push attribute option codes per family' },
  { id: 'salsify', name: 'Salsify', kind: 'PIM', blurb: 'Fill properties and digital assets' },
  { id: 'inriver', name: 'inriver', kind: 'PIM', blurb: 'Enrich entities with fields and CVL values' },
  { id: 'bynder', name: 'Bynder', kind: 'DAM', blurb: 'Tag assets with shot type and alt text' },
  { id: 'algolia', name: 'Algolia', kind: 'Search', blurb: 'Index search tags and facets' },
  { id: 'gmc', name: 'Google Merchant Center', kind: 'Feed', blurb: 'Send feed titles, colour and pattern' },
  { id: 's3', name: 'Amazon S3', kind: 'Storage', blurb: 'Drop JSON or CSV exports into a bucket' },
];

const KEY = 'ce-integrations';

function readConnected(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function IntegrationsPanel({ productCount, onClose }: { productCount: number; onClose: () => void }) {
  const [connected, setConnected] = useState<string[]>([]);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);

  useEffect(() => { setConnected(readConnected()); }, []);

  const toggle = (id: string) => {
    setConnected((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* per-browser convenience only */ }
      return next;
    });
  };

  const sync = async (c: Connector) => {
    setSyncing(c.id);
    const n = Math.max(productCount, 1);
    const stamp = () => new Date().toLocaleTimeString();
    const add = (line: string) => setLog((l) => [`${stamp()}  ${c.name}: ${line}`, ...l].slice(0, 30));
    add('connecting (sample)…');
    await new Promise((r) => setTimeout(r, 500));
    add(`mapped ${n * 11} fields across ${n} product${n === 1 ? '' : 's'}`);
    await new Promise((r) => setTimeout(r, 600));
    add(`updated ${n} product${n === 1 ? '' : 's'}, 0 errors (simulated, nothing was sent)`);
    setSyncing(null);
  };

  return (
    <div className="mx-auto max-w-[900px]">
      <div className="mb-2 flex items-center gap-3">
        <h1 className="font-serif text-[28px] leading-tight">Integrations</h1>
        <button type="button" onClick={onClose}
          className="ml-auto rounded-full border border-line px-3 py-1.5 text-[11.5px] text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          Back
        </button>
      </div>
      <p className="mb-5 text-[12.5px] text-ink-3">
        Sample connectors. Connecting and syncing are simulated; no data leaves your browser.
        Real integrations use the REST API or the SDK.
      </p>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {CONNECTORS.map((c) => {
          const on = connected.includes(c.id);
          return (
            <li key={c.id} className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3.5">
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-medium">{c.name}</span>
                <span className="rounded-full bg-raised px-2 py-px text-[10.5px] text-ink-3">{c.kind}</span>
                <span className={`ml-auto rounded-full px-2 py-px text-[10.5px] ${on ? 'bg-ok-soft text-ok' : 'bg-mute-soft text-mute'}`}>
                  {on ? 'Connected' : 'Not connected'}
                </span>
              </div>
              <p className="text-[12px] text-ink-2">{c.blurb}</p>
              <div className="mt-auto flex gap-2">
                <button type="button" onClick={() => toggle(c.id)}
                  className="rounded-lg border border-line px-2.5 py-1 text-[11.5px] text-ink-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
                  {on ? 'Disconnect' : 'Connect'}
                </button>
                <button type="button" disabled={!on || syncing !== null} onClick={() => void sync(c)}
                  className="rounded-lg bg-accent px-2.5 py-1 text-[11.5px] font-medium text-accent-ink hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent">
                  {syncing === c.id ? 'Syncing…' : `Sync ${productCount || ''} product${productCount === 1 ? '' : 's'}`.replace('  ', ' ')}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {log.length ? (
        <pre className="mt-5 max-h-[220px] overflow-auto rounded-xl border border-line bg-raised p-3 font-mono text-[11.5px] leading-[1.7] text-ink-2">
          {log.join('\n')}
        </pre>
      ) : null}
    </div>
  );
}
