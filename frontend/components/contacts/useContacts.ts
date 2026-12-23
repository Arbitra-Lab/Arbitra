'use client';

import { useMemo } from 'react';
import { mockContracts } from '@/data/mock-contracts';
import { useAuth } from '@/store/authStore';
import {
  buildContactsFromContracts,
  rankContacts,
  useContactsStore,
  type Contact,
} from '@/lib/contacts';

// Same seed data as the Agreements dashboard until agreements carry parties'
// wallet addresses from the API.
const seedContracts =
  process.env.NODE_ENV === 'production' ? [] : mockContracts;

/** The user's contacts from agreement history, favorites first then ranked. */
export function useContacts(): Contact[] {
  const { walletAddress } = useAuth();
  const favorites = useContactsStore((state) => state.favorites);
  const usage = useContactsStore((state) => state.usage);

  const contacts = useMemo(
    () => buildContactsFromContracts(seedContracts, walletAddress),
    [walletAddress],
  );

  return useMemo(
    () => rankContacts(contacts, favorites, usage),
    [contacts, favorites, usage],
  );
}
