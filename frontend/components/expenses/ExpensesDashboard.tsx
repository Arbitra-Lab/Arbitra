'use client';

import { useEffect, useMemo, useState } from 'react';
import { Receipt as ReceiptIcon, Search, Trash2 } from 'lucide-react';
import { notify } from '@/components/ui/toast';
import { ReceiptCapture } from './ReceiptCapture';
import {
  categoryLabel,
  DEFAULT_RECEIPT_FILTERS,
  EXPENSE_CATEGORIES,
  formatMoney,
  formatPeriod,
  formatTotals,
  groupReceipts,
  readReceipts,
  receiptPeriod,
  removeReceipt,
  searchReceipts,
  sumReceipts,
  updateReceiptCategory,
  type ExpenseCategory,
  type Receipt,
  type ReceiptFilters,
} from '@/lib/expenses/receipts';

const controlClass =
  'rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white';

/** Landlord expenses: capture receipts and browse them by period and category. */
export function ExpensesDashboard() {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [filters, setFilters] = useState<ReceiptFilters>(
    DEFAULT_RECEIPT_FILTERS,
  );

  useEffect(() => {
    setReceipts(readReceipts());
  }, []);

  const periods = useMemo(
    () =>
      [...new Set(receipts.map(receiptPeriod))].sort((a, b) =>
        b.localeCompare(a),
      ),
    [receipts],
  );
  const visible = useMemo(
    () => searchReceipts(receipts, filters),
    [receipts, filters],
  );
  const groups = useMemo(() => groupReceipts(visible), [visible]);

  const update = (patch: Partial<ReceiptFilters>) =>
    setFilters((current) => ({ ...current, ...patch }));

  const recategorize = (receipt: Receipt, category: ExpenseCategory) => {
    setReceipts(updateReceiptCategory(receipt.id, category));
    notify.success(`Moved to ${categoryLabel(category)}`);
  };

  const remove = (receipt: Receipt) => {
    setReceipts(removeReceipt(receipt.id));
    notify.success(`Removed receipt from ${receipt.vendor}`);
  };

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Expenses
        </h2>
        <p className="mt-1 text-neutral-200/60">
          Capture maintenance and property expense receipts, and see them by
          category and month.
        </p>
      </div>

      <ReceiptCapture onSaved={setReceipts} />

      <section
        aria-labelledby="receipts-heading"
        className="space-y-4 rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h3
              id="receipts-heading"
              className="text-lg font-bold tracking-tight text-white"
            >
              Receipts
            </h3>
            <p className="text-sm text-neutral-200/60">
              {visible.length} of {receipts.length} receipt
              {receipts.length === 1 ? '' : 's'} ·{' '}
              {formatTotals(sumReceipts(visible))}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="relative">
              <span className="sr-only">Search receipts</span>
              <Search
                size={16}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-200/40"
              />
              <input
                type="search"
                value={filters.query}
                onChange={(event) => update({ query: event.target.value })}
                placeholder="Vendor, notes, amount…"
                className={`${controlClass} pl-9`}
              />
            </label>
            <label>
              <span className="sr-only">Category</span>
              <select
                value={filters.category}
                onChange={(event) =>
                  update({
                    category: event.target.value as ReceiptFilters['category'],
                  })
                }
                className={controlClass}
              >
                <option value="all">All categories</option>
                {EXPENSE_CATEGORIES.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Period</span>
              <select
                value={filters.period}
                onChange={(event) => update({ period: event.target.value })}
                className={controlClass}
              >
                <option value="">All periods</option>
                {periods.map((period) => (
                  <option key={period} value={period}>
                    {formatPeriod(period)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="flex flex-col items-center p-10 text-center">
            <ReceiptIcon
              size={40}
              className="text-neutral-200/40"
              aria-hidden="true"
            />
            <p className="mt-3 font-semibold text-white">
              {receipts.length
                ? 'No receipts match your search'
                : 'No receipts yet'}
            </p>
            <p className="mt-1 text-sm text-neutral-200/60">
              {receipts.length
                ? 'Try another search, category or period.'
                : 'Add your first receipt above.'}
            </p>
          </div>
        ) : (
          groups.map((group) => (
            <section
              key={group.period}
              aria-label={formatPeriod(group.period)}
              className="rounded-2xl border border-white/10 bg-slate-950/30"
            >
              <header className="flex items-center justify-between border-b border-white/5 px-5 py-3">
                <h4 className="font-semibold text-white">
                  {formatPeriod(group.period)}
                </h4>
                <span className="text-sm font-semibold text-neutral-200/80">
                  {formatTotals(group.totals)}
                </span>
              </header>
              <div className="divide-y divide-white/5">
                {group.categories.map((categoryGroup) => (
                  <div key={categoryGroup.category} className="px-5 py-3">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-brand-accent">
                        {categoryLabel(categoryGroup.category)}
                      </p>
                      <span className="text-xs text-neutral-200/60">
                        {formatTotals(categoryGroup.totals)}
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {categoryGroup.receipts.map((receipt) => (
                        <li
                          key={receipt.id}
                          className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-white/5 p-3"
                        >
                          {receipt.imageDataUrl ? (
                            <a
                              href={receipt.imageDataUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open receipt photo from ${receipt.vendor}`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={receipt.imageDataUrl}
                                alt=""
                                className="h-11 w-11 rounded-lg border border-white/10 object-cover"
                              />
                            </a>
                          ) : (
                            <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 text-neutral-200/40">
                              <ReceiptIcon size={18} aria-hidden="true" />
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-white">
                              {receipt.vendor}
                            </p>
                            <p className="truncate text-xs text-neutral-200/50">
                              {new Date(
                                `${receipt.date}T00:00:00`,
                              ).toLocaleDateString()}
                              {receipt.property ? ` · ${receipt.property}` : ''}
                              {receipt.notes ? ` · ${receipt.notes}` : ''}
                            </p>
                          </div>
                          <span className="text-sm font-bold text-white">
                            {formatMoney(receipt.amount, receipt.currency)}
                          </span>
                          <label>
                            <span className="sr-only">
                              Category for {receipt.vendor}
                            </span>
                            <select
                              value={receipt.category}
                              onChange={(event) =>
                                recategorize(
                                  receipt,
                                  event.target.value as ExpenseCategory,
                                )
                              }
                              className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-white"
                            >
                              {EXPENSE_CATEGORIES.map((category) => (
                                <option key={category.id} value={category.id}>
                                  {category.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            onClick={() => remove(receipt)}
                            aria-label={`Remove receipt from ${receipt.vendor}`}
                            className="rounded-lg p-2 text-red-300 hover:bg-red-500/10"
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
      </section>
    </div>
  );
}
