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
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  ReceiptText,
} from 'lucide-react';

export const userNavItems: navItems[] = [
  {
    name: 'Overview',
    href: '/user',
    icon: Home,
  },
  {
    name: 'Wallet',
    href: '/user/wallet',
    icon: Wallet,
  },
  {
    name: 'Agreements',
    href: '/user/contracts',
    icon: FileText,
  },
  {
    name: 'Availability',
    href: '/user/availability',
    icon: CalendarDays,
  },
  {
    name: 'Inspections',
    href: '/user/inspections',
    icon: ClipboardCheck,
    name: 'Applications',
    href: '/user/applications',
    icon: ClipboardList,
  },
  {
    name: 'Transactions',
    href: '/user/transactions',
    icon: Receipt,
  },
  {
    name: 'Expenses',
    href: '/user/expenses',
    icon: ReceiptText,
  },
  {
    name: 'Disputes',
    href: '/user/disputes',
    icon: Flag,
  },
  {
    name: 'Messages',
    href: '/user/messages',
    icon: MessageSquare,
  },
  {
    name: 'Notifications',
    href: '/user/notifications',
    icon: Bell,
  },
  {
    name: 'Analytics',
    href: '/user/analytics',
    icon: BarChart3,
  },
  {
    name: 'Security',
    href: '/user/security',
    icon: ShieldCheck,
  },
  {
    name: 'Profile',
    href: '/user/profile',
    icon: User,
  },
];
