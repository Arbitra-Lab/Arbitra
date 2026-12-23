/**
 * Landlord hosting preferences, kept on this device.
 *
 * Landlords set their hosting rules once (pets, minimum lease term,
 * corporate housing, …). The rules are shown as badges next to matching
 * properties in search results and are offered as defaults when a new
 * listing is created (see `suggestListingDefaults`).
 */

export const MIN_LEASE_TERM_OPTIONS = [
  { value: 0, label: 'No minimum' },
  { value: 1, label: '1 month' },
  { value: 3, label: '3 months' },
  { value: 6, label: '6 months' },
  { value: 12, label: '12 months' },
] as const;

export type MinLeaseTermMonths =
  (typeof MIN_LEASE_TERM_OPTIONS)[number]['value'];

export interface HostingPreferences {
  acceptsPets: boolean;
  minLeaseTermMonths: MinLeaseTermMonths;
  shortTermRentals: boolean;
  corporateHousing: boolean;
  furnished: boolean;
  smokingAllowed: boolean;
  sublettingAllowed: boolean;
  instantBooking: boolean;
  updatedAt?: string;
}

export const HOSTING_PREFERENCES_KEY = 'arbitra_hosting_preferences';

export const DEFAULT_HOSTING_PREFERENCES: HostingPreferences = {
  acceptsPets: false,
  minLeaseTermMonths: 12,
  shortTermRentals: false,
  corporateHousing: false,
  furnished: false,
  smokingAllowed: false,
  sublettingAllowed: false,
  instantBooking: false,
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isMinLeaseTerm(value: unknown): value is MinLeaseTermMonths {
  return MIN_LEASE_TERM_OPTIONS.some((option) => option.value === value);
}

/** Read saved preferences, falling back to defaults for missing or invalid fields. */
export function readHostingPreferences(
  storage: StorageLike | null = defaultStorage(),
): HostingPreferences {
  if (!storage) return { ...DEFAULT_HOSTING_PREFERENCES };
  try {
    const raw: unknown = JSON.parse(
      storage.getItem(HOSTING_PREFERENCES_KEY) ?? 'null',
    );
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_HOSTING_PREFERENCES };
    }
    const v = raw as Record<string, unknown>;
    const bool = (key: keyof HostingPreferences) =>
      typeof v[key] === 'boolean'
        ? (v[key] as boolean)
        : (DEFAULT_HOSTING_PREFERENCES[key] as boolean);
    return {
      acceptsPets: bool('acceptsPets'),
      minLeaseTermMonths: isMinLeaseTerm(v.minLeaseTermMonths)
        ? v.minLeaseTermMonths
        : DEFAULT_HOSTING_PREFERENCES.minLeaseTermMonths,
      shortTermRentals: bool('shortTermRentals'),
      corporateHousing: bool('corporateHousing'),
      furnished: bool('furnished'),
      smokingAllowed: bool('smokingAllowed'),
      sublettingAllowed: bool('sublettingAllowed'),
      instantBooking: bool('instantBooking'),
      updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT_HOSTING_PREFERENCES };
  }
}

/** Save preferences. Returns false when browser storage is unavailable. */
export function saveHostingPreferences(
  preferences: HostingPreferences,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(
      HOSTING_PREFERENCES_KEY,
      JSON.stringify({ ...preferences, updatedAt: new Date().toISOString() }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Has the landlord ever saved preferences on this device? */
export function hasSavedHostingPreferences(
  storage: StorageLike | null = defaultStorage(),
): boolean {
  try {
    return Boolean(storage?.getItem(HOSTING_PREFERENCES_KEY));
  } catch {
    return false;
  }
}

/** Short human labels for the preferences that are switched on. */
export function describeHostingPreferences(
  preferences: HostingPreferences,
): string[] {
  const labels: string[] = [];
  labels.push(preferences.acceptsPets ? 'Pet-friendly' : 'No pets');
  if (preferences.minLeaseTermMonths > 0) {
    labels.push(
      `Min. lease ${preferences.minLeaseTermMonths} month${
        preferences.minLeaseTermMonths === 1 ? '' : 's'
      }`,
    );
  }
  if (preferences.shortTermRentals) labels.push('Short-term stays');
  if (preferences.corporateHousing) labels.push('Corporate housing');
  if (preferences.furnished) labels.push('Furnished');
  if (preferences.smokingAllowed) labels.push('Smoking allowed');
  if (preferences.sublettingAllowed) labels.push('Subletting allowed');
  if (preferences.instantBooking) labels.push('Instant booking');
  return labels;
}

/** Hosting details a property listing may carry. */
export interface PropertyHostingDetails {
  petsAllowed?: boolean;
  rentalMode?: string;
  minStayDays?: number | null;
  isFurnished?: boolean;
  smokingAllowed?: boolean;
  sublettingAllowed?: boolean;
  instantBooking?: boolean;
  corporateHousing?: boolean;
  hostingPreferences?: Partial<HostingPreferences> | null;
}

/**
 * Badges for a property in search results. Uses the landlord's preferences
 * sent with the listing when present, otherwise the listing's own fields.
 */
export function propertyHostingBadges(
  property: PropertyHostingDetails,
): string[] {
  const prefs = property.hostingPreferences ?? {};
  const badges: string[] = [];

  const pets = prefs.acceptsPets ?? property.petsAllowed;
  if (pets === true) badges.push('Pet-friendly');
  if (pets === false) badges.push('No pets');

  const minLease =
    prefs.minLeaseTermMonths ??
    (property.minStayDays && property.minStayDays >= 28
      ? Math.round(property.minStayDays / 30)
      : undefined);
  if (minLease && minLease > 0) badges.push(`Min. lease ${minLease} mo`);

  const shortTerm =
    prefs.shortTermRentals ??
    (property.rentalMode
      ? ['short_term', 'hybrid', 'flexible'].includes(property.rentalMode)
      : undefined);
  if (shortTerm) badges.push('Short-term stays');

  if (prefs.corporateHousing ?? property.corporateHousing) {
    badges.push('Corporate housing');
  }
  if (prefs.furnished ?? property.isFurnished) badges.push('Furnished');
  if (prefs.smokingAllowed ?? property.smokingAllowed) {
    badges.push('Smoking allowed');
  }
  if (prefs.sublettingAllowed ?? property.sublettingAllowed) {
    badges.push('Subletting allowed');
  }
  if (prefs.instantBooking ?? property.instantBooking) {
    badges.push('Instant booking');
  }
  return badges;
}

/** Listing fields (matching the backend create-property DTO) to pre-fill a new listing. */
export interface ListingDefaults {
  petsAllowed: boolean;
  rentalMode: 'long_term' | 'short_term' | 'hybrid';
  minStayDays: number;
  isFurnished: boolean;
  smokingAllowed: boolean;
  sublettingAllowed: boolean;
  instantBooking: boolean;
  corporateHousing: boolean;
}

/**
 * Turn saved hosting preferences into suggested values for a new property
 * listing. Listing forms call this to auto-suggest the landlord's usual rules.
 */
export function suggestListingDefaults(
  preferences: HostingPreferences = readHostingPreferences(),
): ListingDefaults {
  const longTerm = preferences.minLeaseTermMonths >= 1;
  return {
    petsAllowed: preferences.acceptsPets,
    rentalMode: preferences.shortTermRentals
      ? longTerm
        ? 'hybrid'
        : 'short_term'
      : 'long_term',
    minStayDays:
      preferences.minLeaseTermMonths > 0
        ? preferences.minLeaseTermMonths * 30
        : 1,
    isFurnished: preferences.furnished,
    smokingAllowed: preferences.smokingAllowed,
    sublettingAllowed: preferences.sublettingAllowed,
    instantBooking: preferences.instantBooking,
    corporateHousing: preferences.corporateHousing,
  };
}
