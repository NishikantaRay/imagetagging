'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AttributeList, type Corrections } from './AttributeList';
import { AuthPanel } from './AuthPanel';
import { ProductGallery } from './ProductGallery';
import { ProductGrid } from './ProductGrid';
import { SettingsDialog } from './SettingsDialog';
import { SetupFlow } from './SetupFlow';
import { SaveToPicker, SetsPanel } from './SetsPanel';
import { CatalogDashboard } from './CatalogDashboard';
import {
  ContentStudio, contentWithEdits,
  type ContentSettings, type ContentState, type Pane,
} from './ContentStudio';
import { IntegrationsPanel } from './IntegrationsPanel';
import { PaneTabs, ProductHeader } from './Workspace';
import { readinessOf, type Readiness } from '@/lib/readiness';
import { defaultSettings } from '@/lib/enrich';
import { FieldEditor } from './FieldEditor';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';
import {
  openSet, probeApi, saveCorrection, saveSchema, signOut, tagImages, verifyProvider,
  type ApiHealth, type FieldDef, type SaveTo, type SetRef,
} from '@/lib/apiClient';
import { detectInImage } from '@/lib/detect';
import { extractFromImage } from '@/lib/extract';
import { groupIntoProducts } from '@/lib/grouping';
import { buildProduct } from '@/lib/product';
import { registerFieldLabels } from '@/lib/taxonomy';
import { MAX_IMAGES, MAX_PER_PRODUCT, useUploads } from '@/lib/useUploads';
import { download, toCsv, toJson } from '@/lib/exportResults';
import { clearLocalSchema, readLocalSchema } from '@/lib/localSchema';
import { useMode } from '@/lib/useMode';
import type { Detection, ImageResult, Product, UploadItem } from '@/lib/types';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type View = 'console' | 'catalog' | 'sets' | 'integrations';
const VIEWS: readonly View[] = ['console', 'catalog', 'sets', 'integrations'];

function viewFromUrl(): View {
  const v = new URLSearchParams(window.location.search).get('view');
  return VIEWS.includes(v as View) ? (v as View) : 'console';
}

interface Run {
  readonly products: readonly Product[];
  readonly perImage: readonly ImageResult[];
  readonly detections: readonly Detection[];
  readonly latencyMs: number;
  readonly engine: 'demo' | 'real';
  readonly engineLabel: string;
  /** The saved set these results live in; null when nothing was saved. */
  readonly set: SetRef | null;
}

export function DemoPanel() {
  const { items, notice, addFiles, remove, clear, load, loadRemote, elementFor } = useUploads();
  const [pane, setPane] = useState<Pane>('tags');
  const [content, setContent] = useState<ContentState>({ edits: {}, approved: {} });
  const [contentSettings, setContentSettingsState] = useState<ContentSettings>(defaultSettings);
  // Content rules are a per-browser preference, like the theme.
  useEffect(() => {
    try {
      const raw = localStorage.getItem('ce-content-rules');
      if (raw) setContentSettingsState({ ...defaultSettings(), ...(JSON.parse(raw) as Partial<ContentSettings>) });
    } catch { /* defaults are fine */ }
  }, []);
  const setContentSettings = useCallback((s: ContentSettings) => {
    setContentSettingsState(s);
    try { localStorage.setItem('ce-content-rules', JSON.stringify(s)); } catch { /* not fatal */ }
  }, []);
  const [autoRun, setAutoRun] = useState(false);
  /** True while the bundled sample catalog is on screen. Sample runs are never saved. */
  const [isSample, setIsSample] = useState(false);
  const autoSampled = useRef(false);
  const { mode, setMode, loaded: modeLoaded } = useMode();
  const [run, setRun] = useState<Run | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '' });
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  const [garmentId, setGarmentId] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [health, setHealth] = useState<ApiHealth | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  /** The user's field set, used by the in-browser demo engine. */
  const [localFields, setLocalFields] = useState<FieldDef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [corrections, setCorrections] = useState<Corrections>({});
  const [saveTo, setSaveTo] = useState<SaveTo>({ kind: 'new', name: '' });
  const [view, setView] = useState<View>('console');
  // Each view is its own page at `/app?view=…`, so it can be linked and the
  // browser's Back button works. The URL is read once, then kept in step.
  const urlSynced = useRef(false);
  useEffect(() => {
    setView(viewFromUrl());
    const onPop = () => setView(viewFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (!urlSynced.current) { urlSynced.current = true; return; }
    if (viewFromUrl() === view) return;
    const url = new URL(window.location.href);
    if (view === 'console') url.searchParams.delete('view');
    else url.searchParams.set('view', view);
    window.history.pushState(null, '', url);
  }, [view]);
  const fileRef = useRef<HTMLInputElement>(null);

  const correct = useCallback((key: string, c: { value: string | null; display: string | null }) => {
    setCorrections((prev) => {
      // An empty value means "undo", so drop the entry entirely.
      if (c.value === '') {
        const rest = { ...prev };
        delete rest[key];
        return rest;
      }
      return { ...prev, [key]: c };
    });

    // Saved sets keep their corrections, so review can pick up where it stopped.
    if (!run?.set) return;
    const cut = key.lastIndexOf(':');
    const garmentKey = key.slice(0, cut);
    const attribute = key.slice(cut + 1);
    for (const p of run.products) {
      const g = p.garments.find((x) => x.id === garmentKey);
      if (!g) continue;
      const target = { product_id: p.id, category: g.category, attribute };
      saveCorrection(run.set.id, target, c.value === '' ? 'clear' : c)
        .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not save that correction.'));
      return;
    }
  }, [run]);

  /** Reopen a saved set with its images and corrections. */
  const openSaved = useCallback(async (id: string) => {
    setView('console');
    setRun(null);
    setError(null);
    setRunning(true);
    setProgress({ done: 0, total: 0, label: 'Opening saved set' });
    try {
      const opened = await openSet(id, loadRemote);
      const saved: Corrections = {};
      for (const c of opened.corrections) {
        saved[`${c.product_id}_${c.category}:${c.attribute}`] = { value: c.value, display: c.display };
      }
      setCorrections(saved);
      setRun({ ...opened.run, set: opened.set, engine: 'real', engineLabel: opened.set.name });
      setSaveTo({ kind: 'existing', id: opened.set.id });
      setOpenProduct(opened.run.products.length === 1 ? opened.run.products[0]!.id : null);
      setGarmentId(null);
      setActiveImage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open that set.');
    } finally {
      setRunning(false);
    }
  }, [loadRemote]);

  const startOver = useCallback(() => {
    clear();
    setRun(null);
    setOpenProduct(null);
    setCorrections({});
    setContent({ edits: {}, approved: {} });
    setPane('tags');
    setIsSample(false);
    setSaveTo({ kind: 'new', name: '' });
  }, [clear]);

  const reloadHealth = useCallback(async () => {
    const h = await probeApi();
    setHealth(h);
    if (h) {
      setProvider((cur) => {
        const ok = cur && h.providers.find((p) => p.id === cur)?.ready;
        return ok ? cur : (h.providers.find((p) => p.ready && p.id !== 'mock')?.id ?? null);
      });
    }
    return h;
  }, []);

  useEffect(() => { void reloadHealth(); }, [reloadHealth]);

  useEffect(() => {
    const stored = readLocalSchema();
    if (stored) {
      setLocalFields(stored.fields);
      registerFieldLabels(stored.fields);
    }
  }, []);

  // Real mode needs a working provider. Wait for health before deciding, and
  // only auto-open setup once, so dismissing it isn't immediately undone.
  const autoSetupDone = useRef(false);
  useEffect(() => {
    if (!modeLoaded || !health || autoSetupDone.current) return;
    if (mode !== 'real') return;
    autoSetupDone.current = true;
    // Keys belong to an account, so sign-in comes before provider setup.
    if (!health.user) setAuthOpen(true);
    else if (!health.providers.some((p) => p.ready && p.id !== 'mock')) setSetupOpen(true);
  }, [mode, modeLoaded, health]);

  const extract = useCallback(async () => {
    // Saved-set images live on the server; tagging them again would only add
    // duplicate products to the set.
    if (items.some((i) => i.remote)) {
      setError('These images are already saved in a set. Start a new upload to tag more photos.');
      return;
    }
    setRunning(true);
    setRun(null);
    setError(null);

    // Demo runs use the server's mock provider when signed in, so a user's
    // custom fields apply there too; otherwise the in-browser engine.
    const chosen = mode === 'real'
      ? health?.providers.find((p) => p.id === provider && p.ready)
      : health?.user
        ? health.providers.find((p) => p.id === 'mock' && p.ready)
        : undefined;

    if (chosen) {
      setProgress({ done: 0, total: items.length, label: `Reading ${items.length} photo${items.length > 1 ? 's' : ''} with ${chosen.label}` });
      try {
        const api = await tagImages(items, {
          provider: chosen.id,
          saveTo: !health?.user ? undefined : isSample ? { kind: 'none' } : saveTo,
        });
        if (api.imageErrors.length === items.length && items.length > 0) {
          const first = api.imageErrors[0]!;
          setError(/401|auth|invalid.*key|unauthor/i.test(first.message)
            ? `${chosen.label} rejected the API key. Update it in Settings.`
            : `${chosen.label} could not process these images: ${first.message}`);
        } else if (api.imageErrors.length > 0) {
          setError(`${api.imageErrors.length} of ${items.length} images failed.`);
        }
        setRun({
          ...api,
          engine: mode === 'real' ? 'real' : 'demo',
          engineLabel: chosen.label,
        });
        setCorrections({});
        setContent({ edits: {}, approved: {} });
        // Further uploads go to the same set unless the user picks another.
        if (api.set) setSaveTo({ kind: 'existing', id: api.set.id });
        setOpenProduct(api.products.length === 1 ? api.products[0]!.id : null);
        setGarmentId(null);
        setActiveImage(null);
        setRunning(false);
        return;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Tagging failed.');
        // Real AI mode must never swap in made-up demo tags after a failure.
        if (mode === 'real') { setRunning(false); return; }
      }
    } else if (mode === 'real') {
      setError('No AI provider is ready. Add a key in Settings, or switch to Demo mode.');
      setRunning(false);
      return;
    }

    // Demo: deterministic, in-browser, no network.
    const started = performance.now();
    const seen = new Set<number>();
    const perImage: ImageResult[] = [];
    const detections: Detection[] = [];
    const groups = groupIntoProducts(items);
    const seedFor = new Map<string, number>();
    for (const g of groups) {
      let h = 0x811c9dc5;
      for (let i = 0; i < g.key.length; i++) {
        h ^= g.key.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      for (const it of g.items) seedFor.set(it.id, h >>> 0);
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      setProgress({ done: i, total: items.length, label: `Analysing ${item.file.name}` });
      await sleep(140 + Math.random() * 120);
      const el = elementFor(item);
      if (!el) continue;
      const image = extractFromImage(item, i, el, seen);
      perImage.push(image);
      detections.push(...detectInImage(item, i, el, image, seedFor.get(item.id), localFields ?? undefined));
    }
    setProgress({ done: items.length, total: items.length, label: 'Merging across images' });
    await sleep(280);

    const latencyMs = Math.round(performance.now() - started);
    const products = groups.map((g, i) => {
      const ids = new Set(g.items.map((it) => it.id));
      return buildProduct(`prod_${i + 1}`, g.name,
        perImage.filter((p) => ids.has(p.imageId)),
        detections.filter((d) => ids.has(d.imageId)), latencyMs);
    });
    setRun({ products, perImage, detections, latencyMs, engine: 'demo', engineLabel: 'Demo engine', set: null });
    setCorrections({});
    setOpenProduct(products.length === 1 ? products[0]!.id : null);
    setGarmentId(null);
    setActiveImage(null);
    setRunning(false);
  }, [items, elementFor, health, provider, mode, localFields, saveTo, isSample]);

  /** Load the bundled sample photos and tag them, so there is always
   *  something to explore without uploading anything. */
  const loadSample = useCallback(async () => {
    const names = [
      'AW24-1042_front.png', 'AW24-1042_back.png', 'AW24-1042_detail.png',
      'AW24-2288_front.png', 'AW24-2288_side.png', 'model.png', 'sizechart.png',
    ];
    const files = await Promise.all(names.map(async (n, i) => {
      const blob = await (await fetch(`/sample-images/${n}`)).blob();
      return { id: `img_${String(i + 1).padStart(3, '0')}`, file: new File([blob], n, { type: blob.type || 'image/png' }) };
    }));
    await load(files);
    setIsSample(true);
    setAutoRun(true);
  }, [load]);

  // Open on a working example rather than an empty drop zone: the first time
  // the console loads in Demo mode with nothing on screen, show the sample.
  useEffect(() => {
    if (!modeLoaded || autoSampled.current) return;
    autoSampled.current = true;
    if (mode === 'demo' && items.length === 0 && !run) void loadSample();
  }, [modeLoaded, mode, items.length, run, loadSample]);

  useEffect(() => {
    if (!autoRun || running || items.length === 0) return;
    setAutoRun(false);
    void extract();
  }, [autoRun, running, items, extract]);

  const exportRun = useCallback((format: 'csv' | 'json' | 'content', products: readonly Product[]) => {
    const stamp = new Date().toISOString().slice(0, 10);
    const name = products.length === 1 ? products[0]!.name : 'hanger-batch';
    if (format === 'content') {
      const out = products.map((p) => {
        const c = contentWithEdits(p, items, corrections, content, contentSettings);
        return {
          product: p.name, title: c.title, description: c.description, bullets: c.bullets,
          seo: c.seo, search_tags: c.searchTags, faqs: c.faqs, alt_text: c.altText, shots: c.shots,
          translations: c.translations,
          channels: c.channels.map((ch) => ({ channel: ch.channel, title: ch.title, missing: ch.missing })),
          pim: c.pim, smart_fields: c.smartFields, approved: c.approved,
        };
      });
      download(`${name}-content-${stamp}.json`,
        JSON.stringify({ generated_at: new Date().toISOString(), sample: true, products: out }, null, 2),
        'application/json');
      return;
    }
    if (format === 'csv') {
      download(`${name}-${stamp}.csv`, toCsv(products, corrections), 'text/csv');
    } else {
      download(`${name}-${stamp}.json`, toJson(products, corrections), 'application/json');
    }
  }, [corrections, items, content, contentSettings]);

  /** Back to intake, with new uploads going into the set on screen. */
  const addToSet = useCallback(() => {
    if (!run?.set) return;
    const id = run.set.id;
    clear();
    setRun(null);
    setOpenProduct(null);
    setCorrections({});
    setSaveTo({ kind: 'existing', id });
  }, [run, clear]);

  const product = run?.products.find((p) => p.id === openProduct) ?? null;
  const garment = product
    ? (product.garments.find((g) => g.id === garmentId) ?? product.garments[0] ?? null)
    : null;

  useEffect(() => {
    if (!product) return;
    if (!activeImage || !product.imageIds.includes(activeImage)) {
      setActiveImage(product.imageIds[0] ?? null);
    }
  }, [product, activeImage]);

  const readinessById = useMemo(() => {
    const out: Record<string, Readiness> = {};
    for (const p of run?.products ?? []) out[p.id] = readinessOf(p, corrections, content.approved, contentSettings);
    return out;
  }, [run, corrections, content.approved, contentSettings]);
  const readiness = product ? readinessById[product.id] ?? null : null;

  const productItems = useMemo(
    () => (product ? items.filter((i) => product.imageIds.includes(i.id)) : []), [product, items]);
  const productDetections = useMemo(
    () => (run && product ? run.detections.filter((d) => product.imageIds.includes(d.imageId)) : []),
    [run, product]);
  const productImages = useMemo(
    () => (run && product ? run.perImage.filter((p) => product.imageIds.includes(p.imageId)) : []),
    [run, product]);

  if (authOpen && health) {
    return (
      <Shell mode={mode} onMode={setMode} health={health}
        onSettings={() => setSettingsOpen(true)} onAuth={() => {}} hideControls>
        <AuthPanel
          keyStorage={health.key_storage}
          onCancel={() => { setAuthOpen(false); setMode('demo'); }}
          onDone={async () => {
            // Field edits made while signed out become the account's schema,
            // so server runs use them rather than the defaults.
            // On failure the local copy is kept, so the field editor shows it
            // and the user can fix it and save again.
            const local = readLocalSchema();
            if (local) {
              const failed = await saveSchema(local.fields, local.prompt);
              if (failed) setError(`Your field edits could not be saved to your account, so it still uses its previous fields. ${failed} Open Fields to fix and save them.`);
              else clearLocalSchema();
            }
            const h = await reloadHealth();
            setAuthOpen(false);
            // Signing in from the header shouldn't drag a demo user into
            // provider setup; only continue that journey in Real AI mode.
            if (mode === 'real' && h && !h.providers.some((p) => p.ready && p.id !== 'mock')) {
              setSetupOpen(true);
            }
          }}
        />
      </Shell>
    );
  }

  if (setupOpen && health) {
    return (
      <Shell mode={mode} onMode={setMode} health={health}
        onSettings={() => setSettingsOpen(true)} onAuth={() => setAuthOpen(true)} hideControls>
        <SetupFlow
          health={health}
          onVerify={verifyProvider}
          onCancel={() => { setSetupOpen(false); setMode('demo'); }}
          onDone={async (id) => {
            await reloadHealth();
            setProvider(id);
            setMode('real');
            setSetupOpen(false);
          }}
        />
      </Shell>
    );
  }

  return (
    <Shell
      mode={mode}
      onMode={(m) => {
        setMode(m);
        // A saved set's images can't be re-tagged, so leave it entirely rather
        // than dropping back to intake with them loaded.
        if (run?.set) startOver();
        else setRun(null);
        if (m === 'real') {
          if (!health?.user) setAuthOpen(true);
          else if (!health.providers.some((p) => p.ready && p.id !== 'mock')) setSetupOpen(true);
        }
      }}
      health={health}
      engineLabel={run?.engineLabel}
      onSettings={() => setSettingsOpen(true)}
      onFields={() => setFieldsOpen(true)}
      onAuth={() => setAuthOpen(true)}
      section={view}
      onWorkspace={() => setView('console')}
      onCatalog={() => setView('catalog')}
      onSets={health?.user ? () => { setView('sets'); } : undefined}
      onIntegrations={() => setView('integrations')}
      onSignOut={async () => { await signOut(); await reloadHealth(); setMode('demo'); startOver(); setView('console'); }}
    >
      {fieldsOpen ? (
        <FieldEditor
          onClose={() => setFieldsOpen(false)}
          signedIn={Boolean(health?.user)}
          onSaved={(f) => { setLocalFields(f); registerFieldLabels(f); }}
        />
      ) : null}

      {settingsOpen && health ? (
        <SettingsDialog health={health} onClose={() => setSettingsOpen(false)}
          onChanged={() => void reloadHealth()} />
      ) : null}

      {error ? (
        <p role="status" className="mb-5 rounded-xl border border-warn/40 bg-warn-soft px-4 py-2.5 text-[12.5px] text-warn">
          {error}
        </p>
      ) : null}

      {view === 'catalog' ? (
        run ? (
          <>
            <Breadcrumb
              products={run.products} name={null} set={run.set}
              onBatch={() => setView('console')}
              onReset={() => { startOver(); setView('console'); }}
              onAddToSet={() => { addToSet(); setView('console'); }}
              onExport={(f) => exportRun(f, run.products)}
            />
            <ProductGrid page="catalog" products={run.products} items={items} readiness={readinessById}
              corrections={corrections} onCorrect={correct}
              onOpen={(id) => { setOpenProduct(id); setView('console'); }} />
          </>
        ) : running ? <Running progress={progress} /> : (
          <div className="mx-auto max-w-[460px] py-16 text-center">
            <h1 className="font-serif text-[28px] leading-tight">Catalog</h1>
            <p className="mt-2 text-[13px] text-ink-2">
              Nothing tagged yet. Tag some photos and every product and garment shows up here, as cards or as a table.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" onClick={() => void loadSample()}
                className="rounded-full bg-accent px-4 py-2 text-[12.5px] font-medium text-accent-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                Load the sample catalog
              </button>
              <button type="button" onClick={() => setView('console')}
                className="rounded-full border border-line px-4 py-2 text-[12.5px] text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                Upload photos
              </button>
            </div>
          </div>
        )
      ) : null}

      {view === 'integrations' ? (
        <IntegrationsPanel productCount={run?.products.length ?? 0} onClose={() => setView('console')} />
      ) : null}

      {view === 'sets' ? (
        <SetsPanel onOpen={(id) => void openSaved(id)} onClose={() => { startOver(); setView('console'); }} />
      ) : null}

      {view === 'console' && !run && !running ? (
        <Intake
          items={items} notice={notice} dragging={dragging} fileRef={fileRef}
          mode={mode}
          providerLabel={health?.providers.find((p) => p.id === provider)?.label}
          setDragging={setDragging} addFiles={addFiles} remove={remove}
          onRun={() => void extract()}
          saveSlot={health?.user ? <SaveToPicker value={saveTo} onChange={setSaveTo} /> : null}
          onSample={() => void loadSample()}
        />
      ) : null}

      {view === 'console' && running ? <Running progress={progress} /> : null}

      {view === 'console' && run && product ? (
        <>
          <Breadcrumb
            products={run.products} name={product.name} set={run.set}
            onBatch={() => setOpenProduct(null)}
            onReset={startOver}
            onAddToSet={addToSet}
            onExport={(f) => exportRun(f, [product])}
          />
          {readiness ? <ProductHeader product={product} readiness={readiness} onJump={setPane} /> : null}
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,404px)_minmax(0,1fr)] lg:gap-12">
            <div className="lg:sticky lg:top-6 lg:self-start">
            <ProductGallery
              items={productItems} perImage={productImages} detections={productDetections}
              activeId={activeImage} selectedGarment={garment?.category ?? null}
              onPickImage={setActiveImage}
              onSelectDetection={(detId) => {
                const d = productDetections.find((x) => x.id === detId);
                const g = d && product.garments.find((x) => x.category === d.category);
                if (g) setGarmentId(g.id);
              }}
            />
            </div>

            <div className="min-w-0">
              {readiness ? <PaneTabs pane={pane} readiness={readiness} onPane={setPane} /> : null}

              {pane !== 'tags' ? (
                <ContentStudio
                  pane={pane} product={product} items={productItems} detections={productDetections}
                  corrections={corrections} state={content} settings={contentSettings}
                  onSettings={setContentSettings}
                  onEdit={(field, value) => setContent((prev) => {
                    const edits = { ...prev.edits };
                    if (value === null) delete edits[`${product.id}:${field}`];
                    else edits[`${product.id}:${field}`] = value;
                    return { ...prev, edits };
                  })}
                  onApprove={(field, on) => setContent((prev) => ({
                    ...prev, approved: { ...prev.approved, [`${product.id}:${field}`]: on },
                  }))}
                />
              ) : (
              <>
              <div className="mb-5 flex flex-wrap items-center gap-2">
                {product.garments.map((g) => (
                  <button
                    key={g.id} type="button" onClick={() => setGarmentId(g.id)}
                    aria-pressed={g.id === garment?.id}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      g.id === garment?.id
                        ? 'bg-accent font-medium text-accent-ink'
                        : 'border border-line bg-panel text-ink-2 hover:border-accent hover:text-ink'
                    }`}
                  >
                    {g.swatch ? (
                      <span aria-hidden className="h-2.5 w-2.5 rounded-full ring-1 ring-inset ring-black/15"
                        style={{ background: g.swatch }} />
                    ) : null}
                    {g.label}
                  </button>
                ))}
                <button
                  type="button" onClick={() => setShowDetails((v) => !v)}
                  aria-pressed={showDetails}
                  className={`ml-auto rounded-full border px-3 py-1.5 text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    showDetails ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink-3 hover:text-ink-2'
                  }`}
                >
                  Details
                </button>
              </div>

              {garment ? (
                <AttributeList
                  garmentId={garment.id}
                  attributes={garment.attributes} images={productItems}
                  showDetails={showDetails}
                  corrections={corrections} onCorrect={correct}
                  onFocusImage={setActiveImage}
                />
              ) : (
                <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[13px] text-ink-3">
                  No garments detected in this product&rsquo;s images.
                </p>
              )}

              {showDetails ? (
                <Summary product={product} latencyMs={run.latencyMs}
                  showJson={showJson} onToggleJson={() => setShowJson((v) => !v)} />
              ) : null}
              </>
              )}
            </div>
          </div>

          {showDetails && showJson ? (
            <pre className="mt-5 max-h-[52vh] overflow-auto rounded-xl border border-line bg-raised p-4 font-mono text-[11.5px] leading-[1.7] text-ink-2">
              {JSON.stringify(run.products, null, 2)}
            </pre>
          ) : null}
        </>
      ) : null}

      {view === 'console' && run && !product ? (
        <>
          <Breadcrumb
            products={run.products} name={null} set={run.set}
            onBatch={() => setOpenProduct(null)}
            onReset={startOver}
            onAddToSet={addToSet}
            onExport={(f) => exportRun(f, run.products)}
          />
          {isSample ? (
            <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-accent-soft px-4 py-3">
              <p className="min-w-0 flex-1 text-[12.5px] text-ink-2">
                <span className="font-medium text-ink">You&rsquo;re exploring the sample catalog.</span>{' '}
                Two SKUs, an on-model shot and a size chart that gets held back.
              </p>
              <button type="button" onClick={startOver}
                className="rounded-full bg-accent px-3.5 py-1.5 text-[12px] font-medium text-accent-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                Upload your own photos
              </button>
            </div>
          ) : null}
          <CatalogDashboard products={run.products} content={content} />
          <ProductGrid page="workspace" products={run.products} items={items} readiness={readinessById}
            corrections={corrections} onCorrect={correct} onOpen={setOpenProduct}
            onOpenCatalog={() => setView('catalog')} />
        </>
      ) : null}
    </Shell>
  );
}

/* ---------- chrome ---------- */

function Shell({ children, mode, onMode, health, engineLabel, onSettings, onFields, section, onWorkspace, onCatalog, onSets, onIntegrations, onAuth, onSignOut, hideControls }: {
  children: React.ReactNode;
  mode: 'demo' | 'real';
  onMode: (m: 'demo' | 'real') => void;
  health: ApiHealth | null;
  engineLabel?: string;
  onSettings: () => void;
  onFields?: () => void;
  section?: View;
  onWorkspace?: () => void;
  onCatalog?: () => void;
  onSets?: () => void;
  onIntegrations?: () => void;
  onAuth: () => void;
  onSignOut?: () => void | Promise<void>;
  hideControls?: boolean;
}) {
  const user = health?.user ?? null;
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line pb-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/" aria-label="Home"
            className="flex items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <Logo withWordmark />
          </Link>
          {!hideControls ? (
            <nav aria-label="Console" className="flex items-center gap-1">
              {([
                ['console', 'Workspace', onWorkspace],
                ['catalog', 'Catalog', onCatalog],
                ['sets', 'Saved sets', onSets],
                ['integrations', 'Integrations', onIntegrations],
              ] as const).map(([id, label, go]) => go ? (
                <button key={id} type="button" onClick={go}
                  aria-current={section === id ? 'page' : undefined}
                  className={`rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    section === id ? 'bg-raised font-medium text-ink' : 'text-ink-3 hover:text-ink'}`}>
                  {label}
                </button>
              ) : null)}
            </nav>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hideControls ? (
            <>
              <div className="flex items-center rounded-full border border-line p-0.5">
                {(['demo', 'real'] as const).map((m) => (
                  <button
                    key={m} type="button" onClick={() => onMode(m)}
                    aria-pressed={mode === m}
                    className={`rounded-full px-3 py-1 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                      mode === m ? 'bg-accent font-medium text-accent-ink' : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    {m === 'demo' ? 'Demo' : 'Real AI'}
                  </button>
                ))}
              </div>
              {engineLabel ? (
                <span className="hidden font-mono text-[11px] text-ink-3 sm:inline">{engineLabel}</span>
              ) : null}
              {onFields ? (
                <button
                  type="button" onClick={onFields}
                  title="Choose which attributes to extract"
                  className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Fields
                </button>
              ) : null}
              <button
                type="button" onClick={onSettings} disabled={!health}
                className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-raised disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Keys
              </button>
            </>
          ) : null}

          {user ? (
            <UserMenu user={user} onSignOut={onSignOut} />
          ) : health ? (
            <button
              type="button" onClick={onAuth}
              className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Sign in
            </button>
          ) : null}
          <ThemeToggle />
        </div>
      </header>
      {children}
    </div>
  );
}

function UserMenu({ user, onSignOut }: {
  user: NonNullable<ApiHealth['user']>;
  onSignOut?: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const initial = (user.name || user.email).charAt(0).toUpperCase();
  return (
    <div className="relative">
      <button
        type="button" onClick={() => setOpen((v) => !v)}
        aria-expanded={open} aria-haspopup="menu"
        className="flex items-center gap-1.5 rounded-lg border border-line px-1.5 py-1 text-[11.5px] text-ink-2 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-ink">
          {initial}
        </span>
        <span className="hidden sm:inline">{user.name}</span>
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-[calc(100%+6px)] z-30 w-[200px] rounded-xl border border-line bg-panel p-1 shadow-xl">
          <p className="truncate px-2.5 py-1.5 text-[11.5px] text-ink-3" title={user.email}>
            {user.email}
          </p>
          <button
            type="button" role="menuitem"
            onClick={() => { setOpen(false); void onSignOut?.(); }}
            className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-ink-2 transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Breadcrumb({ products, name, set, onBatch, onReset, onAddToSet, onExport }: {
  products: readonly Product[]; name: string | null; set: SetRef | null;
  onBatch: () => void; onReset: () => void; onAddToSet: () => void;
  onExport: (format: 'csv' | 'json' | 'content') => void;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      {set ? (
        <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[11.5px] text-accent" title="Saved set">
          {set.name}
        </span>
      ) : null}
      {products.length > 1 || name ? (
        <nav className="flex items-center gap-2 text-[13px]">
          <button
            type="button" onClick={onBatch} disabled={!name}
            className="text-ink-3 transition-colors hover:text-ink disabled:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            All products
          </button>
          {name ? (<><span className="text-ink-3">/</span><span className="font-medium">{name}</span></>) : null}
        </nav>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        <div className="flex items-center overflow-hidden rounded-full border border-line">
          <span className="px-2.5 py-1.5 text-[11.5px] text-ink-3">Export</span>
          {(['csv', 'json', 'content'] as const).map((f) => (
            <button
              key={f} type="button" onClick={() => onExport(f)}
              title={f === 'csv' ? 'One row per attribute, for a PIM import'
                : f === 'json' ? 'Full response with corrections applied'
                  : 'Titles, copy, SEO, alt text, FAQs, translations and channel variants (sample)'}
              className="border-l border-line px-2.5 py-1.5 font-mono text-[11px] uppercase text-ink-2 transition-colors hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            >
              {f}
            </button>
          ))}
        </div>
        {set ? (
          <button
            type="button" onClick={onAddToSet}
            className="rounded-full border border-line px-3 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Add images
          </button>
        ) : null}
        <button
          type="button" onClick={onReset}
          className="rounded-full border border-line px-3 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Start over
        </button>
      </div>
    </div>
  );
}

function Running({ progress }: { progress: { done: number; total: number; label: string } }) {
  const pct = progress.total ? (progress.done / progress.total) * 100 : 0;
  return (
    <div className="mx-auto max-w-[420px] py-20 text-center">
      <div className="mx-auto h-[3px] w-full overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-4 text-[13px] text-ink-2">{progress.label}</p>
      {progress.total > 1 ? (
        <p className="tnum mt-1 font-mono text-[11px] text-ink-3">{progress.done}/{progress.total}</p>
      ) : null}
    </div>
  );
}

function Summary({ product, latencyMs, showJson, onToggleJson }: {
  product: Product; latencyMs: number; showJson: boolean; onToggleJson: () => void;
}) {
  const s = product.summary;
  const stats = [
    ['Auto-accepted', `${s.coveragePct}%`],
    ['Needs review', String(s.needsReview)],
    ['Attributes', String(s.attributes)],
    ['Images', `${s.imagesSubmitted - s.imagesGated}/${s.imagesSubmitted}`],
    ['Latency', `${latencyMs}ms`],
  ] as const;
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-line pt-4">
      {stats.map(([k, v]) => (
        <div key={k}>
          <div className="text-[10px] uppercase tracking-[0.08em] text-ink-3">{k}</div>
          <div className="tnum mt-0.5 font-mono text-[13px] font-medium">{v}</div>
        </div>
      ))}
      <button
        type="button" onClick={onToggleJson} aria-pressed={showJson}
        className={`ml-auto rounded-full border px-3 py-1.5 text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          showJson ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink-2 hover:text-ink'
        }`}
      >
        API response
      </button>
    </div>
  );
}

function Intake({ items, notice, dragging, fileRef, mode, providerLabel, setDragging, addFiles, remove, onRun, saveSlot, onSample }: {
  items: readonly UploadItem[];
  notice: string | null;
  dragging: boolean;
  fileRef: React.RefObject<HTMLInputElement | null>;
  mode: 'demo' | 'real';
  providerLabel?: string;
  setDragging: (v: boolean) => void;
  addFiles: (f: FileList | File[]) => Promise<void>;
  remove: (id: string) => void;
  onRun: () => void;
  /** Where results will be saved; only shown to signed-in users. */
  saveSlot?: React.ReactNode;
  onSample: () => void;
}) {
  const groups = groupIntoProducts(items);
  return (
    <div className="mx-auto max-w-[620px] py-4">
      <h1 className="text-center text-[24px] font-semibold tracking-[-0.02em]">
        {mode === 'real' ? 'Tag with your own AI' : 'See how tagging works'}
      </h1>
      <p className="mx-auto mt-2 max-w-[48ch] text-center text-[13.5px] leading-relaxed text-ink-2">
        {mode === 'real'
          ? `Photos go to ${providerLabel ?? 'your provider'} and come back as structured attributes.`
          : 'Runs entirely in your browser with a deterministic engine — no key, no network, no cost.'}
      </p>

      <div
        role="button" tabIndex={0} aria-label="Upload product images"
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}
        onDragEnter={(e) => { e.preventDefault(); setDragging(true); }}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={(e) => { e.preventDefault(); setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
        className={`mt-7 cursor-pointer rounded-2xl border border-dashed px-6 py-14 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          dragging ? 'border-accent bg-accent-soft' : 'border-line bg-raised/60 hover:border-accent hover:bg-accent-soft/50'
        }`}
      >
        <p className="text-[15px] font-medium">Drop product photos</p>
        <p className="mx-auto mt-1.5 max-w-[44ch] text-[12.5px] leading-relaxed text-ink-3">
          Several angles of one product merge into a single result. Name files{' '}
          <code className="rounded bg-panel px-1 font-mono text-[11.5px]">SKU_front.jpg</code>{' '}
          to tag more than one product at a time.
        </p>
      </div>
      {items.length === 0 ? (
        <button
          type="button" onClick={onSample}
          className="mx-auto mt-3 block rounded-full border border-line px-4 py-1.5 text-[12px] text-ink-2 transition-colors hover:border-accent hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Or try the sample catalog
        </button>
      ) : null}
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="hidden"
        onChange={(e) => { void addFiles(e.target.files ?? []); e.target.value = ''; }} />

      {notice ? (
        <p role="status" className="mt-3 rounded-xl border border-warn/40 bg-warn-soft px-3.5 py-2.5 text-[12px] text-warn">
          {notice}
        </p>
      ) : null}

      {items.length > 0 ? (
        <>
          <div className="mt-6 flex flex-col gap-4">
            {groups.map((g) => (
              <div key={g.key}>
                <div className="mb-2 flex items-baseline gap-2">
                  <span className="text-[12px] font-medium">{g.name}</span>
                  <span className="tnum font-mono text-[11px] text-ink-3">
                    {g.items.length} image{g.items.length > 1 ? 's' : ''}
                  </span>
                  {g.items.length > MAX_PER_PRODUCT ? (
                    <span className="text-[11px] text-warn">over {MAX_PER_PRODUCT}-image guidance</span>
                  ) : null}
                </div>
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2">
                  {g.items.map((it) => (
                    <li key={it.id} className="group relative overflow-hidden rounded-xl bg-raised">
                      <img src={it.url} alt={it.file.name} className="block aspect-[3/4] w-full object-cover" />
                      <button
                        type="button" onClick={() => remove(it.id)}
                        aria-label={`Remove ${it.file.name}`}
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-ink/60 text-[12px] leading-none text-panel opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {saveSlot}

          <button
            type="button" onClick={onRun}
            className="mt-6 w-full rounded-xl bg-accent px-5 py-3.5 text-[14px] font-medium text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Tag {groups.length} product{groups.length > 1 ? 's' : ''}
          </button>
          <p className="mt-2 text-center text-[11.5px] text-ink-3">
            {items.length} image{items.length > 1 ? 's' : ''} · max {MAX_IMAGES}
          </p>
        </>
      ) : null}
    </div>
  );
}
