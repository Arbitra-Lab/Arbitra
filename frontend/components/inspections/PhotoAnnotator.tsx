'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Pencil, Type, Undo2, X } from 'lucide-react';
import {
  CONDITION_RATINGS,
  type ConditionRating,
} from '@/lib/inspections/checklist';

type Point = { x: number; y: number };

type Annotation =
  | { kind: 'stroke'; color: string; points: Point[] }
  | { kind: 'text'; color: string; at: Point; text: string };

interface PhotoAnnotatorProps {
  /** The photo to annotate, as a data URL. */
  source: string;
  initialRating: ConditionRating;
  onCancel: () => void;
  onSave: (result: {
    dataUrl: string;
    rating: ConditionRating;
    annotated: boolean;
  }) => void;
}

const COLORS = ['#ef4444', '#facc15', '#22c55e', '#ffffff'];

/**
 * Draw on a photo or drop text labels to highlight damage, then save the
 * flattened image (#574).
 */
export function PhotoAnnotator({
  source,
  initialRating,
  onCancel,
  onSave,
}: PhotoAnnotatorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef<Point[] | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [tool, setTool] = useState<'draw' | 'text'>('draw');
  const [color, setColor] = useState(COLORS[0]);
  const [label, setLabel] = useState('');
  const [rating, setRating] = useState<ConditionRating>(initialRating);
  const [ready, setReady] = useState(false);

  const redraw = useCallback(
    (extra?: Annotation) => {
      const canvas = canvasRef.current;
      const image = imageRef.current;
      const context = canvas?.getContext('2d');
      if (!canvas || !image || !context) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const lineWidth = Math.max(3, canvas.width / 200);
      const fontSize = Math.max(16, canvas.width / 30);
      for (const annotation of extra ? [...annotations, extra] : annotations) {
        context.strokeStyle = annotation.color;
        context.fillStyle = annotation.color;
        if (annotation.kind === 'stroke') {
          context.lineWidth = lineWidth;
          context.lineCap = 'round';
          context.lineJoin = 'round';
          context.beginPath();
          annotation.points.forEach((point, index) =>
            index === 0
              ? context.moveTo(point.x, point.y)
              : context.lineTo(point.x, point.y),
          );
          context.stroke();
        } else {
          context.font = `bold ${fontSize}px sans-serif`;
          context.lineWidth = fontSize / 6;
          context.strokeStyle = 'rgba(0, 0, 0, 0.75)';
          context.strokeText(annotation.text, annotation.at.x, annotation.at.y);
          context.fillText(annotation.text, annotation.at.x, annotation.at.y);
        }
      }
    },
    [annotations],
  );

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      imageRef.current = image;
      setReady(true);
    };
    image.src = source;
  }, [source]);

  useEffect(() => {
    if (ready) redraw();
  }, [ready, redraw]);

  const toCanvasPoint = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!ready) return;
    const point = toCanvasPoint(event);
    if (tool === 'text') {
      if (!label.trim()) return;
      setAnnotations((previous) => [
        ...previous,
        { kind: 'text', color, at: point, text: label.trim() },
      ]);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = [point];
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current.push(toCanvasPoint(event));
    redraw({ kind: 'stroke', color, points: drawingRef.current });
  };

  const handlePointerUp = () => {
    const points = drawingRef.current;
    drawingRef.current = null;
    if (points && points.length > 1) {
      setAnnotations((previous) => [
        ...previous,
        { kind: 'stroke', color, points },
      ]);
    }
  };

  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return;
    redraw();
    onSave({
      dataUrl: canvas.toDataURL('image/jpeg', 0.8),
      rating,
      annotated: annotations.length > 0,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cancel annotation"
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-black/70"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="annotator-title"
        className="relative flex max-h-[95vh] w-full max-w-4xl flex-col gap-4 overflow-y-auto rounded-3xl border border-white/10 bg-slate-900 p-5 text-white shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="annotator-title" className="text-lg font-bold">
            Annotate photo
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="rounded-lg p-1 text-neutral-200/60 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Annotation tool"
            className="inline-flex rounded-xl border border-white/10 p-1"
          >
            <button
              type="button"
              aria-pressed={tool === 'draw'}
              onClick={() => setTool('draw')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${
                tool === 'draw' ? 'bg-brand-accent text-slate-900' : ''
              }`}
            >
              <Pencil size={12} /> Draw
            </button>
            <button
              type="button"
              aria-pressed={tool === 'text'}
              onClick={() => setTool('text')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${
                tool === 'text' ? 'bg-brand-accent text-slate-900' : ''
              }`}
            >
              <Type size={12} /> Text
            </button>
          </div>
          <div role="group" aria-label="Colour" className="flex gap-1">
            {COLORS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Colour ${option}`}
                aria-pressed={color === option}
                onClick={() => setColor(option)}
                className={`h-7 w-7 rounded-full border-2 ${
                  color === option ? 'border-white' : 'border-transparent'
                }`}
                style={{ backgroundColor: option }}
              />
            ))}
          </div>
          {tool === 'text' && (
            <input
              type="text"
              value={label}
              maxLength={60}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Label, then click the photo"
              aria-label="Annotation text"
              className="min-w-[12rem] flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white"
            />
          )}
          <button
            type="button"
            onClick={() => setAnnotations((previous) => previous.slice(0, -1))}
            disabled={annotations.length === 0}
            className="ml-auto inline-flex items-center gap-1 rounded-xl border border-white/10 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
          >
            <Undo2 size={12} /> Undo
          </button>
        </div>

        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="Photo being annotated"
          className={`max-h-[60vh] w-full touch-none rounded-xl bg-black object-contain ${
            tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
          }`}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="text-sm text-neutral-200/60">
            Condition{' '}
            <select
              value={rating}
              onChange={(event) =>
                setRating(event.target.value as ConditionRating)
              }
              className="ml-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-sm text-white"
            >
              {CONDITION_RATINGS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!ready}
              className="rounded-xl bg-brand-accent px-4 py-2 text-sm font-bold text-slate-900 disabled:opacity-50"
            >
              Save photo
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
