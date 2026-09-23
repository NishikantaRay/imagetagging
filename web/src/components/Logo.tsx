/** The mark: a hanger hook above a detection frame with a hotspot — the
 *  product's subject and its job in one glyph. Colour comes from the accent
 *  token, so it recolours with the theme. */
export function Logo({ size = 22, withWordmark = false }: {
  size?: number;
  withWordmark?: boolean;
}) {
  const mark = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      role={withWordmark ? 'presentation' : 'img'}
      aria-label={withWordmark ? undefined : 'Hanger'}
      aria-hidden={withWordmark || undefined}
      className="shrink-0"
    >
      {/* hanger hook */}
      <path d="M14 3.2a2.4 2.4 0 1 1 2.4 2.4c-1.3 0-2.4.7-2.4 2.1v1.1"
        stroke="var(--color-accent)" strokeWidth="1.9" strokeLinecap="round" />
      {/* detection frame */}
      <rect x="3.6" y="10.6" width="20.8" height="14" rx="4"
        stroke="var(--color-accent)" strokeWidth="1.9" />
      {/* the region it found */}
      <rect x="8.4" y="14.2" width="11.2" height="7"
        stroke="var(--color-accent)" strokeWidth="1.4" strokeDasharray="2.6 2" opacity="0.65" />
      <circle cx="14" cy="17.7" r="2.2" fill="var(--color-accent)" />
    </svg>
  );

  if (!withWordmark) return mark;

  return (
    <span className="inline-flex items-center gap-2">
      {mark}
      <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Hanger</span>
    </span>
  );
}
