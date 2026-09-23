'use client';

import { useTheme, type ThemeChoice } from './ThemeProvider';

const NEXT_LABEL: Record<ThemeChoice, string> = {
  light: 'Switch to dark theme',
  dark: 'Follow system theme',
  system: 'Switch to light theme',
};

/** Sun / moon / display, drawn inline so the control needs no icon library. */
function Icon({ choice }: { choice: ThemeChoice }) {
  const common = {
    width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.8,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (choice === 'dark') {
    return <svg {...common}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg>;
  }
  if (choice === 'light') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="2" y="4" width="20" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { choice, cycle } = useTheme();
  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={NEXT_LABEL[choice]}
      title={choice === 'system' ? 'Theme: system' : `Theme: ${choice}`}
      className={`inline-flex items-center gap-1.5 rounded border border-line px-2 py-1 text-[11.5px] text-ink-2 transition-colors hover:bg-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`}
    >
      <Icon choice={choice} />
      <span className="capitalize">{choice}</span>
    </button>
  );
}
