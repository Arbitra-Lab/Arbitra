'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { Camera, CheckCircle2, Lock, PenLine, Plus, Trash2 } from 'lucide-react';
import { notify } from '@/components/ui/toast';
import { PhotoAnnotator } from '@/components/inspections/PhotoAnnotator';
import {
  addCustomItem,
  checklistProgress,
  CONDITION_RATINGS,
  createPhoto,
  groupByArea,
  INSPECTION_TYPE_LABEL,
  isFullySigned,
  MAX_PHOTOS_PER_ITEM,
  readImageFile,
  signChecklist,
  updateItem,
  type ChecklistItem,
  type ConditionRating,
  type InspectionChecklist,
  type SignerRole,
} from '@/lib/inspections/checklist';

interface ChecklistEditorProps {
  checklist: InspectionChecklist;
  /** Persist the change; return false when it could not be saved. */
  onChange: (checklist: InspectionChecklist) => boolean;
}

const RATING_CLASS: Record<ConditionRating, string> = {
  excellent: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  good: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  fair: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  damaged: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

const INPUT_CLASS =
  'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-brand-accent focus:ring-1 focus:ring-brand-accent/50';

type PendingPhoto = {
  itemId: string;
  source: string;
  rating: ConditionRating;
  /** Set when re-annotating a photo that is already on the item. */
  photoId?: string;
};

/** Item-by-item inspection with ratings, annotated photos and dual sign-off (#574). */
export function ChecklistEditor({ checklist, onChange }: ChecklistEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadFor, setUploadFor] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPhoto | null>(null);
  const [customArea, setCustomArea] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [signNames, setSignNames] = useState<Record<SignerRole, string>>({
    tenant: '',
    landlord: '',
  });
  const [signError, setSignError] = useState<string | null>(null);

  const locked = isFullySigned(checklist);
  const progress = checklistProgress(checklist);
  const hadSignature = Boolean(
    checklist.signatures.tenant || checklist.signatures.landlord,
  );

  const commit = (next: InspectionChecklist) => {
    if (!onChange(next)) {
      notify.error(
        'Could not save on this device. Storage may be full — remove some photos.',
      );
      return;
    }
    if (hadSignature && Object.keys(next.signatures).length === 0) {
      notify.info('Checklist changed — signatures were cleared.');
    }
  };

  const editItem = (
    itemId: string,
    update: (item: ChecklistItem) => ChecklistItem,
  ) => commit(updateItem(checklist, itemId, update));

  const pickPhoto = (itemId: string) => {
    setUploadFor(itemId);
    fileInputRef.current?.click();
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const item = checklist.items.find((entry) => entry.id === uploadFor);
    if (!file || !item) return;
    try {
      const source = await readImageFile(file);
      setPending({
        itemId: item.id,
        source,
        rating: item.rating ?? 'good',
      });
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : 'The photo could not be read.',
      );
    }
  };

  const sign = (role: SignerRole) => {
    const result = signChecklist(checklist, role, signNames[role]);
    if (!result.ok) {
      setSignError(result.error);
      return;
    }
    setSignError(null);
    if (onChange(result.checklist)) {
      notify.success(
        isFullySigned(result.checklist)
          ? 'Both parties signed — checklist finalised'
          : `Signed as ${role}`,
      );
    } else {
      notify.error('Could not save the signature on this device.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/10 bg-white/5 p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-neutral-200/50">
            {INSPECTION_TYPE_LABEL[checklist.type]} inspection
          </p>
          <h3 className="mt-1 text-xl font-bold text-white">
            {checklist.propertyLabel}
          </h3>
          <p className="mt-1 text-sm text-neutral-200/60">
            {progress.rated}/{progress.total} items rated · {progress.photos}{' '}
            photos · {progress.damaged} with damage
          </p>
        </div>
        {locked ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <Lock size={12} /> Signed by both parties
          </span>
        ) : (
          <div
            className="h-2 w-40 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-label="Items rated"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.rated}
          >
            <div
              className="h-full bg-brand-accent transition-all"
              style={{
                width: `${progress.total ? (progress.rated / progress.total) * 100 : 0}%`,
              }}
            />
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(event) => void handleFile(event)}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {groupByArea(checklist.items).map(({ area, items }) => (
        <section
          key={area}
          aria-labelledby={`area-${area}`}
          className="rounded-3xl border border-white/10 bg-white/5 p-6"
        >
          <h4
            id={`area-${area}`}
            className="mb-4 text-sm font-bold uppercase tracking-widest text-neutral-200/60"
          >
            {area}
          </h4>
          <ul className="space-y-4">
            {items.map((item) => (
              <li
                key={item.id}
                className="rounded-2xl border border-white/10 bg-slate-950/40 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-semibold text-white">{item.label}</p>
                  <div
                    role="radiogroup"
                    aria-label={`${item.label} condition`}
                    className="flex flex-wrap gap-1"
                  >
                    {CONDITION_RATINGS.map((option) => {
                      const active = item.rating === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={locked}
                          onClick={() =>
                            editItem(item.id, (current) => ({
                              ...current,
                              rating: option.value,
                            }))
                          }
                          className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors disabled:cursor-not-allowed ${
                            active
                              ? RATING_CLASS[option.value]
                              : 'border-white/10 text-neutral-200/50 hover:text-white'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <textarea
                  value={item.notes}
                  disabled={locked}
                  onChange={(event) =>
                    editItem(item.id, (current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  rows={1}
                  maxLength={500}
                  placeholder="Notes (scuffs, stains, missing parts…)"
                  aria-label={`${item.label} notes`}
                  className={`${INPUT_CLASS} mt-3 resize-y`}
                />

                <div className="mt-3 flex flex-wrap gap-3">
                  {item.photos.map((photo) => (
                    <figure
                      key={photo.id}
                      className="w-32 overflow-hidden rounded-xl border border-white/10 bg-black/40"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photo.dataUrl}
                        alt={`${item.label} photo, ${photo.rating}`}
                        className="h-24 w-full object-cover"
                      />
                      <figcaption className="space-y-1 p-2 text-[10px] text-neutral-200/60">
                        <span
                          className={`inline-block rounded-full border px-1.5 py-0.5 font-bold uppercase ${RATING_CLASS[photo.rating]}`}
                        >
                          {photo.rating}
                        </span>
                        <time dateTime={photo.takenAt} className="block">
                          {new Date(photo.takenAt).toLocaleString()}
                        </time>
                        {photo.annotated && (
                          <span className="block">Annotated</span>
                        )}
                        {!locked && (
                          <span className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setPending({
                                  itemId: item.id,
                                  source: photo.dataUrl,
                                  rating: photo.rating,
                                  photoId: photo.id,
                                })
                              }
                              aria-label={`Annotate ${item.label} photo`}
                              className="text-brand-accent hover:text-white"
                            >
                              <PenLine size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                editItem(item.id, (current) => ({
                                  ...current,
                                  photos: current.photos.filter(
                                    (entry) => entry.id !== photo.id,
                                  ),
                                }))
                              }
                              aria-label={`Remove ${item.label} photo`}
                              className="text-rose-400 hover:text-rose-300"
                            >
                              <Trash2 size={12} />
                            </button>
                          </span>
                        )}
                      </figcaption>
                    </figure>
                  ))}
                  {!locked && item.photos.length < MAX_PHOTOS_PER_ITEM && (
                    <button
                      type="button"
                      onClick={() => pickPhoto(item.id)}
                      className="flex h-24 w-32 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/20 text-xs font-semibold text-neutral-200/60 hover:border-brand-accent hover:text-brand-accent"
                    >
                      <Camera size={18} />
                      Add photo
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {!locked && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const next = addCustomItem(checklist, customArea, customLabel);
            if (next !== checklist) {
              commit(next);
              setCustomLabel('');
            }
          }}
          className="flex flex-wrap items-end gap-3 rounded-3xl border border-white/10 bg-white/5 p-6"
        >
          <label className="min-w-[10rem] flex-1 text-sm text-neutral-200/60">
            Area
            <input
              value={customArea}
              onChange={(event) => setCustomArea(event.target.value)}
              placeholder="e.g. Balcony"
              className={`${INPUT_CLASS} mt-1`}
            />
          </label>
          <label className="min-w-[10rem] flex-1 text-sm text-neutral-200/60">
            Item
            <input
              value={customLabel}
              onChange={(event) => setCustomLabel(event.target.value)}
              placeholder="e.g. Railing"
              className={`${INPUT_CLASS} mt-1`}
            />
          </label>
          <button
            type="submit"
            disabled={!customArea.trim() || !customLabel.trim()}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            <Plus size={14} /> Add item
          </button>
        </form>
      )}

      <section
        aria-labelledby="sign-off-heading"
        className="rounded-3xl border border-white/10 bg-white/5 p-6"
      >
        <h4 id="sign-off-heading" className="mb-1 text-lg font-bold text-white">
          Sign-off
        </h4>
        <p className="mb-4 text-sm text-neutral-200/60">
          Both tenant and landlord sign once every item is rated. Any change
          after signing clears the signatures.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {(['tenant', 'landlord'] as const).map((role) => {
            const signature = checklist.signatures[role];
            return (
              <div
                key={role}
                className="rounded-2xl border border-white/10 bg-slate-950/40 p-4"
              >
                <p className="text-xs font-bold uppercase tracking-widest text-neutral-200/50">
                  {role === 'tenant' ? 'Tenant' : 'Landlord'}
                </p>
                {signature ? (
                  <p className="mt-2 flex items-center gap-2 text-sm text-emerald-400">
                    <CheckCircle2 size={16} />
                    <span>
                      <span className="font-semibold">{signature.name}</span>{' '}
                      ·{' '}
                      <time dateTime={signature.signedAt}>
                        {new Date(signature.signedAt).toLocaleString()}
                      </time>
                    </span>
                  </p>
                ) : (
                  <div className="mt-2 flex gap-2">
                    <input
                      value={signNames[role]}
                      onChange={(event) =>
                        setSignNames((previous) => ({
                          ...previous,
                          [role]: event.target.value,
                        }))
                      }
                      placeholder="Full name"
                      aria-label={`${role} full name`}
                      className={INPUT_CLASS}
                    />
                    <button
                      type="button"
                      onClick={() => sign(role)}
                      className="shrink-0 rounded-xl bg-brand-accent px-4 py-2 text-sm font-bold text-slate-900"
                    >
                      Sign
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {signError && (
          <p role="alert" className="mt-3 text-sm text-rose-400">
            {signError}
          </p>
        )}
      </section>

      {pending && (
        <PhotoAnnotator
          source={pending.source}
          initialRating={pending.rating}
          onCancel={() => setPending(null)}
          onSave={({ dataUrl, rating, annotated }) => {
            const { itemId, photoId } = pending;
            editItem(itemId, (current) => ({
              ...current,
              photos: photoId
                ? current.photos.map((photo) =>
                    photo.id === photoId
                      ? {
                          ...photo,
                          dataUrl,
                          rating,
                          annotated: photo.annotated || annotated,
                        }
                      : photo,
                  )
                : [...current.photos, createPhoto(dataUrl, rating, annotated)],
            }));
            setPending(null);
          }}
        />
      )}
    </div>
  );
}
