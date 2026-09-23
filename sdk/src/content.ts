/** Catalog content from a tagged product: titles, copy, SEO, alt text, FAQs,
 *  shot details, translations, channel variants and PIM mapping.
 *
 *  SAMPLE output: built locally from templates and a seed, with no network
 *  call and no model. It is deterministic (the same product always gets the
 *  same text) and it follows reviewer corrections.
 *
 *  Kept in step with web/src/lib/enrich.ts, which the console uses; only the
 *  adapter for the API's response shape differs. */

import type { Correction, Garment, GarmentCategory, Product } from './types.js';

export type Tone = 'neutral' | 'premium' | 'playful';
export type Lang = 'fr' | 'de' | 'es' | 'it';
export type ChannelId = 'shopify' | 'amazon' | 'zalando' | 'google';

export interface ShotDetails {
  imageId: string;
  shot: 'front' | 'back' | 'side' | 'detail' | 'full_look' | 'flat_lay';
  presentation: 'on_model' | 'ghost_mannequin' | 'flat_lay' | 'hanger';
  background: 'studio_white' | 'studio_colour' | 'lifestyle';
  crop: 'full' | 'three_quarter' | 'close_up';
  confidence: number;
}

export interface Faq { q: string; a: string }

export interface ChannelCopy {
  channel: ChannelId;
  label: string;
  titleLimit: number;
  title: string;
  description: string;
  /** Fields this channel requires that the product can't fill yet. */
  missing: string[];
}

export interface PimRow {
  attribute: string;
  value: string;
  target: string;
  targetValue: string;
}

export interface SmartField {
  id: string;
  label: string;
  value: string;
  rule: string;
}

export interface ProductContent {
  title: string;
  description: string;
  bullets: string[];
  seo: { metaTitle: string; metaDescription: string; slug: string; keywords: string[] };
  searchTags: string[];
  altText: Record<string, string>;
  shots: ShotDetails[];
  faqs: Faq[];
  faqJsonLd: string;
  /** Only the languages switched on in settings. */
  translations: Partial<Record<Lang, { title: string; tags: string[] }>>;
  channels: ChannelCopy[];
  pim: PimRow[];
  smartFields: SmartField[];
}

/* ---------- seeded helpers ---------- */

function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function rng(seed: number): () => number {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length) % list.length]!;
const lower = (s: string) => s.toLowerCase();
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

/* ---------- reading attributes (corrections win) ---------- */

type Reader = (attribute: string) => string | null;

function readerFor(productId: string, g: Garment, corrections: readonly Correction[]): Reader {
  return (attribute) => {
    const fix = corrections.find((c) =>
      c.product_id === productId && c.category === g.category && c.attribute === attribute);
    if (fix) return fix.value === null ? null : (fix.display ?? fix.value);
    const a = g.attributes.find((x) => x.attribute === attribute);
    if (!a || a.status === 'abstain') return null;
    return a.display;
  };
}

const NOUN: Record<GarmentCategory, string> = {
  shirt: 'top', dress: 'dress', trousers: 'trousers', skirt: 'skirt',
  jacket: 'jacket', shoes: 'shoes', bag: 'bag',
};

/* ---------- dictionary for the sample translations ---------- */

const DICT: Record<Lang, Record<string, string>> = {
  fr: {
    top: 'haut', dress: 'robe', trousers: 'pantalon', skirt: 'jupe', jacket: 'veste', shoes: 'chaussures', bag: 'sac',
    black: 'noir', white: 'blanc', grey: 'gris', beige: 'beige', brown: 'marron', red: 'rouge', pink: 'rose',
    orange: 'orange', yellow: 'jaune', green: 'vert', teal: 'bleu canard', blue: 'bleu', navy: 'bleu marine', purple: 'violet',
    solid: 'uni', stripe: 'rayé', check: 'à carreaux', floral: 'fleuri', 'polka dot': 'à pois', animal: 'imprimé animal',
    denim: 'denim', knit: 'maille', satin: 'satin', lace: 'dentelle', woven: 'tissé', fleece: 'polaire',
    slim: 'ajusté', regular: 'coupe droite', relaxed: 'ample', oversized: 'oversize',
    mini: 'mini', midi: 'midi', maxi: 'long', cropped: 'court',
    'long sleeve': 'manches longues', 'short sleeve': 'manches courtes', sleeveless: 'sans manches',
    casual: 'décontracté', formal: 'habillé', workwear: 'bureau', party: 'soirée',
  },
  de: {
    top: 'Oberteil', dress: 'Kleid', trousers: 'Hose', skirt: 'Rock', jacket: 'Jacke', shoes: 'Schuhe', bag: 'Tasche',
    black: 'schwarz', white: 'weiß', grey: 'grau', beige: 'beige', brown: 'braun', red: 'rot', pink: 'rosa',
    orange: 'orange', yellow: 'gelb', green: 'grün', teal: 'petrol', blue: 'blau', navy: 'marineblau', purple: 'lila',
    solid: 'uni', stripe: 'gestreift', check: 'kariert', floral: 'geblümt', 'polka dot': 'gepunktet', animal: 'Animal-Print',
    denim: 'Denim', knit: 'Strick', satin: 'Satin', lace: 'Spitze', woven: 'Webstoff', fleece: 'Fleece',
    slim: 'schmal', regular: 'normal', relaxed: 'locker', oversized: 'oversized',
    mini: 'Mini', midi: 'Midi', maxi: 'Maxi', cropped: 'kurz',
    'long sleeve': 'Langarm', 'short sleeve': 'Kurzarm', sleeveless: 'ärmellos',
    casual: 'Freizeit', formal: 'elegant', workwear: 'Business', party: 'Party',
  },
  es: {
    top: 'top', dress: 'vestido', trousers: 'pantalón', skirt: 'falda', jacket: 'chaqueta', shoes: 'zapatos', bag: 'bolso',
    black: 'negro', white: 'blanco', grey: 'gris', beige: 'beige', brown: 'marrón', red: 'rojo', pink: 'rosa',
    orange: 'naranja', yellow: 'amarillo', green: 'verde', teal: 'verde azulado', blue: 'azul', navy: 'azul marino', purple: 'morado',
    solid: 'liso', stripe: 'de rayas', check: 'de cuadros', floral: 'de flores', 'polka dot': 'de lunares', animal: 'animal print',
    denim: 'vaquero', knit: 'punto', satin: 'satén', lace: 'encaje', woven: 'tejido', fleece: 'forro polar',
    slim: 'entallado', regular: 'regular', relaxed: 'holgado', oversized: 'oversize',
    mini: 'mini', midi: 'midi', maxi: 'largo', cropped: 'corto',
    'long sleeve': 'manga larga', 'short sleeve': 'manga corta', sleeveless: 'sin mangas',
    casual: 'casual', formal: 'formal', workwear: 'oficina', party: 'fiesta',
  },
  it: {
    top: 'top', dress: 'abito', trousers: 'pantaloni', skirt: 'gonna', jacket: 'giacca', shoes: 'scarpe', bag: 'borsa',
    black: 'nero', white: 'bianco', grey: 'grigio', beige: 'beige', brown: 'marrone', red: 'rosso', pink: 'rosa',
    orange: 'arancione', yellow: 'giallo', green: 'verde', teal: 'verde petrolio', blue: 'blu', navy: 'blu navy', purple: 'viola',
    solid: 'tinta unita', stripe: 'a righe', check: 'a quadri', floral: 'a fiori', 'polka dot': 'a pois', animal: 'animalier',
    denim: 'denim', knit: 'maglia', satin: 'raso', lace: 'pizzo', woven: 'tessuto', fleece: 'pile',
    slim: 'aderente', regular: 'regolare', relaxed: 'morbido', oversized: 'oversize',
    mini: 'mini', midi: 'midi', maxi: 'lungo', cropped: 'corto',
    'long sleeve': 'maniche lunghe', 'short sleeve': 'maniche corte', sleeveless: 'senza maniche',
    casual: 'casual', formal: 'elegante', workwear: 'ufficio', party: 'festa',
  },
};

export const LANG_LABEL: Record<Lang, string> = { fr: 'French', de: 'German', es: 'Spanish', it: 'Italian' };

const tr = (lang: Lang, word: string | null): string | null =>
  word ? (DICT[lang][lower(word)] ?? lower(word)) : null;

/* ---------- channels and PIM targets ---------- */

/* ---------- what the reviewer can configure ---------- */

/** Words a title can be built from, in the order the reviewer sets. */
export type TitleToken = 'brand' | 'color' | 'pattern' | 'fit' | 'length' | 'material' | 'sleeve' | 'neckline' | 'noun';

export const TITLE_TOKEN_LABEL: Record<TitleToken, string> = {
  brand: 'Brand', color: 'Colour', pattern: 'Pattern', fit: 'Fit', length: 'Length',
  material: 'Fabric', sleeve: 'Sleeve', neckline: 'Neckline', noun: 'Garment',
};

export const ALL_TITLE_TOKENS: readonly TitleToken[] =
  ['brand', 'color', 'pattern', 'fit', 'length', 'material', 'sleeve', 'neckline', 'noun'];

export interface ChannelSetting { enabled: boolean; titleLimit: number }

export interface GenerationSettings {
  tone: Tone;
  brand: string;
  /** Tokens included in the title, in order. Unknown values are skipped. */
  titleOrder: TitleToken[];
  /** Appended to the meta title; `{brand}` is replaced. */
  metaSuffix: string;
  /** Closing line of the meta description. */
  cta: string;
  slugIncludesSku: boolean;
  languages: Lang[];
  channels: Record<ChannelId, ChannelSetting>;
  /** Our attribute id → the field name in the reviewer's PIM. */
  pimFields: Record<string, string>;
}

export const CHANNEL_DEFS = [
  { id: 'shopify', label: 'Shopify storefront', titleLimit: 70, requires: [] as string[] },
  { id: 'amazon', label: 'Amazon', titleLimit: 200, requires: ['material', 'closure'] },
  { id: 'zalando', label: 'Zalando', titleLimit: 80, requires: ['material', 'length', 'pattern'] },
  { id: 'google', label: 'Google Merchant Center', titleLimit: 150, requires: ['color', 'pattern'] },
] as const satisfies ReadonlyArray<{ id: ChannelId; label: string; titleLimit: number; requires: readonly string[] }>;

export const PIM_DEFAULTS: Readonly<Record<string, string>> = {
  color: 'colour_family', neckline: 'neck_style', silhouette: 'fit', length: 'garment_length',
  sleeve_length: 'sleeve_len', sleeve_style: 'sleeve_type', pattern: 'print', material: 'fabric_look',
  closure: 'fastening', occasion: 'occasion', detailing: 'features',
};

export function defaultContentSettings(): GenerationSettings {
  return {
    tone: 'neutral',
    brand: 'Hanger Studio',
    titleOrder: ['brand', 'color', 'pattern', 'fit', 'length', 'material', 'noun'],
    metaSuffix: ' | {brand}',
    cta: 'Free returns.',
    slugIncludesSku: true,
    languages: ['fr', 'de', 'es', 'it'],
    channels: Object.fromEntries(CHANNEL_DEFS.map((c) => [c.id, { enabled: true, titleLimit: c.titleLimit }])) as Record<ChannelId, ChannelSetting>,
    pimFields: { ...PIM_DEFAULTS },
  };
}

/* ---------- the generator ---------- */

export interface ContentOptions {
  /** Content rules; anything left out uses `defaultContentSettings()`. */
  settings?: Partial<GenerationSettings>;
  /** Reviewer corrections, e.g. `(await hanger.getSet(id)).corrections`. */
  corrections?: readonly Correction[];
}

/** Sample content for one product from a `tag()`, `getJob()` or `getSet()` response. */
export function generateContent(product: Product, options: ContentOptions = {}): ProductContent {
  const settings = options.settings ?? {};
  const corrections = options.corrections ?? [];
  const cfg = { ...defaultContentSettings(), ...settings };
  const tone = cfg.tone;
  const brand = cfg.brand.trim() || 'Hanger Studio';
  const r = rng(seedOf(product.name));
  const main = product.garments[0];
  const read: Reader = main ? readerFor(product.product_id, main, corrections) : () => null;
  const noun = main ? NOUN[main.category] : 'piece';

  const color = read('color');
  const pattern = read('pattern');
  const material = read('material');
  const silhouette = read('silhouette');
  const length = read('length');
  const sleeve = read('sleeve_length');
  const neckline = read('neckline');
  const closure = read('closure');
  const occasion = read('occasion');
  const detailing = read('detailing');

  const sleeveText = sleeve ? `${lower(sleeve)}${lower(sleeve) === 'sleeveless' ? '' : ' sleeve'}` : null;
  const patternText = pattern && lower(pattern) !== 'solid' ? lower(pattern) : null;

  // Title: brand · colour · pattern · fit · length · material · noun, skipping unknowns.
  // Title in the reviewer's word order; `coreTitle` is the same without the brand.
  const tokenText: Record<TitleToken, string | null> = {
    brand, color, pattern: patternText,
    fit: silhouette && lower(silhouette) !== 'regular' ? silhouette : null,
    length, material,
    sleeve: sleeve && lower(sleeve) !== 'sleeveless' ? `${sleeve} sleeve` : sleeve,
    neckline: neckline ? `${neckline} neck` : null,
    noun,
  };
  const words = (tokens: readonly TitleToken[]) => tokens
    .map((t) => tokenText[t]).filter(Boolean)
    // Title case, including after hyphens: "Three-Quarter", not "Three-quarter".
    .map((w) => (w === brand ? w! : lower(w!).replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())));
  const coreTitle = words(cfg.titleOrder.filter((t) => t !== 'brand')).join(' ') || cap(noun);
  const title = words(cfg.titleOrder).join(' ') || coreTitle;

  const opener: Record<Tone, readonly string[]> = {
    neutral: [`A ${lower(coreTitle)} made for everyday wear.`, `This ${lower(coreTitle)} keeps things simple and wearable.`],
    premium: [`An elevated ${lower(coreTitle)} with a considered finish.`, `Quietly refined, this ${lower(coreTitle)} is built to last.`],
    playful: [`Meet your new favourite ${lower(noun)}: a ${lower(coreTitle)} that does the work for you.`, `Easy wins only: this ${lower(coreTitle)} goes with everything.`],
  };
  const middle = [
    neckline ? `It has a ${lower(neckline)} neckline` : null,
    sleeveText ? `${neckline ? '' : 'It has '}${sleeveText}s` : null,
    closure ? `a ${lower(closure)} fastening` : null,
  ].filter(Boolean).join(', ');
  const description = [
    pick(r, opener[tone]),
    middle ? `${cap(middle)}.` : null,
    detailing ? `Details include ${lower(detailing)}.` : null,
    occasion ? `Ideal for ${lower(occasion)} wear${tone === 'playful' ? ', and then some' : ''}.` : null,
  ].filter(Boolean).join(' ');

  const bullets = [
    material ? `${cap(lower(material))} look and feel` : null,
    silhouette ? `${cap(lower(silhouette))} fit` : null,
    length ? `${cap(lower(length))} length` : null,
    sleeveText ? cap(sleeveText) : null,
    closure ? `${cap(lower(closure))} closure` : null,
    detailing ? `Details: ${lower(detailing)}` : null,
  ].filter((b): b is string => Boolean(b));

  const keywords = [...new Set([
    `${lower(color ?? '')} ${noun}`.trim(),
    patternText ? `${patternText} ${noun}` : null,
    material ? `${lower(material)} ${noun}` : null,
    length && ['dress', 'skirt'].includes(noun) ? `${lower(length)} ${noun}` : null,
    occasion ? `${lower(occasion)} ${noun}` : null,
    sleeveText ? `${sleeveText} ${noun}` : null,
  ].filter((k): k is string => Boolean(k && k.trim())))];

  // Shopper vocabulary: the words people actually type, not taxonomy ids.
  const SYN: Record<string, readonly string[]> = {
    top: ['blouse', 'tee', 'shirt'], dress: ['frock', 'sundress', 'day dress'], trousers: ['pants', 'slacks'],
    skirt: ['skirt'], jacket: ['coat', 'outerwear', 'layer'], shoes: ['footwear', 'sneakers'], bag: ['handbag', 'tote'],
  };
  const searchTags = [...new Set([
    ...(SYN[noun] ?? []),
    color ? lower(color) : null, patternText, material ? lower(material) : null,
    occasion ? `${lower(occasion)} outfit` : null,
    silhouette && lower(silhouette) === 'oversized' ? 'baggy' : null,
    length && lower(length) === 'maxi' ? 'long dress' : null,
    sleeve && lower(sleeve) === 'sleeveless' ? 'tank' : null,
    tone === 'playful' ? 'must have' : null,
  ].filter((t): t is string => Boolean(t)))];

  const slug = `${lower(coreTitle)}${cfg.slugIncludesSku ? `-${lower(product.name)}` : ''}`
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const seo = {
    metaTitle: clip(`${coreTitle}${cfg.metaSuffix.replaceAll('{brand}', brand)}`, 60),
    metaDescription: clip(`Shop the ${lower(coreTitle)}${occasion ? ` for ${lower(occasion)} days` : ''}. ${bullets.slice(0, 2).join('. ')}.${cfg.cta.trim() ? ` ${cfg.cta.trim()}` : ''}`, 155),
    slug,
    keywords,
  };

  const SHOTS: ShotDetails['shot'][] = ['front', 'back', 'side', 'detail', 'full_look', 'flat_lay'];
  const shots: ShotDetails[] = product.images.map((img, i) => {
    const id = img.image_id;
    const name = lower(img.filename);
    const ir = rng(seedOf(`${product.name}:${id}`));
    // Filenames usually say the view; fall back to position, then to the seed.
    const fromName = SHOTS.find((s) => name.includes(s.replace('_', ''))) ?? (name.includes('model') ? 'full_look' : null);
    const shot = fromName ?? (i === 0 ? 'front' : pick(ir, SHOTS));
    // The API doesn't report pixel sizes, so crop comes from the shot alone.
    const square = false;
    return {
      imageId: id,
      shot,
      presentation: shot === 'flat_lay' ? 'flat_lay' : name.includes('model') || shot === 'full_look' ? 'on_model' : pick(ir, ['on_model', 'ghost_mannequin', 'hanger'] as const),
      background: pick(ir, ['studio_white', 'studio_white', 'studio_colour', 'lifestyle'] as const),
      crop: shot === 'detail' ? 'close_up' : square ? 'three_quarter' : 'full',
      confidence: Math.round((0.78 + ir() * 0.2) * 100) / 100,
    };
  });

  const VIEW: Record<ShotDetails['shot'], string> = {
    front: 'Front view', back: 'Back view', side: 'Side view', detail: 'Close-up',
    full_look: 'Full look', flat_lay: 'Flat lay',
  };
  const altText: Record<string, string> = {};
  for (const s of shots) {
    altText[s.imageId] = clip(`${VIEW[s.shot]} of a ${lower(coreTitle)}${s.presentation === 'on_model' ? ' worn by a model' : ''}${
      s.shot === 'detail' && detailing ? `, showing the ${lower(detailing)}` : ''}${
      s.shot === 'back' && closure ? `, showing the ${lower(closure)} fastening` : ''}.`, 125);
  }

  const faqs: Faq[] = [
    { q: `What is the ${noun} made of?`, a: material ? `It has a ${lower(material)} look. See the care label for exact fibre content.` : 'See the care label for exact fibre content.' },
    { q: 'How does it fit?', a: silhouette ? `It has a ${lower(silhouette)} fit. ${lower(silhouette) === 'oversized' ? 'Size down for a closer fit.' : 'Take your usual size.'}` : 'Take your usual size.' },
    ...(length ? [{ q: `How long is the ${noun}?`, a: `It is a ${lower(length)} length.` }] : []),
    ...(occasion ? [{ q: 'When can I wear it?', a: `It suits ${lower(occasion)} occasions${pattern ? `, and the ${lower(pattern)} finish pairs easily with basics` : ''}.` }] : []),
    { q: 'How do I care for it?', a: 'Machine wash cold on a gentle cycle and dry flat.' },
  ];
  const faqJsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  }, null, 2);

  const translations = {} as ProductContent['translations'];
  for (const lang of cfg.languages) {
    const parts = [tr(lang, noun), tr(lang, color), patternText ? tr(lang, patternText) : null,
      tr(lang, material), tr(lang, length)].filter(Boolean) as string[];
    translations[lang] = {
      title: `${brand} ${cap(parts.join(' '))}`,
      tags: [...new Set([tr(lang, noun), tr(lang, color), tr(lang, pattern), tr(lang, material),
        tr(lang, silhouette), tr(lang, occasion)].filter(Boolean) as string[])],
    };
  }

  const have = (id: string) => read(id) !== null;
  const channels: ChannelCopy[] = CHANNEL_DEFS.filter((c) => cfg.channels[c.id]?.enabled !== false).map((c) => {
    const limit = cfg.channels[c.id]?.titleLimit || c.titleLimit;
    const base = c.id === 'amazon'
      ? `${brand} ${coreTitle}${sleeveText ? ` - ${cap(sleeveText)}` : ''}${neckline ? `, ${neckline} Neckline` : ''}${occasion ? `, ${occasion} Wear` : ''}`
      : c.id === 'google'
        ? `${brand} ${coreTitle}${color ? ` - ${color}` : ''}`
        : c.id === 'zalando' ? `${coreTitle}` : title;
    return {
      channel: c.id, label: c.label, titleLimit: limit,
      title: clip(base, limit),
      description: c.id === 'amazon' ? bullets.map((b) => `• ${b}`).join('\n') : description,
      missing: c.requires.filter((id) => !have(id)),
    };
  });

  const pim: PimRow[] = product.garments.flatMap((g) => {
    const rd = readerFor(product.product_id, g, corrections);
    return g.attributes.flatMap((a) => {
      const v = rd(a.attribute);
      if (v === null) return [];
      const code = lower(v).replace(/[^a-z0-9]+/g, '_');
      return [{
        attribute: `${g.label} · ${a.attribute}`,
        value: v,
        target: `${g.category}.${cfg.pimFields[a.attribute]?.trim() || PIM_DEFAULTS[a.attribute] || a.attribute}`,
        targetValue: a.attribute === 'color' ? code.toUpperCase() : code,
      }];
    });
  });

  // Derived fields: simple rules over the tags, the kind a PIM team writes once.
  const warm = ['knit', 'fleece', 'corduroy', 'leather-look'];
  const season = material && warm.includes(lower(material)) ? 'Autumn / Winter'
    : sleeve && ['sleeveless', 'short', 'cap'].includes(lower(sleeve)) ? 'Spring / Summer' : 'All season';
  const smartFields: SmartField[] = [
    { id: 'season', label: 'Season', value: season, rule: 'fabric look + sleeve length' },
    { id: 'care_group', label: 'Care group', value: material && ['satin', 'lace'].includes(lower(material)) ? 'Delicate' : 'Standard', rule: 'fabric look' },
    { id: 'layering', label: 'Layering piece', value: noun === 'jacket' || (sleeve && lower(sleeve) === 'long') ? 'Yes' : 'No', rule: 'category + sleeve length' },
    { id: 'dress_code', label: 'Dress code', value: occasion && ['formal', 'party', 'workwear'].includes(lower(occasion)) ? 'Smart' : 'Casual', rule: 'occasion' },
    { id: 'search_colour', label: 'Filter colour', value: color ?? 'Unknown', rule: 'colour family' },
  ];

  return { title, description, bullets, seo, searchTags, altText, shots, faqs, faqJsonLd,
    translations, channels, pim, smartFields };
}
