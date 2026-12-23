import nextDynamic from 'next/dynamic';
import Navbar from '@/components/Navbar';
import Hero from '@/components/landing/Hero';
import MobileWelcome from '@/components/mobile/MobileWelcome';

// Next.js route-segment config: must be a literal export named `dynamic`,
// so the lazy-loading helper below is imported under a different name.
export const dynamic = 'force-dynamic';

// Only Navbar and Hero are above the fold and need to hydrate immediately.
// The remaining sections are server-rendered (ssr: true keeps their markup
// in the initial HTML for SEO and no-JS visibility) but code-split into a
// separate chunk via next/dynamic, so their client bundle and hydration are
// deferred until after the above-the-fold content is interactive (#629).
const Stats = nextDynamic(() => import('@/components/landing/Stats'), {
  ssr: true,
});
const Features = nextDynamic(() => import('@/components/landing/Features'), {
  ssr: true,
});
const HowItWorks = nextDynamic(
  () => import('@/components/landing/HowItWorks'),
  { ssr: true },
);
const ForWho = nextDynamic(() => import('@/components/landing/ForWho'), {
  ssr: true,
});
const Testimonials = nextDynamic(
  () => import('@/components/landing/Testimonials'),
  { ssr: true },
);
const CTA = nextDynamic(() => import('@/components/landing/CTA'), {
  ssr: true,
});
const Footer = nextDynamic(() => import('@/components/landing/Footer'), {
  ssr: true,
});

export default function Home() {
  return (
    <main className="min-h-screen bg-brand-gradient">
      {/* First-visit welcome carousel; only shown on phones (#587). */}
      <MobileWelcome />
      <Navbar />
      <Hero />
      <Stats />
      <Features />
      <HowItWorks />
      <ForWho />
      <Testimonials />
      <CTA />
      <Footer />
    </main>
  );
}
