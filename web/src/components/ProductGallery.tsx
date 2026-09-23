'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { ImageCanvas } from './ImageCanvas';
import { QUALITY_FLAG_LABELS } from '@/lib/taxonomy';
import type { Detection, ImageResult, UploadItem } from '@/lib/types';

/** The product's photos: one shown large with its detections boxed, the rest
 *  as a strip. Each thumbnail reports whether it contributed evidence. */
export function ProductGallery({
  items, perImage, detections, activeId, selectedGarment, onPickImage, onSelectDetection,
}: {
  items: readonly UploadItem[];
  perImage: readonly ImageResult[];
  detections: readonly Detection[];
  activeId: string | null;
  /** Category of the garment currently selected, so its box can be highlighted. */
  selectedGarment: string | null;
  onPickImage: (id: string) => void;
  onSelectDetection: (id: string) => void;
}) {
  const active = items.find((i) => i.id === activeId) ?? items[0] ?? null;
  if (!active) return null;

  const activeResult = perImage.find((p) => p.imageId === active.id) ?? null;
  const here = detections.filter((d) => d.imageId === active.id);
  const selectedHere = here.find((d) => d.category === selectedGarment) ?? null;

  return (
    <div className="flex flex-col gap-2.5">
      <ImageCanvas
        item={active}
        detections={here}
        selectedId={selectedHere?.id ?? null}
        onSelect={onSelectDetection}
      />

      {activeResult && activeResult.qualityFlags.length > 0 ? (
        <p className="rounded-xl border border-danger/35 bg-danger-soft px-3.5 py-2.5 text-[12px] text-danger">
          {activeResult.qualityFlags.map((f) => QUALITY_FLAG_LABELS[f]).join(' · ')} — excluded from
          the merge.
        </p>
      ) : null}

      {items.length > 1 ? (
        <ul className="flex flex-wrap gap-2">
          {items.map((it) => {
            const res = perImage.find((p) => p.imageId === it.id);
            const gated = (res?.qualityFlags.length ?? 0) > 0;
            const n = detections.filter((d) => d.imageId === it.id).length;
            const isActive = it.id === active.id;
            // Does this image carry evidence for the selected garment?
            const supports = selectedGarment
              ? detections.some((d) => d.imageId === it.id && d.category === selectedGarment)
              : false;
            return (
              <li key={it.id}>
                <button
                  type="button"
                  onClick={() => onPickImage(it.id)}
                  aria-pressed={isActive}
                  title={gated ? 'Excluded at the quality gate' : `${n} garment${n === 1 ? '' : 's'} detected`}
                  className={`relative block overflow-hidden rounded-xl border-2 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    isActive
                      ? 'border-accent'
                      : supports
                        ? 'border-accent/35 hover:border-accent'
                        : 'border-transparent hover:border-accent/50'
                  }`}
                >
                  <img
                    src={it.url}
                    alt={it.file.name}
                    className={`block h-[68px] w-[51px] object-cover transition-opacity ${
                      gated ? 'opacity-35 grayscale' : supports || !selectedGarment ? '' : 'opacity-60'
                    }`}
                  />
                  <span className={`absolute bottom-0 right-0 rounded-tl px-1 py-px font-mono text-[9.5px] leading-tight ${
                    gated ? 'bg-danger text-panel' : n > 0 ? 'bg-accent text-accent-ink' : 'bg-ink/70 text-panel'
                  }`}>
                    {gated ? '—' : n}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
