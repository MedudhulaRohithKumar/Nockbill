import api from '../api/client';

export interface PdfViewerPayload {
  blob?: Blob;
  blobUrl: string;
  filename: string;
  title?: string;
}

type PdfViewerListener = (payload: PdfViewerPayload) => void;
let activeViewerListener: PdfViewerListener | null = null;

/** Subscribe a singleton UI modal (PdfViewerModal) to render PDFs inline inside the app. */
export function subscribePdfViewer(listener: PdfViewerListener): () => void {
  activeViewerListener = listener;
  return () => {
    if (activeViewerListener === listener) {
      activeViewerListener = null;
    }
  };
}

export function hasInbuiltPdfViewer(): boolean {
  return activeViewerListener !== null;
}

export function openInbuiltPdfViewer(payload: PdfViewerPayload): boolean {
  if (!activeViewerListener) return false;
  activeViewerListener(payload);
  return true;
}

function extractFilenameFromHeader(disposition?: string | null): string | null {
  if (!disposition) return null;
  const match = /filename="?([^";\r\n]+)"?/i.exec(disposition);
  return match?.[1]?.trim() || null;
}

export async function fetchVerifiedPdfBlob(
  apiPath: string,
  fallbackFilename: string,
  params?: Record<string, unknown>
): Promise<{ blob: Blob; filename: string }> {
  const cleanPath = apiPath.startsWith('/api/') ? apiPath.slice(4) : apiPath;
  const res = await api.get(cleanPath, {
    params,
    responseType: 'blob',
  });

  const rawBlob: Blob =
    res.data instanceof Blob ? res.data : new Blob([res.data], { type: 'application/pdf' });

  const headerSlice = new Uint8Array(await rawBlob.slice(0, 5).arrayBuffer());
  const magic = String.fromCharCode(...headerSlice);
  if (magic !== '%PDF-') {
    throw new Error('Server did not return a valid PDF document.');
  }

  const pdfBlob =
    rawBlob.type === 'application/pdf'
      ? rawBlob
      : new Blob([rawBlob], { type: 'application/pdf' });

  const serverName = extractFilenameFromHeader(
    (res.headers as Record<string, string | undefined>)?.['content-disposition']
  );
  return {
    blob: pdfBlob,
    filename: serverName || fallbackFilename,
  };
}

export async function fetchPdfFileForShare(
  apiPath: string,
  fallbackFilename: string,
  params?: Record<string, unknown>
): Promise<{ file: File; blob: Blob; filename: string }> {
  const { blob, filename } = await fetchVerifiedPdfBlob(apiPath, fallbackFilename, params);
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { file, blob, filename };
}

export function triggerPdfBlobDownload(blobUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Fetch an authenticated ReportLab PDF from the backend, verify its `%PDF-` header,
 * and download it directly to disk without ever calling global screen print.
 */
export async function downloadPdfFromApi(
  apiPath: string,
  fallbackFilename: string,
  params?: Record<string, unknown>
): Promise<void> {
  const { blob, filename } = await fetchVerifiedPdfBlob(apiPath, fallbackFilename, params);
  const blobUrl = window.URL.createObjectURL(blob);
  try {
    triggerPdfBlobDownload(blobUrl, filename);
  } finally {
    window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000);
  }
}

/**
 * Fetch an authenticated ReportLab PDF and display it inside NockBill's inbuilt PDF Viewer
 * (which provides Print, Download, and Open in Browser controls).
 * Falls back to a browser tab / download only when the inbuilt viewer is not mounted.
 */
export async function previewPdfFromApi(
  apiPath: string,
  fallbackFilename: string,
  params?: Record<string, unknown>,
  title?: string
): Promise<void> {
  const { blob, filename } = await fetchVerifiedPdfBlob(apiPath, fallbackFilename, {
    ...(params || {}),
    inline: true,
  });
  const blobUrl = window.URL.createObjectURL(blob);
  const openedInModal = openInbuiltPdfViewer({ blob, blobUrl, filename, title });
  if (openedInModal) {
    return;
  }
  const openedTab = window.open(blobUrl, '_blank', 'noopener');
  if (!openedTab) {
    triggerPdfBlobDownload(blobUrl, filename);
  }
  window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 120_000);
}

/**
 * Print/Preview helper wired to the inbuilt PDF viewer (with browser-tab fallback).
 */
export async function openPdfForPrintFromApi(
  apiPath: string,
  fallbackFilename: string,
  params?: Record<string, unknown>,
  title?: string
): Promise<void> {
  await previewPdfFromApi(apiPath, fallbackFilename, params, title);
}
