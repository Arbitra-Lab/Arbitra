'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { Keyboard, Menu, Search, User } from 'lucide-react';
import { NotificationBell } from '@/components/notifications';
import { Sidebar } from '@/components/user-dashboard';
import { userNavItems } from '@/data/user-nav-items';
import { ClientErrorBoundary } from '@/components/error/ClientErrorBoundary';
import { useAuth } from '@/store/authStore';
import { useTranslation } from '@/lib/i18n';
import { useShortcutStore } from '@/lib/shortcuts';

const WalletConnectButton = dynamic(
  () => import('@/components/auth/WalletConnectButton'),
  { ssr: false },
);

export default function UserDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { walletAddress, loading } = useAuth();
  const { t } = useTranslation();
  const openShortcutHelp = useShortcutStore((state) => state.openHelp);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-brand-blue-dark to-slate-900 font-sans text-white flex flex-col lg:flex-row">
      {/* Sidebar Component */}
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        navItems={userNavItems}
      />

      {/* Main Content Area */}
      <div className="flex-1 lg:ms-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 backdrop-blur-xl bg-slate-900/80 border-b border-white/10">
          <div className="h-20 px-4 sm:px-6 lg:px-8 flex items-center justify-between">
            {/* Left Section - Mobile Toggle & Title */}
            <div className="flex items-center gap-4">
              <button
                onClick={() => setIsSidebarOpen(true)}
                className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center p-2 -ms-2 text-brand-accent hover:bg-white/10 rounded-xl transition-colors"
                aria-label="Open sidebar"
              >
                <Menu size={24} />
              </button>

              <div className="hidden sm:block">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  {t('nav.userDashboard')}
                </h1>
              </div>
            </div>

            {/* Right Section - Search, Wallet, Profile */}
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="hidden md:flex relative w-64">
                <Search
                  className="absolute start-3 top-1/2 -translate-y-1/2 text-brand-accent/60"
                  size={18}
                />
                <input
                  type="text"
                  placeholder={`${t('common.search')}...`}
                  aria-label={t('common.search')}
                  data-shortcut-search=""
                  className="w-full ps-10 pe-4 py-2 bg-white/5 border border-white/10 rounded-full text-sm text-white placeholder:text-brand-accent/40 focus:outline-none focus:ring-2 focus:ring-brand-accent/50 transition-all"
                />
              </div>
              <button className="md:hidden p-2 text-brand-accent hover:bg-white/10 rounded-full transition-colors">
                <Search size={20} />
              </button>

              <button
                type="button"
                onClick={openShortcutHelp}
                title={t('shortcuts.helpTitle')}
                aria-label={t('shortcuts.helpTitle')}
                className="hidden md:flex p-2 text-brand-accent hover:bg-white/10 rounded-full transition-colors"
              >
                <Keyboard size={20} />
              </button>

              <NotificationBell
                viewAllHref="/user/notifications"
                size={20}
                className="text-brand-accent"
              />
              {walletAddress ? (
                <div className="px-4 py-2.5 rounded-lg bg-green-500/20 border border-green-500/50 backdrop-blur-sm">
                  <p className="text-sm text-green-200 font-mono">
                    {walletAddress.slice(0, 6)}...{walletAddress.slice(-6)}
                  </p>
                </div>
              ) : (
                <WalletConnectButton
                  className="px-6 py-2.5 text-sm"
                  buttonText="Connect Wallet"
                />
              )}

              <button className="flex items-center justify-center w-10 h-10 bg-white/10 text-brand-accent rounded-full hover:bg-white/20 transition-all border border-white/20">
                <User size={18} />
              </button>
            </div>
          </div>
        </header>

        <ClientErrorBoundary
          source="app/user/layout.tsx-main"
          fallbackTitle="User content failed"
          fallbackDescription="This user section encountered an issue. Retry to restore it."
        >
          <main className="flex-1 p-4 sm:p-6 lg:p-8 w-full max-w-7xl mx-auto overflow-x-hidden">
            {loading ? (
              <div className="flex items-center justify-center min-h-[40vh] text-neutral-200/80">
                <div className="flex flex-col items-center space-y-4">
                  <div className="w-10 h-10 border-4 border-brand-accent border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-neutral-200/60 font-medium">
                    Loading dashboard…
                  </p>
                </div>
              </div>
            ) : (
              children
            )}
          </main>
        </ClientErrorBoundary>
      </div>
    </div>
  );
}
