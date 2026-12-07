import React, { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileText, Printer, X } from 'lucide-react';
import {
  PdfViewerPayload,
  subscribePdfViewer,
  triggerPdfBlobDownload,
} from '../../utils/pdfExport';

/**
 * Inbuilt PDF Viewer Modal for reports, invoices, registers, and statements.
 * Renders authenticated Blob PDFs inside an isolated iframe with Open in Browser,
 * Print, and Download actions—eliminating forced tab redirects while preserving browser preview.
 */
export const PdfViewerModal: React.FC = () => {
  const [viewer, setViewer] = useState<PdfViewerPayload | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const previousUrlRef = useRef<string | null>(null);

  const closeViewer = () => {
    setViewer((current) => {
      if (current?.blobUrl) {
        window.setTimeout(() => window.URL.revokeObjectURL(current.blobUrl), 1000);
      }
      return null;
    });
  };

  useEffect(() => {
    const unsubscribe = subscribePdfViewer((payload) => {
      if (previousUrlRef.current && previousUrlRef.current !== payload.blobUrl) {
        const oldUrl = previousUrlRef.current;
        window.setTimeout(() => window.URL.revokeObjectURL(oldUrl), 1000);
      }
      previousUrlRef.current = payload.blobUrl;
      setViewer(payload);
    });
    return () => {
      unsubscribe();
      if (previousUrlRef.current) {
        window.URL.revokeObjectURL(previousUrlRef.current);
        previousUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!viewer) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeViewer();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewer]);

  if (!viewer) return null;

  const handleOpenInBrowser = () => {
    const targetUrl = viewer.blob ? window.URL.createObjectURL(viewer.blob) : viewer.blobUrl;
    const tab = window.open(targetUrl, '_blank', 'noopener');
    if (!tab) {
      triggerPdfBlobDownload(targetUrl, viewer.filename);
      if (viewer.blob) {
        window.setTimeout(() => window.URL.revokeObjectURL(targetUrl), 60_000);
      }
    }
  };

  const handleDownload = () => {
    triggerPdfBlobDownload(viewer.blobUrl, viewer.filename);
  };

  const handlePrintFrame = () => {
    try {
      const frameWin = iframeRef.current?.contentWindow;
      if (frameWin) {
        frameWin.focus();
        frameWin.print();
        return;
      }
    } catch {
      // Fallback to browser tab when PDF plugin restricts scripted print
    }
    handleOpenInBrowser();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inbuilt-pdf-viewer-title"
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-6xl h-[92dvh] flex flex-col overflow-hidden">
        {/* Top Toolbar */}
        <div className="px-3 sm:px-5 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 id="inbuilt-pdf-viewer-title" className="text-xs sm:text-sm font-bold text-white truncate">
                {viewer.title || 'NockBill Document Viewer'}
              </h2>
              <p className="text-[10px] font-mono text-emerald-300 truncate max-w-[210px] sm:max-w-md">
                {viewer.filename}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleOpenInBrowser}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Open this PDF in a dedicated browser tab"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in Browser</span>
            </button>
            <button
              type="button"
              onClick={handlePrintFrame}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Print this PDF document"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Save PDF file to disk"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
            <button
              type="button"
              aria-label="Close PDF Viewer"
              onClick={closeViewer}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer ml-0.5"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Embedded PDF Viewport */}
        <div className="flex-1 min-h-0 bg-slate-100 dark:bg-slate-950 relative flex flex-col">
          <iframe
            ref={iframeRef}
            src={viewer.blobUrl}
            title={viewer.title || viewer.filename}
            className="w-full flex-1 border-0 bg-white dark:bg-slate-900"
          />
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
            <span>
              Inbuilt PDF Preview active • If a mobile browser hides inline PDF frames, tap{' '}
              <strong>Open in Browser</strong> or <strong>Download</strong> above.
            </span>
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">ESC to close</span>
          </div>
        </div>
      </div>
    </div>
  );
};
