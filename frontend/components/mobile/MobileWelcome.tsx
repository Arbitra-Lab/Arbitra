'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Gavel,
  ShieldCheck,
  Sparkles,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { SwipeContainer } from '@/components/ui/SwipeContainer';
import { useAuth, useAuthStore } from '@/store/authStore';
import { getDashboardRoute } from '@/lib/navigation/role-navigation';

// Wallet kit needs `window`; it signs the user in with their Stellar wallet.
const WalletConnectButton = dynamic(
  () => import('@/components/auth/WalletConnectButton'),
  { ssr: false },
);

export const MOBILE_WELCOME_SEEN_KEY = 'arbitra_mobile_welcome_seen';
const MOBILE_QUERY = '(max-width: 767px)';

interface WelcomeSlide {
  icon: LucideIcon;
  title: string;
  body: string;
}

const SLIDES: WelcomeSlide[] = [
  {
    icon: Sparkles,
    title: 'Welcome to Arbitra',
    body: 'Rent with confidence. Payments, agreements and disputes in one place.',
  },
  {
    icon: ShieldCheck,
    title: 'Trustless escrow',
    body: 'Deposits are held neutrally on the Stellar network — not by either party.',
  },
  {
    icon: Gavel,
    title: 'Fair arbitration',
    body: 'If something goes wrong, independent arbiters review the evidence and rule.',
  },
  {
    icon: Wallet,
    title: 'Sign up in seconds',
    body: 'Connect a Stellar wallet to create your account. No forms, no passwords.',
  },
];

function markSeen() {
  try {
    window.localStorage.setItem(MOBILE_WELCOME_SEEN_KEY, '1');
  } catch {
    // Ignore storage errors; the welcome may show again next visit.
  }
}

/**
 * First-visit welcome carousel for phones and the installed PWA. Introduces
 * Arbitra in a few short slides and ends with sign-up. It can be skipped at
 * any time and is not shown again once dismissed or to signed-in users.
 */
export default function MobileWelcome() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);
  const isLast = index === SLIDES.length - 1;

  useEffect(() => {
    if (loading || isAuthenticated) return;
    if (typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia(MOBILE_QUERY).matches) return;
    try {
      if (window.localStorage.getItem(MOBILE_WELCOME_SEEN_KEY)) return;
    } catch {
      return;
    }
    setVisible(true);
  }, [isAuthenticated, loading]);

  useEffect(() => {
    if (!visible) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [visible]);

  const dismiss = useCallback(() => {
    markSeen();
    setVisible(false);
  }, []);

  const next = useCallback(
    () => setIndex((current) => Math.min(current + 1, SLIDES.length - 1)),
    [],
  );
  const previous = useCallback(
    () => setIndex((current) => Math.max(current - 1, 0)),
    [],
  );

  // Signed up or logged in from the carousel: close it and open the dashboard.
  const handleSignedIn = useCallback(() => {
    markSeen();
    setVisible(false);
    const role = useAuthStore.getState().user?.role;
    router.push(getDashboardRoute(role ?? 'user'));
  }, [router]);

  const learnMore = () => {
    dismiss();
    router.push('/#how-it-works');
  };

  if (!visible) return null;

  const slide = SLIDES[index];
  const Icon = slide.icon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-welcome-title"
      aria-describedby="mobile-welcome-body"
      className="fixed inset-0 z-[60] flex flex-col bg-brand-gradient px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] text-white md:hidden"
    >
      <div className="flex justify-end">
        <button
          type="button"
          onClick={dismiss}
          className="min-h-11 rounded-lg px-4 text-sm font-semibold text-neutral-200/80 hover:text-white"
        >
          Skip
        </button>
      </div>

      <SwipeContainer
        onSwipeLeft={isLast ? undefined : next}
        onSwipeRight={index === 0 ? undefined : previous}
        className="flex flex-1 touch-pan-y flex-col items-center justify-center text-center"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={index}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col items-center"
          >
            <div className="mb-8 flex h-24 w-24 items-center justify-center rounded-3xl border border-brand-accent/30 bg-brand-accent/10">
              <Icon size={44} className="text-brand-accent" />
            </div>
            <h2 id="mobile-welcome-title" className="text-3xl font-bold">
              {slide.title}
            </h2>
            <p
              id="mobile-welcome-body"
              className="mt-4 max-w-xs text-lg leading-relaxed text-neutral-100/80"
            >
              {slide.body}
            </p>
          </motion.div>
        </AnimatePresence>
      </SwipeContainer>

      <div
        className="mb-6 flex justify-center gap-2"
        role="tablist"
        aria-label="Welcome slides"
      >
        {SLIDES.map((item, dot) => (
          <button
            key={item.title}
            type="button"
            role="tab"
            aria-selected={dot === index}
            aria-label={`Slide ${dot + 1} of ${SLIDES.length}: ${item.title}`}
            onClick={() => setIndex(dot)}
            className="flex h-6 items-center"
          >
            <span
              className={`block h-2 rounded-full transition-all ${
                dot === index ? 'w-6 bg-brand-accent' : 'w-2 bg-white/30'
              }`}
            />
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {isLast ? (
          <>
            <p className="text-center text-sm font-semibold text-neutral-100/80">
              Sign Up Now — connect your Stellar wallet
            </p>
            <WalletConnectButton
              className="flex w-full justify-center"
              onSuccess={handleSignedIn}
            />
            <button
              type="button"
              onClick={learnMore}
              className="min-h-12 w-full rounded-xl border border-white/20 bg-white/10 px-6 font-semibold"
            >
              Learn More
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={next}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-6 font-semibold"
            >
              Next <ArrowRight size={18} />
            </button>
            <button
              type="button"
              onClick={() => setIndex(SLIDES.length - 1)}
              className="min-h-12 w-full rounded-xl px-6 font-semibold text-brand-accent"
            >
              Sign Up Now
            </button>
          </>
        )}
      </div>
    </div>
  );
}
