/** Catalog content from a tagged product: titles, copy, SEO, alt text, FAQs,
 *  shot details, translations, channel variants and PIM mapping.
 *
 *  SAMPLE output: built locally from templates and a seed, with no network
 *  call and no model. It is deterministic (the same product always gets the
 *  same text) and it follows reviewer corrections.
 *
 *  Kept in step with web/src/lib/enrich.ts, which the console uses; only the
 *  adapter for the API's response shape differs. */
import type { Correction, Product } from './types.js';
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
export interface Faq {
    q: string;
    a: string;
}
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
    seo: {
        metaTitle: string;
        metaDescription: string;
        slug: string;
        keywords: string[];
    };
    searchTags: string[];
    altText: Record<string, string>;
    shots: ShotDetails[];
    faqs: Faq[];
    faqJsonLd: string;
    /** Only the languages switched on in settings. */
    translations: Partial<Record<Lang, {
        title: string;
        tags: string[];
    }>>;
    channels: ChannelCopy[];
    pim: PimRow[];
    smartFields: SmartField[];
}
export declare const LANG_LABEL: Record<Lang, string>;
/** Words a title can be built from, in the order the reviewer sets. */
export type TitleToken = 'brand' | 'color' | 'pattern' | 'fit' | 'length' | 'material' | 'sleeve' | 'neckline' | 'noun';
export declare const TITLE_TOKEN_LABEL: Record<TitleToken, string>;
export declare const ALL_TITLE_TOKENS: readonly TitleToken[];
export interface ChannelSetting {
    enabled: boolean;
    titleLimit: number;
}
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
export declare const CHANNEL_DEFS: readonly [{
    readonly id: 'shopify';
    readonly label: 'Shopify storefront';
    readonly titleLimit: 70;
    readonly requires: string[];
}, {
    readonly id: 'amazon';
    readonly label: 'Amazon';
    readonly titleLimit: 200;
    readonly requires: readonly ["material", "closure"];
}, {
    readonly id: 'zalando';
    readonly label: 'Zalando';
    readonly titleLimit: 80;
    readonly requires: readonly ["material", "length", "pattern"];
}, {
    readonly id: 'google';
    readonly label: 'Google Merchant Center';
    readonly titleLimit: 150;
    readonly requires: readonly ["color", "pattern"];
}];
export declare const PIM_DEFAULTS: Readonly<Record<string, string>>;
export declare function defaultContentSettings(): GenerationSettings;
export interface ContentOptions {
    /** Content rules; anything left out uses `defaultContentSettings()`. */
    settings?: Partial<GenerationSettings>;
    /** Reviewer corrections, e.g. `(await hanger.getSet(id)).corrections`. */
    corrections?: readonly Correction[];
}
/** Sample content for one product from a `tag()`, `getJob()` or `getSet()` response. */
export declare function generateContent(product: Product, options?: ContentOptions): ProductContent;
