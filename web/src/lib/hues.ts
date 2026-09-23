import type { OutputAttributeId } from './types';

/** Which hue an attribute family wears. Grouped by what the attribute is
 *  *about*, so the colour is information: shape, colour, surface, detail, use. */
export type Hue = 'h1' | 'h2' | 'h3' | 'h4' | 'h5';

const HUE_OF: Record<OutputAttributeId, Hue> = {
  silhouette: 'h1',
  neckline: 'h1',
  sleeve_length: 'h1',
  sleeve_style: 'h1',
  length: 'h1',
  color: 'h2',
  pattern: 'h3',
  material: 'h3',
  detailing: 'h4',
  closure: 'h4',
  occasion: 'h5',
};

export const hueFor = (id: OutputAttributeId): Hue => HUE_OF[id] ?? 'h1';

/** Tailwind classes per hue. Written out in full because Tailwind only
 *  generates classes it can see as literal strings. */
export const HUE_CHIP: Record<Hue, string> = {
  h1: 'border-h1/35 bg-h1-soft text-ink',
  h2: 'border-h2/35 bg-h2-soft text-ink',
  h3: 'border-h3/35 bg-h3-soft text-ink',
  h4: 'border-h4/35 bg-h4-soft text-ink',
  h5: 'border-h5/35 bg-h5-soft text-ink',
};

export const HUE_DOT: Record<Hue, string> = {
  h1: 'bg-h1', h2: 'bg-h2', h3: 'bg-h3', h4: 'bg-h4', h5: 'bg-h5',
};

export const HUE_TEXT: Record<Hue, string> = {
  h1: 'text-h1', h2: 'text-h2', h3: 'text-h3', h4: 'text-h4', h5: 'text-h5',
};
