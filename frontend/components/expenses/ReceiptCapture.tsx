'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, ScanText, Upload } from 'lucide-react';
import { notify } from '@/components/ui/toast';
import {
  addReceipt,
  EXPENSE_CATEGORIES,
  extractReceiptFields,
  suggestCategory,
  type ExpenseCategory,
  type Receipt,
} from '@/lib/expenses/receipts';
import {
  compressReceiptImage,
  isOcrSupported,
  recognizeReceiptText,
} from '@/lib/expenses/receipt-ocr';

const CURRENCIES = ['USD', 'USDC', 'NGN', 'EUR', 'GBP'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface FormState {
  vendor: string;
  amount: string;
  currency: string;
  date: string;
  category: ExpenseCategory;
  property: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  vendor: '',
  amount: '',
  currency: 'USD',
  date: '',
  category: 'maintenance',
  property: '',
  notes: '',
};

const inputClass =
  'mt-1 w-full rounded-xl border border-white/10 bg-slate-950/40 px-3 py-2 text-sm text-white placeholder:text-neutral-200/30';

/** Take or upload a receipt photo, read it with OCR, then confirm and categorise. */
export function ReceiptCapture({
  onSaved,
}: {
  onSaved: (receipts: Receipt[]) => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [imageDataUrl, setImageDataUrl] = useState<string>();
  const [ocrText, setOcrText] = useState('');
  const [scanning, setScanning] = useState(false);
  const [ocrAvailable, setOcrAvailable] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setOcrAvailable(isOcrSupported());
  }, []);

  const update = (patch: Partial<FormState>) =>
    setForm((current) => ({ ...current, ...patch }));

  /** Fill the form from receipt text, keeping anything the user already typed. */
  const applyText = (text: string) => {
    const fields = extractReceiptFields(text);
    setForm((current) => ({
      ...current,
      vendor: current.vendor || fields.vendor,
      amount:
        current.amount ||
        (fields.amount !== null ? String(fields.amount) : ''),
      currency:
        current.amount || fields.amount === null
          ? current.currency
          : fields.currency,
      date: current.date || fields.date,
      category:
        current.vendor || current.amount
          ? current.category
          : suggestCategory(`${fields.vendor}\n${text}`),
    }));
    return fields;
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (!file.type.startsWith('image/')) {
      setError('Choose a photo of the receipt (JPEG, PNG, HEIC or WebP).');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('That photo is larger than 10 MB. Choose a smaller one.');
      return;
    }

    setScanning(true);
    setForm(EMPTY_FORM);
    try {
      const [preview, text] = await Promise.all([
        compressReceiptImage(file),
        recognizeReceiptText(file),
      ]);
      setImageDataUrl(preview);
      if (text) {
        setOcrText(text);
        const fields = applyText(text);
        const found = [
          fields.vendor && 'vendor',
          fields.amount !== null && 'amount',
          fields.date && 'date',
        ].filter(Boolean);
        if (found.length) {
          notify.success(`Read ${found.join(', ')} from the receipt.`);
        } else {
          notify.info('Could not find receipt details. Please enter them.');
        }
      } else {
        setOcrText('');
        notify.info(
          'Text recognition is not available here. Enter the details, or paste the receipt text below.',
        );
      }
    } finally {
      setScanning(false);
    }
  };

  const reset = () => {
    setForm(EMPTY_FORM);
    setImageDataUrl(undefined);
    setOcrText('');
    setError('');
    if (cameraRef.current) cameraRef.current.value = '';
    if (uploadRef.current) uploadRef.current.value = '';
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = addReceipt({
      vendor: form.vendor,
      amount: Number(form.amount),
      currency: form.currency,
      date: form.date,
      category: form.category,
      property: form.property.trim() || undefined,
      notes: form.notes.trim() || undefined,
      imageDataUrl,
      ocrText: ocrText.trim() || undefined,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (imageDataUrl && !result.receipt.imageDataUrl) {
      notify.warning('Saved without the photo: device storage is full.');
    } else {
      notify.success(`Saved receipt from ${result.receipt.vendor}`);
    }
    onSaved(result.receipts);
    reset();
  };

  return (
    <section
      aria-labelledby="receipt-capture-heading"
      className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl"
    >
      <h3
        id="receipt-capture-heading"
        className="text-lg font-bold tracking-tight text-white"
      >
        Add a receipt
      </h3>
      <p className="mt-1 text-sm text-neutral-200/60">
        Take a photo or upload one.{' '}
        {ocrAvailable
          ? 'We read the date, amount and vendor for you to check.'
          : 'Then enter the date, amount and vendor, or paste the receipt text to fill them in.'}
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-accent px-4 py-2 text-sm font-semibold text-white"
        >
          <Camera size={16} aria-hidden="true" /> Take photo
        </button>
        <button
          type="button"
          onClick={() => uploadRef.current?.click()}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-white"
        >
          <Upload size={16} aria-hidden="true" /> Upload
        </button>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Take a photo of the receipt"
          className="sr-only"
          onChange={(event) => handleFile(event.target.files?.[0])}
        />
        <input
          ref={uploadRef}
          type="file"
          accept="image/*"
          aria-label="Upload a receipt image"
          className="sr-only"
          onChange={(event) => handleFile(event.target.files?.[0])}
        />
      </div>

      {scanning && (
        <p
          role="status"
          className="mt-4 inline-flex items-center gap-2 text-sm text-neutral-200/70"
        >
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          Reading receipt…
        </p>
      )}

      <form
        onSubmit={submit}
        className="mt-5 grid gap-5 lg:grid-cols-[200px_1fr]"
      >
        <div>
          {imageDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageDataUrl}
              alt="Receipt preview"
              className="max-h-72 w-full rounded-2xl border border-white/10 object-contain"
            />
          ) : (
            <div className="flex h-48 items-center justify-center rounded-2xl border-2 border-dashed border-white/10 text-sm text-neutral-200/40">
              No photo yet
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm text-neutral-200/80">
            Vendor *
            <input
              value={form.vendor}
              onChange={(event) => update({ vendor: event.target.value })}
              placeholder="e.g. City Plumbing Ltd"
              className={inputClass}
            />
          </label>
          <label className="text-sm text-neutral-200/80">
            Date *
            <input
              type="date"
              value={form.date}
              onChange={(event) => update({ date: event.target.value })}
              className={inputClass}
            />
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="text-sm text-neutral-200/80">
              Amount *
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={form.amount}
                onChange={(event) => update({ amount: event.target.value })}
                className={inputClass}
              />
            </label>
            <label className="text-sm text-neutral-200/80">
              Currency
              <select
                value={form.currency}
                onChange={(event) => update({ currency: event.target.value })}
                className={inputClass}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="text-sm text-neutral-200/80">
            Category *
            <select
              value={form.category}
              onChange={(event) =>
                update({ category: event.target.value as ExpenseCategory })
              }
              className={inputClass}
            >
              {EXPENSE_CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-neutral-200/80">
            Property
            <input
              value={form.property}
              onChange={(event) => update({ property: event.target.value })}
              placeholder="Optional"
              className={inputClass}
            />
          </label>
          <label className="text-sm text-neutral-200/80">
            Notes
            <input
              value={form.notes}
              onChange={(event) => update({ notes: event.target.value })}
              placeholder="Optional"
              className={inputClass}
            />
          </label>

          <details
            className="sm:col-span-2"
            open={!ocrAvailable && Boolean(imageDataUrl)}
          >
            <summary className="cursor-pointer text-sm font-semibold text-neutral-200/80">
              Receipt text
            </summary>
            <textarea
              value={ocrText}
              onChange={(event) => setOcrText(event.target.value)}
              rows={5}
              placeholder="Text read from the receipt appears here. You can also paste it."
              aria-label="Receipt text"
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => {
                if (!ocrText.trim()) return;
                const fields = applyText(ocrText);
                if (!fields.vendor && fields.amount === null && !fields.date) {
                  notify.info('No date, amount or vendor found in that text.');
                }
              }}
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <ScanText size={14} aria-hidden="true" /> Fill in from text
            </button>
          </details>

          {error && (
            <p
              role="alert"
              className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300 sm:col-span-2"
            >
              {error}
            </p>
          )}

          <div className="flex justify-end gap-3 sm:col-span-2">
            <button
              type="button"
              onClick={reset}
              className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-white"
            >
              Clear
            </button>
            <button
              type="submit"
              disabled={scanning}
              className="rounded-xl bg-brand-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              Save receipt
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
