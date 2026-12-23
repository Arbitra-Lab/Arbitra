'use client';

import { useMemo } from 'react';
import { encodeQr, qrToSvgString } from '@/lib/qr/qrcode';

interface QrCodeProps {
  value: string;
  /** Rendered width and height in pixels. */
  size?: number;
  label?: string;
  className?: string;
}

/** Renders text as a scannable QR code (inline SVG, no network request). */
export function QrCode({
  value,
  size = 192,
  label = 'QR code',
  className,
}: QrCodeProps) {
  const svg = useMemo(() => {
    try {
      return qrToSvgString(encodeQr(value));
    } catch {
      return null;
    }
  }, [value]);

  if (!svg) {
    return (
      <p className="text-sm text-neutral-200/60">
        This link is too long for a QR code.
      </p>
    );
  }

  return (
    <div
      role="img"
      aria-label={label}
      className={className}
      style={{ width: size, height: size }}
      // The SVG is generated locally from the encoded matrix only.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** Returns the QR code for a value as an SVG data URL, for downloads. */
export function qrCodeDataUrl(value: string): string | null {
  try {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      qrToSvgString(encodeQr(value)),
    )}`;
  } catch {
    return null;
  }
}
