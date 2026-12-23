'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ClipboardCheck, Plus, Trash2 } from 'lucide-react';
import { ChecklistEditor } from '@/components/inspections/ChecklistEditor';
import {
  checklistProgress,
  createChecklist,
  INSPECTION_TYPE_LABEL,
  isFullySigned,
  readChecklists,
  writeChecklists,
  type InspectionChecklist,
  type InspectionType,
} from '@/lib/inspections/checklist';

const INPUT_CLASS =
  'mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-brand-accent focus:ring-1 focus:ring-brand-accent/50';

/** Move-in and move-out inspections that tenant and landlord complete together (#574). */
export default function InspectionsPage() {
  const [checklists, setChecklists] = useState<InspectionChecklist[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [type, setType] = useState<InspectionType>('move_in');
  const [propertyLabel, setPropertyLabel] = useState('');
  const [agreementId, setAgreementId] = useState('');

  useEffect(() => {
    setChecklists(readChecklists());
  }, []);

  const persist = (next: InspectionChecklist[]) => {
    if (!writeChecklists(next)) return false;
    setChecklists(next);
    return true;
  };

  const active = checklists.find((checklist) => checklist.id === activeId);

  if (active) {
    return (
      <div className="space-y-6 pb-10">
        <button
          type="button"
          onClick={() => setActiveId(null)}
          className="inline-flex items-center gap-2 text-sm font-bold text-brand-accent hover:text-white transition-colors"
        >
          <ArrowLeft size={16} />
          All inspections
        </button>
        <ChecklistEditor
          checklist={active}
          onChange={(updated) =>
            persist(
              checklists.map((checklist) =>
                checklist.id === updated.id ? updated : checklist,
              ),
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h2 className="flex items-center gap-2 text-2xl sm:text-3xl font-bold tracking-tight text-white">
          <ClipboardCheck className="text-brand-accent" />
          Move-in / Move-out Inspections
        </h2>
        <p className="text-neutral-200/60 mt-1">
          Walk the property together, rate each item, add timestamped photos
          and sign off as tenant and landlord.
        </p>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!propertyLabel.trim()) return;
          const checklist = createChecklist(type, propertyLabel, agreementId);
          if (persist([checklist, ...checklists])) {
            setActiveId(checklist.id);
            setPropertyLabel('');
            setAgreementId('');
          }
        }}
        className="grid gap-4 rounded-3xl border border-white/10 bg-white/5 p-6 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end"
      >
        <label className="text-sm text-neutral-200/60">
          Inspection
          <select
            value={type}
            onChange={(event) => setType(event.target.value as InspectionType)}
            className={INPUT_CLASS}
          >
            <option value="move_in">Move-in</option>
            <option value="move_out">Move-out</option>
          </select>
        </label>
        <label className="text-sm text-neutral-200/60">
          Property
          <input
            required
            value={propertyLabel}
            onChange={(event) => setPropertyLabel(event.target.value)}
            placeholder="Sunset Apartments, Unit 4B"
            className={INPUT_CLASS}
          />
        </label>
        <label className="text-sm text-neutral-200/60">
          Agreement ID (optional)
          <input
            value={agreementId}
            onChange={(event) => setAgreementId(event.target.value)}
            placeholder="AGR-4921"
            className={INPUT_CLASS}
          />
        </label>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 rounded-xl bg-brand-accent px-4 py-2 text-sm font-bold text-slate-900"
        >
          <Plus size={14} /> Start checklist
        </button>
      </form>

      {checklists.length === 0 ? (
        <p className="rounded-3xl border border-white/10 bg-white/5 p-6 text-sm text-neutral-200/60">
          No inspections yet. Start one above when you move in or out.
        </p>
      ) : (
        <ul className="space-y-3">
          {checklists.map((checklist) => {
            const progress = checklistProgress(checklist);
            const signed = isFullySigned(checklist);
            return (
              <li
                key={checklist.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4"
              >
                <button
                  type="button"
                  onClick={() => setActiveId(checklist.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="font-semibold text-white truncate">
                    {INSPECTION_TYPE_LABEL[checklist.type]} ·{' '}
                    {checklist.propertyLabel}
                  </p>
                  <p className="text-xs text-neutral-200/50">
                    {new Date(checklist.createdAt).toLocaleDateString()} ·{' '}
                    {progress.rated}/{progress.total} rated · {progress.photos}{' '}
                    photos
                    {checklist.agreementId
                      ? ` · ${checklist.agreementId}`
                      : ''}
                  </p>
                </button>
                <span
                  className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                    signed
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                  }`}
                >
                  {signed ? 'Signed' : 'In progress'}
                </span>
                {!signed && (
                  <button
                    type="button"
                    onClick={() =>
                      persist(
                        checklists.filter((item) => item.id !== checklist.id),
                      )
                    }
                    aria-label={`Delete ${checklist.propertyLabel} inspection`}
                    className="rounded-lg p-2 text-neutral-200/50 hover:text-rose-400"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
