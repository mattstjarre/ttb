import type { PreparedImage } from "./types";

const MAX_EDGE = 1024; // cap long edge -> ~40% fewer image tokens, negligible accuracy loss
const JPEG_QUALITY = 0.92;

// Turn a dropped File (image or single-page PDF) into a resized JPEG ready for
// the vision model. Resizing happens here, client-side, to cut upload size and
// model cost.
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (file.type === "application/pdf") return preparePdf(file);
  if (!file.type.startsWith("image/")) {
    throw new Error("Please upload an image (JPG, PNG, WEBP) or a single-page PDF.");
  }
  const bitmap = await loadBitmap(file);
  return drawToJpeg(bitmap, file.name);
}

async function loadBitmap(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if ("createImageBitmap" in window) {
    return createImageBitmap(file);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image"));
      el.src = url;
    });
    return img as unknown as CanvasImageSource & { width: number; height: number };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawToJpeg(
  source: CanvasImageSource & { width: number; height: number },
  fileName: string
): PreparedImage {
  const { width, height } = source;
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  return {
    base64: dataUrl.split(",")[1],
    mimeType: "image/jpeg",
    previewUrl: dataUrl,
    fileName,
  };
}

// Render the first page of a PDF to an image (COLA artwork is often a PDF).
async function preparePdf(file: File): Promise<PreparedImage> {
  const pdfjs = await import("pdfjs-dist");
  // Bundle the worker locally (no CDN / outbound dependency).
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url
  ).toString();

  const data = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data }).promise;
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2, MAX_EDGE / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  return {
    base64: dataUrl.split(",")[1],
    mimeType: "image/jpeg",
    previewUrl: dataUrl,
    fileName: file.name.replace(/\.pdf$/i, ".jpg"),
  };
}
