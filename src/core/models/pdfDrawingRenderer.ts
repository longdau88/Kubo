const workerSrcUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export interface PdfRenderedPage {
  pageNumber: number;
  pageCount: number;
  width: number;
  height: number;
  aspectRatio: number;
  dataUrl: string;
}

let workerConfigured = false;

/**
 * Renders any page (1-indexed) of an engineering PDF drawing (e.g. Phong-may-chu_BV-01-07_v3.pdf)
 * into a crisp PNG Data URL for Kubo Floorplan Import & Blueprint Underlay.
 */
export async function renderPdfFilePageToImage(
  fileOrBuffer: File | ArrayBuffer,
  pageNumber = 1,
  maxEdgePx = 2200
): Promise<PdfRenderedPage> {
  const pdfjs = await import('pdfjs-dist');
  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrcUrl;
    workerConfigured = true;
  }

  const rawBuffer =
    fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();
  // Clone slice so pdf.js worker transfer doesn't detach caller's cached ArrayBuffer across page switches
  const dataCopy = new Uint8Array(rawBuffer.slice(0));

  const loadingTask = pdfjs.getDocument({ data: dataCopy });
  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = pdfDoc.numPages;
    const safePageNum = Math.max(1, Math.min(pageCount, Math.floor(pageNumber)));
    const page = await pdfDoc.getPage(safePageNum);

    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(3.5, Math.max(1.2, maxEdgePx / Math.max(baseViewport.width, baseViewport.height)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Trình duyệt không hỗ trợ Canvas 2D để render PDF.');
    }

    // Crisp white paper background behind vector CAD PDFs
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const dataUrl = canvas.toDataURL('image/png');
    return {
      pageNumber: safePageNum,
      pageCount,
      width: canvas.width,
      height: canvas.height,
      aspectRatio: canvas.width / Math.max(1, canvas.height),
      dataUrl,
    };
  } finally {
    await loadingTask.destroy();
  }
}
