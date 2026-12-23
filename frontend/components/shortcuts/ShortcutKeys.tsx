'use client';

import { formatCombo, useIsMac } from '@/lib/shortcuts';

interface ShortcutKeysProps {
  combo: string;
  className?: string;
}

/** Renders a key combination as a row of `<kbd>` keys. */
export function ShortcutKeys({ combo, className = '' }: ShortcutKeysProps) {
  const isMac = useIsMac();
  const keys = formatCombo(combo, isMac);

  return (
    <span
      dir="ltr"
      className={`inline-flex items-center gap-1 ${className}`}
      aria-label={keys.join(' + ')}
    >
      {keys.map((key, index) => (
        <kbd
          key={`${key}-${index}`}
          className="min-w-[1.75rem] rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-center font-mono text-xs font-semibold text-white shadow-sm"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
