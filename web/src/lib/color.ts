/** Real color extraction: sample pixels, convert to Lab, bin to a color family
 *  (FEATURES.md §2.2). This is the one genuinely-computed attribute in the demo. */

export type RGB = readonly [number, number, number];

interface ColorFamily { readonly id: string; readonly label: string; readonly lab: RGB }

const FAMILIES: readonly ColorFamily[] = [
  { id:'black',  label:'Black',  lab:[16,0,0] },    { id:'white',  label:'White',  lab:[96,0,0] },
  { id:'grey',   label:'Grey',   lab:[60,0,0] },    { id:'beige',  label:'Beige',  lab:[82,3,14] },
  { id:'brown',  label:'Brown',  lab:[40,14,22] },  { id:'red',    label:'Red',    lab:[52,68,52] },
  { id:'pink',   label:'Pink',   lab:[74,32,6] },   { id:'orange', label:'Orange', lab:[64,38,58] },
  { id:'yellow', label:'Yellow', lab:[88,-5,80] },  { id:'green',  label:'Green',  lab:[52,-46,38] },
  { id:'teal',   label:'Teal',   lab:[58,-30,-6] }, { id:'blue',   label:'Blue',   lab:[42,12,-48] },
  { id:'navy',   label:'Navy',   lab:[24,10,-32] }, { id:'purple', label:'Purple', lab:[42,42,-38] },
];

export function srgbToLab([r, g, b]: RGB): RGB {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export interface FamilyMatch {
  readonly family: ColorFamily;
  readonly runnerUp: ColorFamily | null;
  readonly confidence: number;
}

/** Nearest family in Lab; confidence reflects separation from the runner-up. */
export function binToFamily(rgb: RGB): FamilyMatch {
  const lab = srgbToLab(rgb);
  let best: ColorFamily | null = null, bestD = Infinity;
  let second: ColorFamily | null = null, secondD = Infinity;
  for (const fam of FAMILIES) {
    const d = Math.hypot(lab[0] - fam.lab[0], lab[1] - fam.lab[1], lab[2] - fam.lab[2]);
    if (d < bestD) { secondD = bestD; second = best; bestD = d; best = fam; }
    else if (d < secondD) { secondD = d; second = fam; }
  }
  const margin = Math.min(1, (secondD - bestD) / 18);
  return { family: best!, runnerUp: second, confidence: 0.70 + margin * 0.29 };
}

export const toHex = ([r, g, b]: RGB): string =>
  '#' + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');

export interface ExtractedColors {
  readonly dominant: { readonly rgb: RGB; readonly share: number };
  readonly secondary: { readonly rgb: RGB; readonly share: number } | null;
}

/** Quantize a rectangular region and return its two most common colors.
 *  `region` is normalized (0–1) over the image; it defaults to a center crop,
 *  which drops the edges that are usually background. */
export function extractColorsInBox(
  img: HTMLImageElement,
  region?: { x: number; y: number; w: number; h: number },
): ExtractedColors | null {
  const W = 96;
  const H = Math.max(1, Math.round((96 * img.naturalHeight) / img.naturalWidth) || 96);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, W, H);

  let data: Uint8ClampedArray;
  try { data = ctx.getImageData(0, 0, W, H).data; }
  catch { return null; } // tainted canvas — not expected for object URLs

  // Inset the region slightly so box edges don't drag in the background.
  const r = region ?? { x: 0.22, y: 0.15, w: 0.56, h: 0.70 };
  const inset = 0.12;
  const x0 = Math.max(0, Math.floor((r.x + r.w * inset) * W));
  const x1 = Math.min(W, Math.ceil((r.x + r.w * (1 - inset)) * W));
  const y0 = Math.max(0, Math.floor((r.y + r.h * inset) * H));
  const y1 = Math.min(H, Math.ceil((r.y + r.h * (1 - inset)) * H));
  if (x1 <= x0 || y1 <= y0) return null;

  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      if (data[i + 3] < 128) continue;
      const cr = data[i], cg = data[i + 1], cb = data[i + 2];
      const key = `${cr >> 4},${cg >> 4},${cb >> 4}`;
      const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += cr; e.g += cg; e.b += cb;
      buckets.set(key, e);
    }
  }
  if (buckets.size === 0) return null;

  const sorted = [...buckets.values()].sort((a, b) => b.n - a.n);
  const total = sorted.reduce((s, e) => s + e.n, 0);
  const avg = (e: { n: number; r: number; g: number; b: number }): RGB =>
    [e.r / e.n, e.g / e.n, e.b / e.n];
  const second = sorted[1];
  return {
    dominant: { rgb: avg(sorted[0]), share: sorted[0].n / total },
    secondary: second && second.n / total > 0.12
      ? { rgb: avg(second), share: second.n / total } : null,
  };
}

/** Whole-garment sampling used by the multi-image aggregation path. */
export function extractColors(img: HTMLImageElement): ExtractedColors | null {
  return extractColorsInBox(img);
}
