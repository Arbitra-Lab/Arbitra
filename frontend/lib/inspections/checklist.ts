/**
 * Move-in / move-out inspection checklists (#574).
 *
 * Tenant and landlord walk the property together: each item gets a condition
 * rating, notes and timestamped (optionally annotated) photos, then both
 * parties sign off. Any change after a signature clears the signatures so
 * both parties always sign the same record. Checklists are kept on this
 * device.
 */

export type ConditionRating = 'excellent' | 'good' | 'fair' | 'damaged';

export type InspectionType = 'move_in' | 'move_out';

export type SignerRole = 'tenant' | 'landlord';

export interface ChecklistPhoto {
  id: string;
  /** JPEG data URL, annotations already drawn in. */
  dataUrl: string;
  /** When the photo was added, ISO 8601. */
  takenAt: string;
  rating: ConditionRating;
  caption?: string;
  annotated: boolean;
}

export interface ChecklistItem {
  id: string;
  area: string;
  label: string;
  rating: ConditionRating | null;
  notes: string;
  photos: ChecklistPhoto[];
}

export interface ChecklistSignature {
  name: string;
  signedAt: string;
}

export interface InspectionChecklist {
  id: string;
  type: InspectionType;
  propertyLabel: string;
  agreementId?: string;
  items: ChecklistItem[];
  signatures: Partial<Record<SignerRole, ChecklistSignature>>;
  createdAt: string;
  updatedAt: string;
}

export const CONDITION_RATINGS: ReadonlyArray<{
  value: ConditionRating;
  label: string;
}> = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'damaged', label: 'Damaged' },
];

export const INSPECTION_TYPE_LABEL: Record<InspectionType, string> = {
  move_in: 'Move-in',
  move_out: 'Move-out',
};

/** Standard items every inspection starts with. */
export const STANDARD_CHECKLIST_TEMPLATE: ReadonlyArray<{
  area: string;
  items: string[];
}> = [
  {
    area: 'General',
    items: [
      'Walls & paint',
      'Ceilings',
      'Flooring',
      'Windows & screens',
      'Doors & locks',
      'Lights & outlets',
      'Smoke & CO detectors',
    ],
  },
  {
    area: 'Kitchen',
    items: [
      'Stove & oven',
      'Refrigerator',
      'Dishwasher',
      'Sink & faucets',
      'Cabinets & countertops',
    ],
  },
  {
    area: 'Bathroom',
    items: ['Toilet', 'Shower / bathtub', 'Sink & vanity', 'Ventilation fan'],
  },
  {
    area: 'Bedrooms',
    items: ['Closets', 'Flooring', 'Walls & paint'],
  },
  {
    area: 'Utilities',
    items: ['Heating & cooling', 'Water heater', 'Washer & dryer'],
  },
];

export const CHECKLISTS_STORAGE_KEY = 'arbitra_inspection_checklists';
export const MAX_PHOTOS_PER_ITEM = 6;

function newId(prefix: string): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createChecklist(
  type: InspectionType,
  propertyLabel: string,
  agreementId?: string,
  now: Date = new Date(),
): InspectionChecklist {
  const items = STANDARD_CHECKLIST_TEMPLATE.flatMap(({ area, items: labels }) =>
    labels.map((label) => ({
      id: newId('item'),
      area,
      label,
      rating: null,
      notes: '',
      photos: [],
    })),
  );
  const timestamp = now.toISOString();
  return {
    id: newId('chk'),
    type,
    propertyLabel: propertyLabel.trim(),
    agreementId: agreementId?.trim() || undefined,
    items,
    signatures: {},
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** Both parties have signed: the checklist is final and read-only. */
export function isFullySigned(checklist: InspectionChecklist): boolean {
  return Boolean(checklist.signatures.tenant && checklist.signatures.landlord);
}

export function unratedItems(checklist: InspectionChecklist): ChecklistItem[] {
  return checklist.items.filter((item) => item.rating === null);
}

export function checklistProgress(checklist: InspectionChecklist): {
  rated: number;
  total: number;
  damaged: number;
  photos: number;
} {
  return {
    rated: checklist.items.filter((item) => item.rating !== null).length,
    total: checklist.items.length,
    damaged: checklist.items.filter(
      (item) =>
        item.rating === 'damaged' ||
        item.photos.some((photo) => photo.rating === 'damaged'),
    ).length,
    photos: checklist.items.reduce((sum, item) => sum + item.photos.length, 0),
  };
}

/** Group items by area, keeping template order. */
export function groupByArea(
  items: ChecklistItem[],
): Array<{ area: string; items: ChecklistItem[] }> {
  const groups = new Map<string, ChecklistItem[]>();
  for (const item of items) {
    groups.set(item.area, [...(groups.get(item.area) ?? []), item]);
  }
  return [...groups].map(([area, grouped]) => ({ area, items: grouped }));
}

/**
 * Apply an edit to one item. Signed checklists cannot change; a change after
 * one party signed clears that signature so both re-sign the final record.
 */
export function updateItem(
  checklist: InspectionChecklist,
  itemId: string,
  update: (item: ChecklistItem) => ChecklistItem,
  now: Date = new Date(),
): InspectionChecklist {
  if (isFullySigned(checklist)) return checklist;
  return {
    ...checklist,
    items: checklist.items.map((item) =>
      item.id === itemId ? update(item) : item,
    ),
    signatures: {},
    updatedAt: now.toISOString(),
  };
}

export function addCustomItem(
  checklist: InspectionChecklist,
  area: string,
  label: string,
  now: Date = new Date(),
): InspectionChecklist {
  if (isFullySigned(checklist) || !area.trim() || !label.trim()) {
    return checklist;
  }
  return {
    ...checklist,
    items: [
      ...checklist.items,
      {
        id: newId('item'),
        area: area.trim(),
        label: label.trim(),
        rating: null,
        notes: '',
        photos: [],
      },
    ],
    signatures: {},
    updatedAt: now.toISOString(),
  };
}

export function createPhoto(
  dataUrl: string,
  rating: ConditionRating,
  annotated: boolean,
  now: Date = new Date(),
): ChecklistPhoto {
  return {
    id: newId('photo'),
    dataUrl,
    takenAt: now.toISOString(),
    rating,
    annotated,
  };
}

export type SignResult =
  | { ok: true; checklist: InspectionChecklist }
  | { ok: false; error: string };

/** One party signs off. Every item must be rated first. */
export function signChecklist(
  checklist: InspectionChecklist,
  role: SignerRole,
  name: string,
  now: Date = new Date(),
): SignResult {
  if (!name.trim()) {
    return { ok: false, error: 'Type your full name to sign.' };
  }
  const missing = unratedItems(checklist);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Rate every item before signing (${missing.length} left).`,
    };
  }
  if (checklist.signatures[role]) {
    return { ok: false, error: 'This party has already signed.' };
  }
  return {
    ok: true,
    checklist: {
      ...checklist,
      signatures: {
        ...checklist.signatures,
        [role]: { name: name.trim(), signedAt: now.toISOString() },
      },
      updatedAt: now.toISOString(),
    },
  };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isChecklist(value: unknown): value is InspectionChecklist {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    (v.type === 'move_in' || v.type === 'move_out') &&
    typeof v.propertyLabel === 'string' &&
    Array.isArray(v.items) &&
    !!v.signatures &&
    typeof v.signatures === 'object'
  );
}

export function readChecklists(
  storage: StorageLike | null = defaultStorage(),
): InspectionChecklist[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(CHECKLISTS_STORAGE_KEY) ?? '[]',
    );
    return Array.isArray(parsed) ? parsed.filter(isChecklist) : [];
  } catch {
    return [];
  }
}

/** Saves the full list. Returns false when storage is unavailable or full (photos are large). */
export function writeChecklists(
  checklists: InspectionChecklist[],
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CHECKLISTS_STORAGE_KEY, JSON.stringify(checklists));
    return true;
  } catch {
    return false;
  }
}

/** Downscale an image file to a JPEG data URL so photos fit in device storage. */
export function readImageFile(file: File, maxSize = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Only image files can be added.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const context = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!context) {
        reject(new Error('This browser cannot process images.'));
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.75));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The image could not be read.'));
    };
    image.src = url;
  });
}
