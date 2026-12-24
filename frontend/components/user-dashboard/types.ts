/**
 * User Dashboard Types
 * Shared types for all dashboard components
 */

import type { LucideIcon } from 'lucide-react';
import type { TranslationPath } from '@/lib/i18n';

/**
 * Navigation item for sidebar
 */
export interface NavItem {
  name: string;
  href: string;
  icon: LucideIcon;
  /** i18n key for the label; `name` is the English fallback. */
  translationKey?: TranslationPath;
  badge?: number;
  visibleFor?: ('user' | 'admin')[];
}

/**
 * Sidebar props
 */
export interface SidebarProps {
  navItems: NavItem[];
  isOpen?: boolean;
  onClose?: () => void;
  userRole?: 'user' | 'admin';
  className?: string;
}
