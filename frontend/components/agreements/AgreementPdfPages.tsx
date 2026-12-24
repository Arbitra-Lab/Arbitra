'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';

// Configure PDF.js worker (same source as the document viewer).
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface AgreementPdfPagesProps {
  url: string;
  onLoaded: (numPages: number) => void;
  onError: () => void;
  onAllPagesRendered: () => void;
}

/**
 * Renders every page of a PDF one under the other, so the reader scrolls
 * through the whole document. Loaded only in the browser.
 */
export default function AgreementPdfPages({
  url,
  onLoaded,
  onError,
  onAllPagesRendered,
}: AgreementPdfPagesProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [width, setWidth] = useState<number>();
  const renderedRef = useRef(new Set<number>());

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setWidth(Math.min(el.clientWidth, 860));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handlePageRendered = (pageNumber: number) => {
    renderedRef.current.add(pageNumber);
    if (numPages > 0 && renderedRef.current.size >= numPages) {
      onAllPagesRendered();
    }
  };

  return (
    <div ref={containerRef} className="w-full">
      <Document
        file={url}
        onLoadSuccess={({ numPages: total }) => {
          renderedRef.current.clear();
          setNumPages(total);
          onLoaded(total);
        }}
        onLoadError={onError}
        loading={
          <p className="py-12 text-center text-sm text-neutral-500">
            Loading agreement…
          </p>
        }
        error=""
      >
        {Array.from({ length: numPages }, (_, index) => (
          <div
            key={index + 1}
            className="mb-4 flex justify-center overflow-hidden rounded-lg bg-white shadow"
          >
            <Page
              pageNumber={index + 1}
              width={width}
              renderTextLayer
              renderAnnotationLayer
              onRenderSuccess={() => handlePageRendered(index + 1)}
            />
          </div>
        ))}
      </Document>
    </div>
  );
}
