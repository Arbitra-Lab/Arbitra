/**
 * Landlord expense receipts: OCR text parsing, categorisation, storage on
 * this device, search and grouping by category and period.
 */

export const EXPENSE_CATEGORIES = [
  { id: 'maintenance', label: 'Maintenance & repairs' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'taxes', label: 'Property taxes' },
  { id: 'cleaning', label: 'Cleaning' },
  { id: 'supplies', label: 'Supplies' },
  { id: 'professional', label: 'Legal & professional' },
  { id: 'other', label: 'Other' },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['id'];

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return EXPENSE_CATEGORIES.some((category) => category.id === value);
}

export function categoryLabel(category: ExpenseCategory): string {
  return (
    EXPENSE_CATEGORIES.find((item) => item.id === category)?.label ?? category
  );
}

export interface Receipt {
  id: string;
  vendor: string;
  amount: number;
  currency: string;
  /** YYYY-MM-DD */
  date: string;
  category: ExpenseCategory;
  property?: string;
  notes?: string;
  /** Downscaled image as a data URL. */
  imageDataUrl?: string;
  /** Raw OCR text, kept so receipts can be searched by their contents. */
  ocrText?: string;
  createdAt: string;
}

export interface ExtractedReceiptFields {
  vendor: string;
  amount: number | null;
  currency: string;
  date: string;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function toIsoDate(year: number, month: number, day: number): string {
  const fullYear = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(fullYear, month - 1, day));
  if (
    date.getUTCFullYear() !== fullYear ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return '';
  }
  return date.toISOString().slice(0, 10);
}

/** First date on the receipt: 2026-03-14, 14/03/2026, 03/14/26, 14 Mar 2026, Mar 14, 2026. */
export function extractReceiptDate(text: string): string {
  const iso = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) {
    const date = toIsoDate(+iso[1], +iso[2], +iso[3]);
    if (date) return date;
  }

  const numeric = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (numeric) {
    const [a, b, year] = [+numeric[1], +numeric[2], +numeric[3]];
    // Day-first unless that is impossible (e.g. 03/14/2026 is month-first).
    const date = b > 12 ? toIsoDate(year, a, b) : toIsoDate(year, b, a);
    if (date) return date;
  }

  const dayMonth = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{2,4})\b/i,
  );
  if (dayMonth && MONTHS[dayMonth[2].toLowerCase()]) {
    const date = toIsoDate(
      +dayMonth[3],
      MONTHS[dayMonth[2].toLowerCase()],
      +dayMonth[1],
    );
    if (date) return date;
  }

  const monthDay = text.match(
    /\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})\b/i,
  );
  if (monthDay && MONTHS[monthDay[1].toLowerCase()]) {
    const date = toIsoDate(
      +monthDay[3],
      MONTHS[monthDay[1].toLowerCase()],
      +monthDay[2],
    );
    if (date) return date;
  }
  return '';
}

function parseAmount(raw: string): number | null {
  let value = raw.replace(/\s/g, '');
  // 1.234,56 → 1234.56 ; 1,234.56 → 1234.56
  if (/,\d{2}$/.test(value)) {
    value = value.replace(/\./g, '').replace(',', '.');
  } else {
    value = value.replace(/,/g, '');
  }
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// 1,234.56 | 1.234,56 | 1234.56 | 45,00 | 120
const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+,\d{2}|\d+(?:[.,]\d{2})?)(?!\d)`;

/** The total: a "total"/"amount due" line wins, otherwise the largest amount. */
export function extractReceiptAmount(text: string): number | null {
  const lines = text.split(/\r?\n/);
  const totalLine =
    /\b(grand\s+total|total\s+due|amount\s+due|balance\s+due|total|amount\s+paid)\b/i;
  const subtotalLine = /\b(sub\s*-?\s*total|tax|vat|discount|change)\b/i;

  for (const line of [...lines].reverse()) {
    if (!totalLine.test(line) || subtotalLine.test(line)) continue;
    const matches = [...line.matchAll(new RegExp(AMOUNT, 'g'))];
    const last = matches.at(-1);
    const amount = last ? parseAmount(last[1]) : null;
    if (amount !== null) return amount;
  }

  const candidates = [
    ...text.matchAll(
      new RegExp(String.raw`(?:[$€£₦]|USD|EUR|GBP|NGN)\s?${AMOUNT}`, 'gi'),
    ),
    ...text.matchAll(new RegExp(String.raw`\b(\d+[.,]\d{2})\b`, 'g')),
  ]
    .map((match) => parseAmount(match[1]))
    .filter((amount): amount is number => amount !== null);
  return candidates.length ? Math.max(...candidates) : null;
}

export function extractReceiptCurrency(text: string): string {
  if (/₦|\bNGN\b/i.test(text)) return 'NGN';
  if (/€|\bEUR\b/i.test(text)) return 'EUR';
  if (/£|\bGBP\b/i.test(text)) return 'GBP';
  if (/\bUSDC\b/i.test(text)) return 'USDC';
  return 'USD';
}

/** The vendor is usually the first line of text that is a name, not a number, date or address detail. */
export function extractReceiptVendor(text: string): string {
  const skip =
    /^(receipt|invoice|tax invoice|sales receipt|welcome|thank you|date|time|tel|phone|www\.|http)/i;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/\s+/g, ' ');
    if (line.length < 3 || line.length > 60) continue;
    if (skip.test(line)) continue;
    const letters = line.replace(/[^a-z]/gi, '').length;
    if (letters < 3 || letters < line.length / 2) continue;
    return line.replace(/[*#=_~]+/g, '').trim();
  }
  return '';
}

/** Pull vendor, amount, currency and date out of OCR text. */
export function extractReceiptFields(text: string): ExtractedReceiptFields {
  return {
    vendor: extractReceiptVendor(text),
    amount: extractReceiptAmount(text),
    currency: extractReceiptCurrency(text),
    date: extractReceiptDate(text),
  };
}

/** Suggest a category from the vendor name and receipt text. */
export function suggestCategory(text: string): ExpenseCategory {
  const value = text.toLowerCase();
  const rules: Array<[ExpenseCategory, RegExp]> = [
    ['insurance', /insur|assurance|policy premium/],
    ['utilities', /electric|power|water|gas\b|utility|internet|broadband/],
    ['taxes', /\btax(es)?\b.*(property|council|land)|property tax|council/],
    ['cleaning', /clean|janitor|laundry|pest/],
    [
      'maintenance',
      /plumb|repair|hardware|electrician|paint|roof|hvac|lumber|maintenance|handyman/,
    ],
    ['professional', /legal|lawyer|attorney|accountant|solicitor|notary/],
    ['supplies', /supply|supplies|store|mart|depot/],
  ];
  return rules.find(([, pattern]) => pattern.test(value))?.[0] ?? 'other';
}

// ─── Storage ────────────────────────────────────────────────────────────────

export const RECEIPTS_STORAGE_KEY = 'arbitra_expense_receipts';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isReceipt(value: unknown): value is Receipt {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.vendor === 'string' &&
    typeof v.amount === 'number' &&
    typeof v.currency === 'string' &&
    typeof v.date === 'string' &&
    isExpenseCategory(v.category) &&
    typeof v.createdAt === 'string'
  );
}

export function readReceipts(
  storage: StorageLike | null = defaultStorage(),
): Receipt[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(RECEIPTS_STORAGE_KEY) ?? '[]',
    );
    return Array.isArray(parsed) ? parsed.filter(isReceipt) : [];
  } catch {
    return [];
  }
}

function writeReceipts(
  receipts: Receipt[],
  storage: StorageLike | null,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(receipts));
    return true;
  } catch {
    return false;
  }
}

export type ReceiptDraft = Omit<Receipt, 'id' | 'createdAt'>;

export type SaveReceiptResult =
  | { ok: true; receipts: Receipt[]; receipt: Receipt }
  | { ok: false; error: string };

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function validateReceiptDraft(draft: ReceiptDraft): string | null {
  if (!draft.vendor.trim()) return 'Enter the vendor.';
  if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
    return 'Enter an amount greater than zero.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return 'Enter the receipt date.';
  if (!isExpenseCategory(draft.category)) return 'Choose a category.';
  return null;
}

export function addReceipt(
  draft: ReceiptDraft,
  storage: StorageLike | null = defaultStorage(),
): SaveReceiptResult {
  const error = validateReceiptDraft(draft);
  if (error) return { ok: false, error };

  const receipt: Receipt = {
    ...draft,
    vendor: draft.vendor.trim(),
    id: newId(),
    createdAt: new Date().toISOString(),
  };
  const receipts = [receipt, ...readReceipts(storage)];
  if (writeReceipts(receipts, storage)) return { ok: true, receipts, receipt };

  // Storage is likely full: try again without the image.
  const withoutImage = { ...receipt, imageDataUrl: undefined };
  const fallback = [withoutImage, ...receipts.slice(1)];
  if (writeReceipts(fallback, storage)) {
    return { ok: true, receipts: fallback, receipt: withoutImage };
  }
  return {
    ok: false,
    error: 'Could not save: browser storage is full or unavailable.',
  };
}

export function updateReceiptCategory(
  id: string,
  category: ExpenseCategory,
  storage: StorageLike | null = defaultStorage(),
): Receipt[] {
  const receipts = readReceipts(storage).map((receipt) =>
    receipt.id === id ? { ...receipt, category } : receipt,
  );
  writeReceipts(receipts, storage);
  return receipts;
}

export function removeReceipt(
  id: string,
  storage: StorageLike | null = defaultStorage(),
): Receipt[] {
  const receipts = readReceipts(storage).filter((r) => r.id !== id);
  writeReceipts(receipts, storage);
  return receipts;
}

// ─── Search & grouping ──────────────────────────────────────────────────────

export interface ReceiptFilters {
  query: string;
  category: ExpenseCategory | 'all';
  /** YYYY-MM, or '' for every period. */
  period: string;
}

export const DEFAULT_RECEIPT_FILTERS: ReceiptFilters = {
  query: '',
  category: 'all',
  period: '',
};

export function receiptPeriod(receipt: Pick<Receipt, 'date'>): string {
  return receipt.date.slice(0, 7);
}

export function formatPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number);
  if (!year || !month) return period;
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function searchReceipts(
  receipts: Receipt[],
  filters: ReceiptFilters,
): Receipt[] {
  const terms = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  return receipts
    .filter((receipt) => {
      if (filters.category !== 'all' && receipt.category !== filters.category) {
        return false;
      }
      if (filters.period && receiptPeriod(receipt) !== filters.period) {
        return false;
      }
      if (!terms.length) return true;
      const haystack = [
        receipt.vendor,
        receipt.notes,
        receipt.property,
        receipt.ocrText,
        categoryLabel(receipt.category),
        receipt.date,
        String(receipt.amount),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

export interface CategoryGroup {
  category: ExpenseCategory;
  receipts: Receipt[];
  totals: Record<string, number>;
}

export interface PeriodGroup {
  period: string;
  categories: CategoryGroup[];
  totals: Record<string, number>;
}

function addTotal(totals: Record<string, number>, receipt: Receipt) {
  totals[receipt.currency] =
    Math.round(((totals[receipt.currency] ?? 0) + receipt.amount) * 100) / 100;
}

/** Total per currency. */
export function sumReceipts(receipts: Receipt[]): Record<string, number> {
  const totals: Record<string, number> = {};
  receipts.forEach((receipt) => addTotal(totals, receipt));
  return totals;
}

/** Group receipts by month (newest first), then by category. */
export function groupReceipts(receipts: Receipt[]): PeriodGroup[] {
  const periods = new Map<string, Map<ExpenseCategory, Receipt[]>>();
  receipts.forEach((receipt) => {
    const period = receiptPeriod(receipt);
    const categories =
      periods.get(period) ?? new Map<ExpenseCategory, Receipt[]>();
    categories.set(receipt.category, [
      ...(categories.get(receipt.category) ?? []),
      receipt,
    ]);
    periods.set(period, categories);
  });

  return [...periods.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([period, categories]) => {
      const totals: Record<string, number> = {};
      const groups: CategoryGroup[] = [];
      EXPENSE_CATEGORIES.forEach(({ id }) => {
        const items = categories.get(id);
        if (!items) return;
        const categoryTotals: Record<string, number> = {};
        items.forEach((receipt) => {
          addTotal(categoryTotals, receipt);
          addTotal(totals, receipt);
        });
        groups.push({ category: id, receipts: items, totals: categoryTotals });
      });
      return { period, categories: groups, totals };
    });
}

export function formatTotals(totals: Record<string, number>): string {
  const entries = Object.entries(totals);
  if (!entries.length) return '—';
  return entries
    .map(([currency, amount]) => formatMoney(amount, currency))
    .join(' + ');
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    // Non-ISO codes such as USDC.
    return `${amount.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${currency}`;
  }
}
