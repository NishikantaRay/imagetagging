'use client';

import { useState } from 'react';
import type { Box } from '@/lib/garments';
import type { UploadItem } from '@/lib/types';

type Variant = 'square' | 'garment' | 'zoom' | 'white_bg';

const VARIANTS: ReadonlyArray<{ id: Variant; label: string; hint: string }> = [
  { id: 'square', label: 'Square 1:1', hint: 'Centre crop for grids and marketplaces' },
  { id: 'garment', label: 'Crop to garment', hint: 'Tight crop around the detected garment' },
  { id: 'zoom', label: 'Zoom 2×', hint: 'Detail view from the garment centre' },
  { id: 'white_bg', label: 'White background', hint: 'Sample: lifts the backdrop to white; not a true cut-out' },
];

const SIZES = [1600, 800, 400] as const;

/** Source rectangle, in pixels, for each variant. */
function sourceRect(v: Variant, w: number, h: number, box: Box | null) {
  const b = box ?? { x: 0.15, y: 0.1, w: 0.7, h: 0.8 };
  if (v === 'square') {
    const s = Math.min(w, h);
    return { sx: (w - s) / 2, sy: (h - s) / 2, sw: s, sh: s };
  }
  if (v === 'garment') {
    const pad = 0.04;
    const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
    return { sx: x * w, sy: y * h, sw: Math.min(1 - x, b.w + pad * 2) * w, sh: Math.min(1 - y, b.h + pad * 2) * h };
  }
  if (v === 'zoom') {
    const cx = (b.x + b.w / 2) * w, cy = (b.y + b.h / 2) * h;
    const sw = w / 2, sh = h / 2;
    return { sx: Math.min(Math.max(0, cx - sw / 2), w - sw), sy: Math.min(Math.max(0, cy - sh / 2), h - sh), sw, sh };
  }
  return { sx: 0, sy: 0, sw: w, sh: h };
}

function loadEl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    // Saved-set images come from the API origin; a CORS load with the session
    // cookie keeps the canvas exportable. Blob URLs are same-origin anyway.
    if (!url.startsWith('blob:')) el.crossOrigin = 'use-credentials';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('decode failed'));
    el.src = url;
  });
}

async function render(item: UploadItem, v: Variant, longEdge: number, box: Box | null): Promise<Blob> {
  const el = await loadEl(item.url);
  const { sx, sy, sw, sh } = sourceRect(v, el.naturalWidth, el.naturalHeight, box);
  const scale = longEdge / Math.max(sw, sh);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  if (v === 'white_bg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'brightness(1.12) contrast(1.08)';
  }
  ctx.drawImage(el, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/png'));
}

/** Crops, zooms and resizes an image in the browser and downloads the result. */
export function ImageEditor({ item, box, baseName }: {
  item: UploadItem; box: Box | null; baseName: string;
}) {
  const [variant, setVariant] = useState<Variant>('square');
  const [size, setSize] = useState<(typeof SIZES)[number]>(800);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const make = async (downloadIt: boolean) => {
    setBusy(true);
    try {
      const blob = await render(item, variant, downloadIt ? size : 320, box);
      const url = URL.createObjectURL(blob);
      if (downloadIt) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${baseName}-${variant}-${size}.png`.replace(/[^a-z0-9._-]+/gi, '-');
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        setPreview((old) => { if (old) URL.revokeObjectURL(old); return url; });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-line-2 bg-raised/50 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {VARIANTS.map((v) => (
          <button key={v.id} type="button" title={v.hint} aria-pressed={variant === v.id}
            onClick={() => { setVariant(v.id); setPreview(null); }}
            className={`rounded-full px-2.5 py-0.5 text-[11px] transition-colors ${
              variant === v.id ? 'bg-accent text-accent-ink' : 'border border-line bg-panel text-ink-2 hover:text-ink'}`}>
            {v.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select value={size} aria-label="Output size"
          onChange={(e) => setSize(Number(e.target.value) as (typeof SIZES)[number])}
          className="rounded-lg border border-line bg-panel px-2 py-0.5 text-[11.5px]">
          {SIZES.map((s) => <option key={s} value={s}>{s}px long edge</option>)}
        </select>
        <button type="button" disabled={busy} onClick={() => void make(false)}
          className="rounded-lg border border-line bg-panel px-2.5 py-0.5 text-[11.5px] text-ink-2 hover:text-ink disabled:opacity-50">
          Preview
        </button>
        <button type="button" disabled={busy} onClick={() => void make(true)}
          className="rounded-lg bg-accent px-2.5 py-0.5 text-[11.5px] font-medium text-accent-ink hover:opacity-90 disabled:opacity-50">
          Download PNG
        </button>
      </div>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- local blob preview
        <img src={preview} alt={`${variant} preview`} className="mt-2 max-h-[180px] rounded-md border border-line bg-white" />
      ) : null}
    </div>
  );
}
