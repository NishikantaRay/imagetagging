'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import type { Detection, UploadItem } from '@/lib/types';

/** The photo with each detected garment boxed. Selecting a box and selecting a
 *  tab are the same action, so the two stay in sync. */
export function ImageCanvas({ item, detections, selectedId, onSelect }: {
  item: UploadItem;
  detections: readonly Detection[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <figure className="relative m-0 overflow-hidden rounded-2xl bg-raised">
      <img src={item.url} alt={item.file.name} className="block w-full" />

      {detections.map((d) => {
        const active = d.id === selectedId;
        return (
          <button
            key={d.id}
            type="button"
            onClick={() => onSelect(d.id)}
            aria-pressed={active}
            aria-label={`${d.label}, detection confidence ${d.confidence.toFixed(2)}`}
            className={`absolute rounded-xl transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active
                ? 'border-2 border-accent bg-accent/[0.06]'
                : 'border-[1.5px] border-white/75 hover:border-accent'
            }`}
            style={{
              left: `${d.box.x * 100}%`,
              top: `${d.box.y * 100}%`,
              width: `${d.box.w * 100}%`,
              height: `${d.box.h * 100}%`,
            }}
          >
            {/* Only the active box is labelled, so stacked regions never collide. */}
            {active ? (
              <span
                className={`pointer-events-none absolute whitespace-nowrap rounded-md bg-accent px-2 py-[3px] text-[10.5px] font-medium leading-none text-accent-ink ${
                  d.box.y < 0.08 ? 'left-[4px] top-[4px]' : 'left-0 top-[-3px] -translate-y-full'
                }`}
              >
                {d.label}
              </span>
            ) : null}

            <span
              aria-hidden
              className={`absolute left-1/2 top-1/2 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white transition-transform ${
                active ? 'scale-110 bg-accent' : 'bg-accent/75'
              }`}
              style={{ boxShadow: '0 1px 5px rgba(0,0,0,.3)' }}
            />
          </button>
        );
      })}

      {detections.length === 0 ? (
        <figcaption className="absolute inset-x-0 bottom-0 bg-ink/70 px-3 py-2 text-center text-[11.5px] text-panel">
          No garments detected — image excluded at the quality gate.
        </figcaption>
      ) : null}
    </figure>
  );
}
