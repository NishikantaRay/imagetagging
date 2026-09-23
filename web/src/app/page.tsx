import { EntryCards } from '@/components/EntryCards';
import { HeroAnimation } from '@/components/HeroAnimation';
import {
  CoverageGraphic, MergeGraphic, RoutingGraphic, ScopeGraphic,
} from '@/components/graphics/Diagrams';
import { Logo } from '@/components/Logo';
import Link from 'next/link';
import { ThemeToggle } from '@/components/ThemeToggle';
import { GARMENTS } from '@/lib/garments';
import { HUE_DOT, hueFor } from '@/lib/hues';
import { TAXONOMY } from '@/lib/taxonomy';
import type { OutputAttributeId } from '@/lib/types';

export const metadata = {
  title: 'Hanger — attribute tagging for fashion catalogs',
  description:
    'Turn product photos into clean, filterable attributes. Hanger reads every garment in a shot and returns taxonomy-aligned data your PIM can actually use.',
};

const attributeCount = Object.values(TAXONOMY).reduce((n, d) => n + d.values.length, 0);
const familyCount = Object.keys(TAXONOMY).length;
const categoryCount = Object.keys(GARMENTS).length;

export default function Landing() {
  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-6">
      <SiteHeader />
      <Hero />
      <Problem />
      <Pipeline />
      <Capabilities />
      <YourTaxonomy />
      <Providers />
      <Cta />
      <SiteFooter />
    </div>
  );
}

function SiteHeader() {
  return (
    <header className="flex items-center justify-between gap-4 border-b border-line py-4">
      <div className="flex items-center gap-2">
        <Logo withWordmark />
        <span className="rounded-full border border-line px-1.5 py-px font-mono text-[10px] text-ink-3">
          demo
        </span>
      </div>
      <nav className="flex items-center gap-4 text-[13px]">
        <a href="#how" className="text-ink-3 transition-colors hover:text-ink">How it works</a>
        <a href="#taxonomy" className="hidden text-ink-3 transition-colors hover:text-ink sm:inline">Taxonomy</a>
        <a href="#providers" className="hidden text-ink-3 transition-colors hover:text-ink sm:inline">Models</a>
        <ThemeToggle />
        <Link
          href="/app"
          className="rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-ink transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Open console
        </Link>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="grid grid-cols-1 items-center gap-10 py-14 lg:grid-cols-[1.05fr_1fr] lg:py-20">
      <div>
        <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.09em] text-h1">
          Attribute tagging for fashion catalogs
        </p>
        <h1 className="text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-balance sm:text-[43px]">
          Every product photo is a filled-in spec sheet waiting to be read.
        </h1>
        <p className="mt-4 max-w-[54ch] text-[15px] leading-relaxed text-ink-2">
          Hanger looks at the photos you already have, finds each garment in the frame, and writes
          back clean attributes &mdash; neckline, fit, fabric, occasion &mdash; in your own taxonomy,
          with a confidence score on every value.
        </p>

        <div className="mt-7">
          <EntryCards />
        </div>
      </div>

      <HeroAnimation />
    </section>
  );
}

function Problem() {
  const items = [
    { stat: '20–40%', label: 'of products carry any attributes at all', tone: 'text-h3' },
    { stat: '$0.15–0.60', label: 'per SKU to tag by hand, taking months', tone: 'text-h4' },
    { stat: '12+', label: 'spellings of one value: V-Neck, v neck, vneck…', tone: 'text-h5' },
  ];
  return (
    <section className="border-t border-line py-14">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-14">
        <div>
          <h2 className="text-[21px] font-semibold tracking-[-0.02em] text-balance">
            Empty attribute fields cost you sales you never see
          </h2>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
            A shopper filters for &ldquo;linen, short sleeve&rdquo; and your best-matching product
            never appears, because nobody filled those fields. Search returns nothing,
            recommendations train on noise, and no one can answer how many sleeveless midi dresses
            you actually carry.
          </p>
          <dl className="mt-7 flex flex-col gap-3">
            {items.map((i) => (
              <div key={i.stat} className="flex items-baseline gap-3">
                <dt className={`tnum w-[104px] shrink-0 font-serif text-[21px] font-semibold leading-none tracking-[-0.02em] ${i.tone}`}>
                  {i.stat}
                </dt>
                <dd className="text-[12.5px] leading-snug text-ink-2">{i.label}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="rounded-2xl border border-line bg-panel p-5">
          <CoverageGraphic />
        </div>
      </div>
    </section>
  );
}

function Pipeline() {
  return (
    <section id="how" className="scroll-mt-6 border-t border-line py-14">
      <h2 className="text-[21px] font-semibold tracking-[-0.02em]">How extraction works</h2>
      <p className="mt-2 max-w-[58ch] text-[14px] leading-relaxed text-ink-2">
        Four steps, in order. Each one consumes what the last produced.
      </p>

      <ol className="mt-8 flex flex-col gap-10">
        <Step n={1} tone="h1" title="Detect every garment"
          body="A photo is an outfit, not a product. Each garment gets its own region and its own attribute set, so a shirt and the trousers under it never share a value.">
          <div className="flex flex-wrap gap-2">
            {['Shirt', 'Trousers', 'Shoes'].map((g, i) => (
              <span key={g}
                className={`rounded-full border px-3 py-1.5 text-[12.5px] ${
                  i === 0 ? 'border-h1 bg-h1-soft font-medium text-ink' : 'border-line text-ink-2'
                }`}>
                {g}
              </span>
            ))}
            <span className="self-center text-[11.5px] text-ink-3">one photo, three regions</span>
          </div>
        </Step>

        <Step n={2} tone="h2" title="Constrain to your taxonomy"
          body={`Values are ids from a versioned taxonomy — ${attributeCount} across ${familyCount} families, plus any field you add. The model picks from the list; it cannot invent a value.`}>
          <ScopeGraphic />
        </Step>

        <Step n={3} tone="h3" title="Merge across images"
          body="The back view knows the neckline the front hides. Evidence is pooled with a confidence-weighted vote, and near-ties are flagged rather than guessed.">
          <MergeGraphic />
        </Step>

        <Step n={4} tone="h4" title="Route by confidence"
          body="Above your threshold a value auto-accepts. Below it goes to review. Far below, the engine abstains — a wrong attribute costs more than a missing one, because it poisons search.">
          <RoutingGraphic />
        </Step>
      </ol>
    </section>
  );
}

const STEP_BADGE: Record<string, string> = {
  h1: 'bg-h1-soft text-h1',
  h2: 'bg-h2-soft text-h2',
  h3: 'bg-h3-soft text-h3',
  h4: 'bg-h4-soft text-h4',
};

function Step({ n, tone, title, body, children }: {
  n: number; tone: string; title: string; body: string; children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] lg:gap-12">
      <div>
        <div className="flex items-center gap-2.5">
          <span className={`tnum flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-semibold ${STEP_BADGE[tone]}`}>
            {n}
          </span>
          <h3 className="text-[15px] font-semibold">{title}</h3>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{body}</p>
      </div>
      <div className="rounded-2xl border border-line bg-panel p-5">{children}</div>
    </li>
  );
}

function Capabilities() {
  const families = Object.entries(TAXONOMY).slice(0, 10);
  return (
    <section className="border-t border-line py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[20px] font-semibold tracking-[-0.02em]">What gets extracted</h2>
        <p className="font-mono text-[11.5px] text-ink-3">
          {familyCount} families · {attributeCount} values · {categoryCount} categories
        </p>
      </div>
      <ul className="mt-6 flex flex-wrap gap-2">
        {families.map(([id, def]) => (
          <li key={id} className="flex items-center gap-2 rounded-full border border-line bg-panel py-1.5 pl-2.5 pr-3">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${HUE_DOT[hueFor(id as OutputAttributeId)]}`} />
            <span className="text-[12.5px] font-medium">{def.label}</span>
            <span className="tnum font-mono text-[11px] text-ink-3">{def.values.length}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-[62ch] text-[12.5px] leading-relaxed text-ink-3">
        Every returned value carries its confidence, the image that evidenced it, and the taxonomy
        version it was resolved against &mdash; so a merchandiser asking &ldquo;why does this say
        halter?&rdquo; gets an answer.
      </p>
    </section>
  );
}

function YourTaxonomy() {
  const fields = [
    { name: 'Neckline', values: '8 values', on: true, custom: false, hue: 'bg-h1' },
    { name: 'Sleeve style', values: '6 values', on: false, custom: false, hue: 'bg-h1' },
    { name: 'Fabric weight', values: 'light · mid · heavy', on: true, custom: true, hue: 'bg-h3' },
    { name: 'Sustainability', values: 'organic · recycled · fair trade', on: true, custom: true, hue: 'bg-h2' },
  ];
  return (
    <section id="taxonomy" className="scroll-mt-6 border-t border-line py-14">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-14">
        <div>
          <h2 className="text-[21px] font-semibold tracking-[-0.02em] text-balance">
            Your taxonomy, not ours
          </h2>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
            Every catalog describes clothes slightly differently. Hanger ships a sensible default
            set, then gets out of the way — switch off what you don&rsquo;t sell on, add fields we
            have never heard of, and edit the instructions in your own words.
          </p>
          <p className="mt-3 text-[12.5px] leading-relaxed text-ink-3">
            The response schema is always generated from your fields, so no prompt edit can return
            a value you did not define.
          </p>
        </div>

        {/* A miniature of the real editor — the feature, not a description of it. */}
        <div className="overflow-hidden rounded-2xl border border-line bg-panel">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-[12px] font-medium">Extraction fields</span>
            <span className="font-mono text-[11px] text-ink-3">3 of 4 enabled</span>
          </div>
          <ul className="flex flex-col divide-y divide-line-2 px-4">
            {fields.map((f) => (
              <li key={f.name} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-3">
                <span aria-hidden
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] ${
                    f.on ? f.hue : 'border border-line'
                  }`}>
                  {f.on ? (
                    <svg viewBox="0 0 10 10" className="h-2 w-2" aria-hidden>
                      <path d="M1.5 5.2 L4 7.5 L8.5 2.6" fill="none" stroke="#fff"
                        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </span>
                <span className={`text-[13px] ${f.on ? 'font-medium' : 'text-ink-3'}`}>{f.name}</span>
                {f.custom ? (
                  <span className="rounded-full bg-h3-soft px-1.5 py-px text-[10px] font-medium text-h3">
                    custom
                  </span>
                ) : null}
                <span className="ml-auto font-mono text-[11px] text-ink-3">{f.values}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-dashed border-line px-4 py-2.5 text-[12px] text-ink-3">
            + Add a field
          </div>
        </div>
      </div>
    </section>
  );
}

function Providers() {
  const models = [
    { name: 'Anthropic Claude', note: 'Opus 5 · Sonnet 5 · Haiku 4.5', dot: 'bg-h3' },
    { name: 'OpenAI GPT', note: 'GPT-4o · GPT-4.1', dot: 'bg-h2' },
    { name: 'Google Gemini', note: '2.5 Flash · 2.5 Pro', dot: 'bg-h5' },
    { name: 'Local engine', note: 'Deterministic · no key', dot: 'bg-h4' },
  ];
  return (
    <section id="providers" className="scroll-mt-6 border-t border-line py-14">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-14">
        <div>
          <h2 className="text-[21px] font-semibold tracking-[-0.02em] text-balance">
            Bring your own model
          </h2>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
            The taxonomy, the merge across images, and the confidence routing are the product. The
            model underneath is swappable, so you are never locked to one vendor&rsquo;s pricing.
            Your key is encrypted with AES-256-GCM before it touches disk and never returned to the
            browser.
          </p>
        </div>

        <ul className="flex flex-col divide-y divide-line-2 rounded-2xl border border-line bg-panel px-5">
          {models.map((m) => (
            <li key={m.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3.5">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${m.dot}`} />
              <span className="text-[13.5px] font-medium">{m.name}</span>
              <span className="ml-auto font-mono text-[11.5px] text-ink-3">{m.note}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Cta() {
  return (
    <section className="border-t border-line py-16">
      <div className="relative overflow-hidden rounded-2xl border border-line bg-panel px-6 py-12 text-center">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div className="absolute left-0 top-0 h-40 w-40 rounded-full bg-h1 opacity-[0.12] blur-3xl" />
          <div className="absolute bottom-0 right-0 h-40 w-40 rounded-full bg-h2 opacity-[0.11] blur-3xl" />
        </div>
        <h2 className="text-[23px] font-semibold tracking-[-0.02em] text-balance">
          Try it on a product you already sell
        </h2>
        <p className="mx-auto mt-3 max-w-[50ch] text-[13.5px] leading-relaxed text-ink-2">
          Drop in a few angles of the same item. You get one merged attribute set, the image behind
          every value, and the raw response — in about the time it takes to read this.
        </p>
        <div className="mx-auto mt-7 max-w-[560px]">
          <EntryCards />
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-line py-6 text-[11.5px] leading-relaxed text-ink-3">
      Hanger is a demo build. Without a provider key it runs a deterministic local engine so the
      interface is explorable offline, and colour is measured from real pixels either way. Nothing
      leaves your browser until you connect a model.
    </footer>
  );
}
