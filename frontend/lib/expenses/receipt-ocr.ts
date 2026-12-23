/**
 * On-device OCR for receipt photos.
 *
 * Uses the browser Shape Detection API (`TextDetector`) where it exists
 * (Chromium-based browsers, including Android Chrome). Where it does not,
 * `recognizeReceiptText` returns null and the user pastes or types the
 * receipt details instead; the same parser handles pasted text.
 */

interface DetectedText {
  rawValue: string;
  boundingBox: DOMRectReadOnly;
}

interface TextDetectorInstance {
  detect(image: ImageBitmapSource): Promise<DetectedText[]>;
}

type TextDetectorConstructor = new () => TextDetectorInstance;

function getTextDetector(): TextDetectorConstructor | null {
  if (typeof window === 'undefined') return null;
  const detector = (window as unknown as { TextDetector?: unknown })
    .TextDetector;
  return typeof detector === 'function'
    ? (detector as TextDetectorConstructor)
    : null;
}

export function isOcrSupported(): boolean {
  return getTextDetector() !== null;
}

/** Join detected words into lines, top to bottom, left to right. */
function toLines(blocks: DetectedText[]): string {
  const sorted = [...blocks].sort(
    (a, b) => a.boundingBox.top - b.boundingBox.top,
  );
  const lines: DetectedText[][] = [];
  sorted.forEach((block) => {
    const line = lines.at(-1);
    const reference = line?.[0]?.boundingBox;
    if (
      line &&
      reference &&
      Math.abs(block.boundingBox.top - reference.top) <
        Math.max(reference.height, block.boundingBox.height) / 2
    ) {
      line.push(block);
    } else {
      lines.push([block]);
    }
  });
  return lines
    .map((line) =>
      line
        .sort((a, b) => a.boundingBox.left - b.boundingBox.left)
        .map((block) => block.rawValue)
        .join(' '),
    )
    .join('\n');
}

/** Read the text on a receipt image, or null when OCR is unavailable or finds nothing. */
export async function recognizeReceiptText(
  file: Blob,
): Promise<string | null> {
  const Detector = getTextDetector();
  if (!Detector || !file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const blocks = await new Detector().detect(bitmap);
      const text = toLines(blocks).trim();
      return text || null;
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

/** Downscale an image to a JPEG data URL small enough to keep on the device. */
export async function compressReceiptImage(
  file: Blob,
  maxSize = 1024,
  quality = 0.7,
): Promise<string | undefined> {
  if (!file.type.startsWith('image/') || typeof document === 'undefined') {
    return undefined;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas
      .getContext('2d')
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return undefined;
  }
}
