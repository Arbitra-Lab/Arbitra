'use client';

import { useEffect } from 'react';
import { useAuthStore } from './authStore';
import { useUIStore } from './ui-store';
import { useRealtime } from '@/lib/websocket/use-realtime';
import { registerServiceWorker } from '@/lib/offline/register-sw';
import { setupAutoSync } from '@/lib/offline/background-sync';
import { useI18nStore } from '@/lib/i18n';
import { useShortcutStore } from '@/lib/shortcuts';
import { useContactsStore } from '@/lib/contacts';

/**
 * StoreHydrator — Bootstraps client-side state on mount.
 *
 * Responsibilities:
 * 1. Hydrate auth state from localStorage.
 * 2. Track online/offline status in the UI store.
 * 3. Establish real-time WebSocket connection when authenticated.
 * 4. Register service worker for offline support.
 * 5. Setup automatic background sync.
 *
 * Place this once inside the root layout's <body>, wrapped by QueryProvider.
 */
export function StoreHydrator() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const setOnlineStatus = useUIStore((s) => s.setOnlineStatus);

  // Hydrate auth from localStorage
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Hydrate language, keyboard shortcut and contact preferences after mount
  // so the server render and the first client render match.
  useEffect(() => {
    void useI18nStore.persist.rehydrate();
    void useShortcutStore.persist.rehydrate();
    void useContactsStore.persist.rehydrate();
  }, []);

  // Track browser online/offline status
  useEffect(() => {
    const handleOnline = () => setOnlineStatus(true);
    const handleOffline = () => setOnlineStatus(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setOnlineStatus]);

  // Register service worker and setup offline support
  useEffect(() => {
    registerServiceWorker();
    const cleanup = setupAutoSync();
    return cleanup;
  }, []);

  // Bridge WebSocket events to stores and React Query caches
  useRealtime();

  return null;
}
