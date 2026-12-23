'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// ─── Definitions ─────────────────────────────────────────────────────────────

export type ShortcutId =
  | 'newAgreement'
  | 'save'
  | 'search'
  | 'showHelp'
  | 'goDashboard'
  | 'goAgreements'
  | 'goTransactions'
  | 'goDisputes'
  | 'goSettings';

export type ShortcutCategory = 'general' | 'navigation';

export interface ShortcutDefinition {
  id: ShortcutId;
  category: ShortcutCategory;
  /** Default key combination, e.g. `Mod+N` (Mod = Ctrl, or ⌘ on macOS). */
  defaultCombo: string;
  /** Route opened by navigation shortcuts. */
  href?: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'newAgreement',
    category: 'general',
    defaultCombo: 'Mod+N',
    href: '/user/escrow/new',
  },
  { id: 'save', category: 'general', defaultCombo: 'Mod+S' },
  { id: 'search', category: 'general', defaultCombo: 'Mod+K' },
  { id: 'showHelp', category: 'general', defaultCombo: '?' },
  {
    id: 'goDashboard',
    category: 'navigation',
    defaultCombo: 'Alt+D',
    href: '/user',
  },
  {
    id: 'goAgreements',
    category: 'navigation',
    defaultCombo: 'Alt+A',
    href: '/user/contracts',
  },
  {
    id: 'goTransactions',
    category: 'navigation',
    defaultCombo: 'Alt+T',
    href: '/user/transactions',
  },
  {
    id: 'goDisputes',
    category: 'navigation',
    defaultCombo: 'Alt+I',
    href: '/user/disputes',
  },
  {
    id: 'goSettings',
    category: 'navigation',
    defaultCombo: 'Alt+S',
    href: '/settings',
  },
];

export const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  'general',
  'navigation',
];

/** Window event fired by the "save" shortcut; forms listen for it. */
export const SHORTCUT_SAVE_EVENT = 'arbitra:shortcut-save';

/** Inputs marked with this attribute receive focus from the search shortcut. */
export const SHORTCUT_SEARCH_ATTR = 'data-shortcut-search';

// ─── Key combinations ────────────────────────────────────────────────────────

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph']);

/** Splits `Mod++` into `['Mod', '+']` while keeping a literal `+` key. */
export function splitCombo(combo: string): string[] {
  return combo.split(/\+(?=.)/);
}

/**
 * Normalises a keyboard event into a combo string such as `Mod+S`, `Alt+D`
 * or `?`. Letters and digits come from `event.code`, so layouts and the
 * macOS Option key (which changes `event.key`) still match. Returns `null`
 * for a lone modifier key.
 */
export function eventToCombo(
  event: Pick<
    KeyboardEvent,
    'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
  >,
): string | null {
  if (!event.key || MODIFIER_KEYS.has(event.key)) return null;

  let key: string;
  let printableSymbol = false;
  if (event.code?.startsWith('Key')) {
    key = event.code.slice(3).toUpperCase();
  } else if (event.code?.startsWith('Digit')) {
    key = event.code.slice(5);
  } else if (event.key.length === 1) {
    // Symbols such as "?" already include Shift, so Shift is not recorded.
    key = event.key === ' ' ? 'Space' : event.key;
    printableSymbol = event.key !== ' ';
  } else {
    key = event.key;
  }

  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Mod');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey && !printableSymbol) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function comboHasModifier(combo: string): boolean {
  return splitCombo(combo).includes('Mod');
}

/** Human-readable key labels for a combo, ready for `<kbd>` elements. */
export function formatCombo(combo: string, isMac: boolean): string[] {
  return splitCombo(combo).map((part) => {
    if (part === 'Mod') return isMac ? '⌘' : 'Ctrl';
    if (part === 'Alt') return isMac ? '⌥' : 'Alt';
    if (part === 'Shift') return isMac ? '⇧' : 'Shift';
    if (part === 'Escape') return 'Esc';
    return part;
  });
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== 'string') {
    return false;
  }
  const element = target as HTMLElement;
  const tag = element.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    element.isContentEditable
  );
}

// ─── Store ───────────────────────────────────────────────────────────────────

type ShortcutOverrides = Partial<Record<ShortcutId, string>>;

interface ShortcutState {
  /** Custom bindings chosen in settings; missing ids use the default. */
  overrides: ShortcutOverrides;
  helpOpen: boolean;
  /** True while the settings panel is capturing a new combination. */
  isRecording: boolean;
}

interface ShortcutActions {
  setBinding: (id: ShortcutId, combo: string) => void;
  resetBinding: (id: ShortcutId) => void;
  resetAll: () => void;
  openHelp: () => void;
  closeHelp: () => void;
  toggleHelp: () => void;
  setRecording: (isRecording: boolean) => void;
}

export const useShortcutStore = create<ShortcutState & ShortcutActions>()(
  persist(
    (set) => ({
      overrides: {},
      helpOpen: false,
      isRecording: false,
      setBinding: (id, combo) =>
        set((state) => {
          const definition = SHORTCUT_DEFINITIONS.find((d) => d.id === id);
          const overrides = { ...state.overrides };
          if (definition?.defaultCombo === combo) delete overrides[id];
          else overrides[id] = combo;
          return { overrides };
        }),
      resetBinding: (id) =>
        set((state) => {
          const overrides = { ...state.overrides };
          delete overrides[id];
          return { overrides };
        }),
      resetAll: () => set({ overrides: {} }),
      openHelp: () => set({ helpOpen: true }),
      closeHelp: () => set({ helpOpen: false }),
      toggleHelp: () => set((state) => ({ helpOpen: !state.helpOpen })),
      setRecording: (isRecording) => set({ isRecording }),
    }),
    {
      name: 'arbitra-shortcuts',
      partialize: (state) => ({ overrides: state.overrides }),
      // Rehydrated after mount by StoreHydrator to avoid hydration mismatch.
      skipHydration: true,
    },
  ),
);

export function getBinding(
  id: ShortcutId,
  overrides: ShortcutOverrides,
): string {
  return (
    overrides[id] ??
    SHORTCUT_DEFINITIONS.find((definition) => definition.id === id)
      ?.defaultCombo ??
    ''
  );
}

/** The shortcut bound to `combo`, ignoring `exceptId` (for conflict checks). */
export function findShortcutByCombo(
  combo: string,
  overrides: ShortcutOverrides,
  exceptId?: ShortcutId,
): ShortcutDefinition | undefined {
  return SHORTCUT_DEFINITIONS.find(
    (definition) =>
      definition.id !== exceptId &&
      getBinding(definition.id, overrides) === combo,
  );
}

// ─── Hooks ───────────────────────────────────────────────────────────────────

const subscribeNoop = () => () => {};

/** Whether to show macOS key symbols; false during server rendering. */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent),
    () => false,
  );
}

/**
 * Runs `handler` when the user presses the save shortcut (Ctrl/⌘+S by
 * default) while the calling component is mounted.
 */
export function useSaveShortcut(handler: () => void) {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    const listener = () => handlerRef.current();
    window.addEventListener(SHORTCUT_SAVE_EVENT, listener);
    return () => window.removeEventListener(SHORTCUT_SAVE_EVENT, listener);
  }, []);
}
