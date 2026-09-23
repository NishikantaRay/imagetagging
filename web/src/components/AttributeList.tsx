'use client';

/* eslint-disable @next/next/no-img-element -- blob: object URLs can't use next/image */
import { EditableChip, type Correction } from './EditableChip';
import { attributeLabel } from '@/lib/taxonomy';
import type { AggregatedAttribute, UploadItem } from '@/lib/types';

/** Corrections keyed by `${garmentId}:${attribute}`. Held by the panel so they
 *  survive switching garments and products. */
export type Corrections = Record<string, Correction>;

export function AttributeList({
  garmentId, attributes, images, showDetails, corrections, onCorrect, onFocusImage,
}: {
  garmentId: string;
  attributes: readonly AggregatedAttribute[];
  images: readonly UploadItem[];
  showDetails: boolean;
  corrections: Corrections;
  onCorrect: (key: string, c: Correction) => void;
  onFocusImage: (imageId: string) => void;
}) {
  if (attributes.length === 0) {
    return <p className="py-8 text-[13.5px] text-ink-3">No attributes returned for this garment.</p>;
  }

  return (
    <dl className="flex flex-col">
      {attributes.map((attr) => {
        const key = `${garmentId}:${attr.attribute}`;
        const fix = corrections[key];
        const rejected = fix?.value === null;
        const flagged = attr.status === 'abstain' || attr.confidence < 0.8;
        const evidence = images.find((i) => i.id === attr.evidenceImageId);

        return (
          <div key={attr.attribute}
            className="grid grid-cols-[minmax(104px,36%)_1fr] items-center gap-x-5 py-2">
            <dt className="text-[13px] leading-snug text-ink-3">
              {attributeLabel(attr.attribute)}
            </dt>
            <dd className="flex flex-wrap items-center gap-2">
              {rejected ? (
                <button
                  type="button"
                  onClick={() => onCorrect(key, { value: '', display: '' })}
                  className="inline-flex items-center gap-2 rounded-full border border-dashed border-line px-3.5 py-[6px] text-[13px] leading-none text-ink-3 transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <s>{attr.kind === 'multi' ? attr.values.map((v) => v.display).join(', ') : attr.display}</s>
                  <span className="text-[10.5px]">rejected · undo</span>
                </button>
              ) : attr.kind === 'multi' ? (
                attr.values.map((v) => (
                  <EditableChip
                    key={v.value} attribute={attr.attribute}
                    label={fix?.display || v.display}
                    flagged={flagged} confidence={attr.confidence}
                    showDetails={showDetails} corrected={Boolean(fix?.display)}
                    onCorrect={(c) => onCorrect(key, c)}
                  />
                ))
              ) : (
                <>
                  <EditableChip
                    attribute={attr.attribute}
                    label={fix?.display || attr.display}
                    hex={attr.hex}
                    flagged={flagged} confidence={attr.confidence}
                    showDetails={showDetails} corrected={Boolean(fix?.display)}
                    onCorrect={(c) => onCorrect(key, c)}
                  />
                  {attr.secondary && !fix?.display ? (
                    <EditableChip
                      attribute={attr.attribute} label={attr.secondary.display}
                      hex={attr.secondary.hex} flagged={flagged}
                      confidence={attr.confidence} showDetails={showDetails}
                      corrected={false} onCorrect={(c) => onCorrect(key, c)}
                    />
                  ) : null}
                </>
              )}

              {showDetails ? (
                <span className="ml-1 inline-flex items-center gap-1.5 text-[11px] text-ink-3">
                  {evidence ? (
                    <button
                      type="button" onClick={() => onFocusImage(evidence.id)}
                      title={`Best evidence: ${evidence.file.name}`}
                      className="inline-flex items-center rounded px-1 py-0.5 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                    >
                      <img src={evidence.url} alt="" className="h-4 w-3 rounded-[2px] object-cover" />
                    </button>
                  ) : null}
                  <span className="tnum font-mono">
                    {attr.candidates} image{attr.candidates > 1 ? 's' : ''}
                  </span>
                  {attr.conflict ? <span className="text-warn">· vs {attr.conflict.with}</span> : null}
                </span>
              ) : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
