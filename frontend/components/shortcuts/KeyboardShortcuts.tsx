'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  comboHasModifier,
  eventToCombo,
  findShortcutByCombo,
  isEditableTarget,
  SHORTCUT_SAVE_EVENT,
  SHORTCUT_SEARCH_ATTR,
  useShortcutStore,
  type ShortcutDefinition,
} from '@/lib/shortcuts';
import { ShortcutsHelpOverlay } from './ShortcutsHelpOverlay';

function focusSearchInput() {
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>(`[${SHORTCUT_SEARCH_ATTR}]`),
  );
  // Prefer the page's own search box (it renders after the header search),
  // skipping any that are hidden at the current breakpoint.
  const target = inputs.reverse().find((input) => input.offsetParent !== null);
  if (!target) return;
  target.focus();
  target.select();
}

/**
 * Global keyboard shortcut handler. Mounted once in the root layout; reads
 * the user's custom bindings from the shortcut store.
 */
export function KeyboardShortcuts() {
  const router = useRouter();

  useEffect(() => {
    const run = (definition: ShortcutDefinition) => {
      const { toggleHelp, closeHelp } = useShortcutStore.getState();

      if (definition.id === 'showHelp') {
        toggleHelp();
        return;
      }

      closeHelp();
      if (definition.id === 'save') {
        window.dispatchEvent(new CustomEvent(SHORTCUT_SAVE_EVENT));
      } else if (definition.id === 'search') {
        focusSearchInput();
      } else if (definition.href) {
        router.push(definition.href);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;

      const { overrides, isRecording } = useShortcutStore.getState();
      if (isRecording) return;

      const combo = eventToCombo(event);
      if (!combo) return;

      const definition = findShortcutByCombo(combo, overrides);
      if (!definition) return;

      // While typing, only Ctrl/⌘ shortcuts fire so plain keys still type.
      if (isEditableTarget(event.target) && !comboHasModifier(combo)) return;

      event.preventDefault();
      run(definition);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [router]);

  return <ShortcutsHelpOverlay />;
}
