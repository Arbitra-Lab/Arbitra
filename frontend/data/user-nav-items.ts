import { navItems } from '@/types/sidebar-items';
import {
  Home,
  Wallet,
  FileText,
  Receipt,
  Flag,
  ShieldCheck,
  Bell,
  User,
  MessageSquare,
  BarChart3,
} from 'lucide-react';

export const userNavItems: navItems[] = [
  {
    name: 'Overview',
    translationKey: 'nav.overview',
    href: '/user',
    icon: Home,
  },
  {
    name: 'Wallet',
    translationKey: 'nav.wallet',
    href: '/user/wallet',
    icon: Wallet,
  },
  {
    name: 'Agreements',
    translationKey: 'nav.agreements',
    href: '/user/contracts',
    icon: FileText,
  },
  {
    name: 'Transactions',
    translationKey: 'nav.transactions',
    href: '/user/transactions',
    icon: Receipt,
  },
  {
    name: 'Disputes',
    translationKey: 'nav.disputes',
    href: '/user/disputes',
    icon: Flag,
  },
  {
    name: 'Messages',
    translationKey: 'nav.messages',
    href: '/user/messages',
    icon: MessageSquare,
  },
  {
    name: 'Notifications',
    translationKey: 'nav.notifications',
    href: '/user/notifications',
    icon: Bell,
  },
  {
    name: 'Analytics',
    translationKey: 'nav.analytics',
    href: '/user/analytics',
    icon: BarChart3,
  },
  {
    name: 'Security',
    translationKey: 'nav.security',
    href: '/user/security',
    icon: ShieldCheck,
  },
  {
    name: 'Profile',
    translationKey: 'nav.profile',
    href: '/user/profile',
    icon: User,
  },
];
