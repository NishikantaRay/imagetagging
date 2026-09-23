'use client';

import { useRouter } from 'next/navigation';
import { setStoredMode } from '@/lib/useMode';

/** The two ways in. Demo runs locally with no key; Real calls a provider with
 *  the user's own credentials. Choosing here sets the console's mode. */
export function EntryCards() {
  const router = useRouter();

  const go = (mode: 'demo' | 'real') => {
    setStoredMode(mode);
    router.push('/app');
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Card
        title="Try the demo"
        badge="No key"
        body="Runs in your browser with a deterministic engine. Nothing is sent anywhere."
        cta="Start tagging"
        onClick={() => go('demo')}
        primary
      />
      <Card
        title="Use your own AI"
        badge="Your key"
        body="Connect Claude, GPT or Gemini and tag real photos with a real model."
        cta="Connect a provider"
        onClick={() => go('real')}
      />
    </div>
  );
}

function Card({ title, badge, body, cta, onClick, primary }: {
  title: string; badge: string; body: string; cta: string;
  onClick: () => void; primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex flex-col items-start gap-2 rounded-2xl border p-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        primary
          ? 'border-accent bg-accent-soft hover:bg-accent-soft/70'
          : 'border-line bg-panel hover:border-accent'
      }`}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h3>
        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
          primary ? 'bg-accent text-accent-ink' : 'bg-raised text-ink-3'
        }`}>
          {badge}
        </span>
      </div>
      <p className="text-[12.5px] leading-relaxed text-ink-2">{body}</p>
      <span className={`mt-1 text-[13px] font-medium ${primary ? 'text-accent' : 'text-ink'}`}>
        {cta}
        <span aria-hidden className="ml-1 inline-block transition-transform group-hover:translate-x-0.5">→</span>
      </span>
    </button>
  );
}
