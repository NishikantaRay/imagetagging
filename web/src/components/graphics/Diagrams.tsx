/** Section graphics. Each draws the actual mechanism it sits beside, so the
 *  picture carries information the paragraph would otherwise have to. */

/** Coverage: how much of a catalog carries attributes today vs after tagging. */
export function CoverageGraphic() {
  const cells = Array.from({ length: 100 }, (_, i) => i);
  return (
    <figure className="m-0 flex flex-col gap-5 sm:flex-row sm:gap-8">
      {[
        { label: 'Today', filled: 31, tone: 'var(--color-h3)', note: '31 of 100 SKUs tagged' },
        { label: 'After Hanger', filled: 94, tone: 'var(--color-h2)', note: '94 of 100, from photos you already have' },
      ].map((col) => (
        <div key={col.label} className="flex-1">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-medium">{col.label}</span>
            <span className="tnum font-mono text-[11.5px] font-medium" style={{ color: col.tone }}>
              {col.filled}%
            </span>
          </div>
          <div className="grid grid-cols-[repeat(20,1fr)] gap-[3px]" aria-hidden>
            {cells.map((i) => (
              <span key={i} className="aspect-square rounded-[2px]"
                style={{
                  background: i < col.filled ? col.tone : 'var(--color-line)',
                  opacity: i < col.filled ? 1 : 0.6,
                }} />
            ))}
          </div>
          <p className="mt-2.5 text-[11.5px] text-ink-3">{col.note}</p>
        </div>
      ))}
    </figure>
  );
}

/** Merge: several views of one product resolving into a single attribute set. */
export function MergeGraphic() {
  const views = [
    { label: 'front', y: 10, gives: 'neckline' },
    { label: 'back', y: 72, gives: 'closure' },
    { label: 'detail', y: 134, gives: 'material' },
  ];
  return (
    <figure className="m-0">
      <svg viewBox="0 0 440 194" className="block h-auto w-full" role="img"
        aria-label="Three views of one product merge into a single attribute set.">
        {views.map((v, i) => (
          <g key={v.label}>
            <rect x="2" y={v.y} width="40" height="46" rx="8"
              fill="var(--color-raised)" stroke="var(--color-line)" />
            <rect x="11" y={v.y + 11} width="22" height="26" rx="4"
              fill="var(--color-h1)" opacity={0.2 + i * 0.14} />
            <text x="50" y={v.y + 20} fontSize="11" fill="var(--color-ink-2)"
              fontFamily="var(--font-sans)">{v.label}</text>
            <text x="50" y={v.y + 36} fontSize="10.5" fill="var(--color-ink-3)"
              fontFamily="var(--font-mono)">{v.gives}</text>
            <path d={`M112 ${v.y + 23} C 172 ${v.y + 23}, 192 97, 244 97`}
              fill="none" stroke="var(--color-h1)" strokeWidth="1.6"
              strokeDasharray="4 3" opacity="0.5" />
          </g>
        ))}
        <circle cx="244" cy="97" r="4.5" fill="var(--color-h1)" />

        <rect x="262" y="46" width="176" height="102" rx="14"
          fill="var(--color-panel)" stroke="var(--color-line)" />
        <text x="278" y="68" fontSize="9.5" fill="var(--color-ink-3)"
          fontFamily="var(--font-sans)" letterSpacing="0.08em">ONE PRODUCT</text>
        {[
          { y: 80, w: 58, soft: 'var(--color-h1-soft)', line: 'var(--color-h1)' },
          { y: 102, w: 72, soft: 'var(--color-h3-soft)', line: 'var(--color-h3)' },
          { y: 124, w: 50, soft: 'var(--color-h4-soft)', line: 'var(--color-h4)' },
        ].map((chip) => (
          <rect key={chip.y} x="278" y={chip.y} width={chip.w} height="17" rx="8.5"
            fill={chip.soft} stroke={chip.line} strokeOpacity="0.4" />
        ))}
      </svg>
    </figure>
  );
}

/** Confidence routing: where a value lands relative to its thresholds. */
export function RoutingGraphic() {
  const marks = [
    { x: 0.34, label: 'abstain', tone: 'var(--color-mute)' },
    { x: 0.63, label: 'review', tone: 'var(--color-warn)' },
    { x: 0.9, label: 'auto-accept', tone: 'var(--color-ok)' },
  ];
  return (
    <figure className="m-0">
      <svg viewBox="0 0 440 116" className="block h-auto w-full" role="img"
        aria-label="Confidence scale: low values abstain, middling values route to review, high values auto-accept.">
        <rect x="16" y="42" width="152" height="13" rx="6.5" fill="var(--color-mute)" opacity="0.3" />
        <rect x="168" y="42" width="140" height="13" rx="6.5" fill="var(--color-warn)" opacity="0.34" />
        <rect x="308" y="42" width="116" height="13" rx="6.5" fill="var(--color-ok)" opacity="0.36" />

        {[168, 308].map((x) => (
          <line key={x} x1={x} y1="32" x2={x} y2="65" stroke="var(--color-ink-3)"
            strokeWidth="1" strokeDasharray="3 2" />
        ))}
        <text x="168" y="25" fontSize="9.5" textAnchor="middle" fill="var(--color-ink-3)"
          fontFamily="var(--font-mono)">0.55</text>
        <text x="308" y="25" fontSize="9.5" textAnchor="middle" fill="var(--color-ink-3)"
          fontFamily="var(--font-mono)">0.88</text>

        {marks.map((m) => {
          const cx = 16 + m.x * 408;
          return (
            <g key={m.label}>
              <circle cx={cx} cy="48.5" r="6.5" fill={m.tone}
                stroke="var(--color-panel)" strokeWidth="2.5" />
              <text x={cx} y="80" fontSize="10.5" textAnchor="middle" fill={m.tone}
                fontFamily="var(--font-sans)" fontWeight="600">{m.label}</text>
            </g>
          );
        })}
        <text x="16" y="104" fontSize="10" fill="var(--color-ink-3)" fontFamily="var(--font-mono)">
          less certain
        </text>
        <text x="424" y="104" fontSize="10" textAnchor="end" fill="var(--color-ink-3)"
          fontFamily="var(--font-mono)">more certain</text>
      </svg>
    </figure>
  );
}

/** Category scoping: a field only runs where it makes sense. */
export function ScopeGraphic() {
  const rows = [
    { field: 'Neckline', on: ['Shirt', 'Dress'], off: ['Trousers', 'Shoes'] },
    { field: 'Inseam', on: ['Trousers'], off: ['Shirt', 'Dress', 'Shoes'] },
  ];
  return (
    <figure className="m-0 flex flex-col gap-2.5">
      {rows.map((r) => (
        <div key={r.field} className="flex flex-wrap items-center gap-2">
          <span className="w-[74px] shrink-0 font-mono text-[11.5px] text-ink-3">{r.field}</span>
          {r.on.map((c) => (
            <span key={c} className="rounded-full border border-h2/40 bg-h2-soft px-2.5 py-1 text-[11.5px] text-ink">
              {c}
            </span>
          ))}
          {r.off.map((c) => (
            <span key={c} className="rounded-full border border-dashed border-line px-2.5 py-1 text-[11.5px] text-ink-3 line-through">
              {c}
            </span>
          ))}
        </div>
      ))}
    </figure>
  );
}
