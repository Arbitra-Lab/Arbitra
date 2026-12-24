'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Contract, ContractStatus } from '@/types/contracts';

// ─── Types ───────────────────────────────────────────────────────────────────

export type ContactRole = 'landlord' | 'tenant' | 'agent';

/** One past agreement shared with a contact. */
export interface ContactAgreement {
  id: string;
  title: string;
  role: ContactRole;
  status: ContractStatus;
  date: string;
}

export interface Contact {
  /** Stable key: email when known, otherwise the wallet address. */
  id: string;
  name: string;
  email?: string;
  walletAddress: string;
  /** Past agreements with this person, newest first. */
  agreements: ContactAgreement[];
  /** ISO date of the most recent agreement. */
  lastInteraction: string;
}

export interface ContactUsage {
  count: number;
  lastUsed: string;
}

// ─── Building contacts from agreement history ────────────────────────────────

const PARTY_ROLES: ContactRole[] = ['landlord', 'tenant', 'agent'];

function contactKey(party: { email?: string; walletAddress: string }): string {
  return (party.email ?? party.walletAddress).trim().toLowerCase();
}

/**
 * Collects every counterparty from the user's agreements into a contact list
 * with a per-person agreement history. Parties matching `selfAddress` (the
 * signed-in wallet) are left out.
 */
export function buildContactsFromContracts(
  contracts: Contract[],
  selfAddress?: string | null,
): Contact[] {
  const contacts = new Map<string, Contact>();
  const self = selfAddress?.trim().toLowerCase();

  for (const contract of contracts) {
    for (const role of PARTY_ROLES) {
      const party = contract[role];
      if (!party?.walletAddress && !party?.email) continue;
      if (self && party.walletAddress.toLowerCase() === self) continue;

      const id = contactKey(party);
      const agreement: ContactAgreement = {
        id: contract.id,
        title: contract.propertyName,
        role,
        status: contract.status,
        date: contract.createdAt,
      };

      const existing = contacts.get(id);
      if (existing) {
        existing.agreements.push(agreement);
        if (agreement.date > existing.lastInteraction) {
          existing.lastInteraction = agreement.date;
        }
      } else {
        contacts.set(id, {
          id,
          name: party.name,
          email: party.email,
          walletAddress: party.walletAddress,
          agreements: [agreement],
          lastInteraction: agreement.date,
        });
      }
    }
  }

  return Array.from(contacts.values()).map((contact) => ({
    ...contact,
    agreements: [...contact.agreements].sort((a, b) =>
      b.date.localeCompare(a.date),
    ),
  }));
}

// ─── Ranking & search ────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/**
 * Frequency + recency score. Each past agreement or pick in the party
 * selector counts; contacts seen in the last year get up to 10 extra points.
 */
export function contactScore(
  contact: Contact,
  usage: ContactUsage | undefined,
  now: number = Date.now(),
): number {
  const frequency = contact.agreements.length + (usage?.count ?? 0);
  const lastSeen = Math.max(
    Date.parse(contact.lastInteraction) || 0,
    usage ? Date.parse(usage.lastUsed) || 0 : 0,
  );
  const daysSince = lastSeen ? (now - lastSeen) / DAY_MS : Infinity;
  const recency = Math.max(0, 365 - daysSince) / 36.5;
  return frequency * 10 + recency;
}

/** Favorites first, then recent/frequent contacts, then alphabetical. */
export function rankContacts(
  contacts: Contact[],
  favorites: string[],
  usage: Record<string, ContactUsage>,
  now: number = Date.now(),
): Contact[] {
  const favoriteSet = new Set(favorites);
  return [...contacts].sort((a, b) => {
    const favoriteDiff =
      Number(favoriteSet.has(b.id)) - Number(favoriteSet.has(a.id));
    if (favoriteDiff !== 0) return favoriteDiff;
    const scoreDiff =
      contactScore(b, usage[b.id], now) - contactScore(a, usage[a.id], now);
    if (scoreDiff !== 0) return scoreDiff;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Autocomplete: keeps contacts whose name, email or wallet address contains
 * `query`, with prefix matches (on any word of the name, or the email) first.
 * The incoming order is kept within each group, so pass ranked contacts.
 */
export function searchContacts(contacts: Contact[], query: string): Contact[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return contacts;

  const prefix: Contact[] = [];
  const partial: Contact[] = [];
  for (const contact of contacts) {
    const name = contact.name.toLowerCase();
    const email = contact.email?.toLowerCase() ?? '';
    const address = contact.walletAddress.toLowerCase();

    if (
      name.split(/\s+/).some((word) => word.startsWith(needle)) ||
      email.startsWith(needle)
    ) {
      prefix.push(contact);
    } else if (
      name.includes(needle) ||
      email.includes(needle) ||
      address.includes(needle)
    ) {
      partial.push(contact);
    }
  }
  return [...prefix, ...partial];
}

// ─── Store ───────────────────────────────────────────────────────────────────

interface ContactsState {
  favorites: string[];
  usage: Record<string, ContactUsage>;
}

interface ContactsActions {
  toggleFavorite: (id: string) => void;
  /** Call when a contact is picked as a party so it ranks higher next time. */
  recordUsage: (id: string) => void;
}

export const useContactsStore = create<ContactsState & ContactsActions>()(
  persist(
    (set) => ({
      favorites: [],
      usage: {},
      toggleFavorite: (id) =>
        set((state) => ({
          favorites: state.favorites.includes(id)
            ? state.favorites.filter((favorite) => favorite !== id)
            : [...state.favorites, id],
        })),
      recordUsage: (id) =>
        set((state) => ({
          usage: {
            ...state.usage,
            [id]: {
              count: (state.usage[id]?.count ?? 0) + 1,
              lastUsed: new Date().toISOString(),
            },
          },
        })),
    }),
    // Rehydrated after mount by StoreHydrator to avoid hydration mismatch.
    { name: 'arbitra-contacts', skipHydration: true },
  ),
);
