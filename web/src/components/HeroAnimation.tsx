'use client';

/** The hero performs the product: a garment is shown, a scan sweeps it,
 *  detection boxes settle, then attributes resolve. Declarative CSS/SVG so it
 *  needs no JS and collapses to its finished state under reduced motion. */
export function HeroAnimation() {
  return (
    <figure className="relative m-0">
      {/* soft field behind the card, so the panel has something to sit on */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden opacity-70">
        <div className="absolute left-[6%] top-[4%] h-36 w-36 rounded-full bg-h1 opacity-[0.15] blur-3xl" />
        <div className="absolute bottom-[4%] right-[8%] h-40 w-40 rounded-full bg-h2 opacity-[0.13] blur-3xl" />
        <div className="absolute right-[34%] top-[38%] h-28 w-28 rounded-full bg-h4 opacity-[0.09] blur-3xl" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_18px_50px_-24px_rgba(20,18,40,0.28)]">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <span className="h-2 w-2 rounded-full bg-h2" />
          <span className="font-mono text-[11px] text-ink-3">AW24-1042 · 3 images</span>
          <span className="ml-auto rounded-full bg-ok-soft px-2 py-0.5 text-[10.5px] font-medium text-ok">
            94% auto-accepted
          </span>
        </div>

        <svg viewBox="0 0 520 320" className="block h-auto w-full" role="img"
          aria-label="A product photo being analysed: garment regions are detected and attributes appear.">
          <defs>
            <linearGradient id="hg-shirt" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-h1)" stopOpacity="0.30" />
              <stop offset="100%" stopColor="var(--color-h1)" stopOpacity="0.16" />
            </linearGradient>
            <linearGradient id="hg-trouser" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-h5)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="var(--color-h5)" stopOpacity="0.10" />
            </linearGradient>
            <linearGradient id="hg-sweep" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-h1)" stopOpacity="0" />
              <stop offset="50%" stopColor="var(--color-h1)" stopOpacity="0.5" />
              <stop offset="100%" stopColor="var(--color-h1)" stopOpacity="0" />
            </linearGradient>
            <clipPath id="hg-clip">
              <rect x="18" y="16" width="196" height="288" rx="14" />
            </clipPath>
          </defs>

          {/* the photo */}
          <rect x="18" y="16" width="196" height="288" rx="14" fill="var(--color-raised)" />
          <g clipPath="url(#hg-clip)">
            {/* head + neck */}
            <circle cx="116" cy="62" r="21" fill="var(--color-ink-3)" opacity="0.3" />
            <rect x="108" y="80" width="16" height="12" fill="var(--color-ink-3)" opacity="0.24" />
            {/* shirt: shoulders, body, sleeves */}
            <path d="M78 96 L116 88 L154 96 L164 132 L148 138 L148 196 L84 196 L84 138 L68 132 Z"
              fill="url(#hg-shirt)" stroke="var(--color-h1)" strokeOpacity="0.4" strokeWidth="1.2" />
            <path d="M104 90 L116 102 L128 90" fill="none" stroke="var(--color-h1)"
              strokeOpacity="0.5" strokeWidth="1.6" strokeLinejoin="round" />
            <line x1="116" y1="102" x2="116" y2="196" stroke="var(--color-h1)"
              strokeOpacity="0.28" strokeWidth="1.1" />
            {/* trousers */}
            <path d="M86 198 H146 L142 292 H122 L116 224 L110 292 H90 Z"
              fill="url(#hg-trouser)" stroke="var(--color-h5)" strokeOpacity="0.36" strokeWidth="1.2" />
            {/* scan sweep */}
            <rect x="18" width="196" height="46" fill="url(#hg-sweep)" className="hg-sweep" />
          </g>

          {/* detection boxes */}
          <g className="hg-box hg-box-1">
            <rect x="66" y="86" width="100" height="114" rx="10"
              fill="var(--color-h1)" fillOpacity="0.06"
              stroke="var(--color-h1)" strokeWidth="2" />
            <rect x="66" y="68" width="40" height="16" rx="5" fill="var(--color-h1)" />
            <text x="86" y="79.5" textAnchor="middle" fontSize="10" fontWeight="600"
              fill="#fff" fontFamily="var(--font-sans)">Shirt</text>
            <circle cx="116" cy="143" r="7" fill="var(--color-h1)" stroke="#fff"
              strokeWidth="2.5" className="hg-dot" />
          </g>
          <g className="hg-box hg-box-2">
            <rect x="82" y="200" width="70" height="98" rx="10"
              fill="var(--color-h5)" fillOpacity="0.05"
              stroke="var(--color-h5)" strokeWidth="1.6" strokeOpacity="0.8" />
            <rect x="84" y="204" width="56" height="16" rx="5" fill="var(--color-panel)"
              stroke="var(--color-line)" />
            <text x="112" y="215.5" textAnchor="middle" fontSize="10" fontWeight="600"
              fill="var(--color-ink)" fontFamily="var(--font-sans)">Trousers</text>
            <circle cx="116" cy="256" r="6" fill="var(--color-h5)" fillOpacity="0.85"
              stroke="#fff" strokeWidth="2.5" className="hg-dot hg-dot-2" />
          </g>

          {/* garment tabs */}
          <g className="hg-row" style={{ animationDelay: '0.85s' }} fontFamily="var(--font-sans)">
            <rect x="244" y="18" width="54" height="24" rx="12" fill="var(--color-h1)" />
            <text x="271" y="34" textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff">Shirt</text>
            <rect x="304" y="18" width="68" height="24" rx="12" fill="var(--color-panel)"
              stroke="var(--color-line)" />
            <text x="338" y="34" textAnchor="middle" fontSize="11" fill="var(--color-ink-2)">Trousers</text>
          </g>

          {/* resolved attributes, each in its family hue */}
          <g fontFamily="var(--font-sans)">
            {[
              { y: 62,  label: 'Neckline',  value: 'Collared', w: 62, hue: 'h1' },
              { y: 104, label: 'Sleeve',    value: 'Long',     w: 44, hue: 'h1' },
              { y: 146, label: 'Colour',    value: 'Ecru',     w: 54, hue: 'h2', swatch: '#e7e2d6' },
              { y: 188, label: 'Pattern',   value: 'Solid',    w: 46, hue: 'h3' },
              { y: 230, label: 'Material',  value: 'Linen',    w: 48, hue: 'h3' },
              { y: 272, label: 'Occasion',  value: 'Casual',   w: 54, hue: 'h5' },
            ].map((row, i) => (
              <g key={row.label} className="hg-row" style={{ animationDelay: `${1.05 + i * 0.15}s` }}>
                <text x="244" y={row.y + 13} fontSize="11" fill="var(--color-ink-3)">{row.label}</text>
                <rect x="352" y={row.y} width={row.w + (row.swatch ? 16 : 0)} height="23" rx="11.5"
                  fill={`var(--color-${row.hue}-soft)`}
                  stroke={`var(--color-${row.hue})`} strokeOpacity="0.4" />
                {row.swatch ? (
                  <rect x="362" y={row.y + 7.5} width="8" height="8" rx="2" fill={row.swatch}
                    stroke="var(--color-line)" />
                ) : null}
                <text x={row.swatch ? 376 : 364} y={row.y + 16} fontSize="11"
                  fill="var(--color-ink)" fontWeight="500">{row.value}</text>
              </g>
            ))}
          </g>
        </svg>
      </div>

      <style>{`
        .hg-sweep { animation: hg-scan 5s cubic-bezier(.4,0,.2,1) infinite; }
        @keyframes hg-scan {
          0%   { transform: translateY(16px); opacity: 0; }
          8%   { opacity: 1; }
          46%  { transform: translateY(282px); opacity: 1; }
          56%  { transform: translateY(282px); opacity: 0; }
          100% { transform: translateY(16px); opacity: 0; }
        }
        .hg-box { opacity: 0; animation: hg-pop .5s cubic-bezier(.2,.9,.3,1.2) forwards; }
        .hg-box-1 { animation-delay: .5s; }
        .hg-box-2 { animation-delay: .75s; }
        @keyframes hg-pop {
          from { opacity: 0; transform: scale(.97); transform-origin: 116px 190px; }
          to   { opacity: 1; transform: scale(1); }
        }
        .hg-dot { animation: hg-pulse 2.8s ease-in-out 1.2s infinite; transform-origin: 116px 143px; }
        .hg-dot-2 { transform-origin: 116px 256px; animation-delay: 1.7s; }
        @keyframes hg-pulse {
          0%, 72%, 100% { transform: scale(1); }
          82%           { transform: scale(1.28); }
        }
        .hg-row { opacity: 0; animation: hg-rise .45s cubic-bezier(.2,.8,.3,1) forwards; }
        @keyframes hg-rise {
          from { opacity: 0; transform: translateX(12px); }
          to   { opacity: 1; transform: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .hg-sweep { display: none; }
          .hg-box, .hg-row { opacity: 1; animation: none; }
          .hg-dot { animation: none; }
        }
      `}</style>
    </figure>
  );
}
