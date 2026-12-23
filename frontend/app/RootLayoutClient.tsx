'use client';

import { QueryProvider } from '@/lib/query/provider';
import { StoreHydrator } from '@/store/StoreHydrator';
import ErrorMonitoringProvider from '@/components/error/ErrorMonitoringProvider';
import NetworkStatusBanner from '@/components/error/NetworkStatusBanner';
import { ErrorProvider } from '@/components/error/ErrorProvider';
import PwaController from '@/components/pwa/PwaController';
import { ModalProvider } from '@/contexts/ModalContext';
import { ModalManager } from '@/components/modals';
import { OfflineIndicator } from '@/components/offline';
import { ToastProvider } from '@/components/ui';
import { RouteAnnouncer } from '@/components/accessibility/RouteAnnouncer';
import { LocaleSync } from '@/components/i18n';
import { KeyboardShortcuts } from '@/components/shortcuts';
import { SupportChatWidget } from '@/components/support/SupportChatWidget';
import { ReferralClickTracker } from '@/components/referrals/ReferralClickTracker';

export function RootLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <ModalProvider>
        <ErrorProvider>
          <StoreHydrator />
          <ErrorMonitoringProvider />
          <PwaController />
          <NetworkStatusBanner />
          <RouteAnnouncer />
          <LocaleSync />
          <ReferralClickTracker />

          {/* Main content (a11y target) */}
          <div id="main-content" tabIndex={-1}>
            {children}
          </div>

          <ModalManager />
          <OfflineIndicator />
          <KeyboardShortcuts />
          <SupportChatWidget />
          <ToastProvider />
        </ErrorProvider>
      </ModalProvider>
    </QueryProvider>
  );
}
