import type { ImageOptimizeRule } from '@/lib/domain';

// Browser-only: shrinks an image to the rule's long edge and re-encodes it
// before upload, so a 50MB camera original reaches storage as ~1MB.
//
// Output format follows the content, never the other way around:
//   · Opaque images → JPEG. These files are downloaded by influencers and
//     re-uploaded to arbitrary blog editors, where JPEG is accepted everywhere.
//   · Images with any transparent pixel → PNG (lossless). Flattening onto a
//     background would change what the image shows, so transparency is kept
//     and only the resolution is reduced.
//
// GIFs pass through untouched (re-encoding would drop the animation), and so
// do images already small enough (see keepOriginalBelowBytes). Throws when
// the browser cannot decode the file or the result cannot be brought under
// maxBytes; callers surface that as a per-file failure.
const JPEG_QUALITY_STEPS = [0.85, 0.75, 0.65];
// PNG has no quality knob, and lowering color depth would alter pixels — so a
// too-heavy transparent image steps down in resolution instead.
const PNG_SCALE_STEPS = [1, 0.75, 0.5];

export async function optimizeImageForUpload(file: File, rule: ImageOptimizeRule): Promise<File> {
  if (file.type === 'image/gif') return file;

  // 'from-image' applies EXIF orientation, so portrait phone shots stay upright
  // once the EXIF block is gone from the re-encoded file.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const longEdge = Math.max(bitmap.width, bitmap.height);
    const fitsAlready = longEdge <= rule.maxLongEdge;
    if (fitsAlready && file.size <= rule.keepOriginalBelowBytes) return file;

    const scale = Math.min(1, rule.maxLongEdge / longEdge);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = drawResized(bitmap, bitmap.width, bitmap.height, width, height);

    try {
      // JPEG sources cannot carry alpha, so skip the pixel scan for them.
      const transparent = file.type !== 'image/jpeg' && hasTransparency(canvas);
      const blob = transparent
        ? await encodePngWithinLimit(canvas, rule.maxBytes)
        : await encodeJpegWithinLimit(canvas, rule.maxBytes);
      // A re-encode that came out heavier than an original which already fit
      // is pure loss — keep the original.
      if (fitsAlready && file.size <= rule.maxBytes && blob.size >= file.size) return file;
      return new File([blob], replaceExtension(file.name, transparent ? 'png' : 'jpg'), {
        type: blob.type,
        lastModified: file.lastModified,
      });
    } finally {
      releaseCanvas(canvas);
    }
  } finally {
    bitmap.close();
  }
}

async function encodeJpegWithinLimit(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob> {
  for (const quality of JPEG_QUALITY_STEPS) {
    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (blob.size <= maxBytes) return blob;
  }
  throw new Error('optimized JPEG still exceeds maxBytes');
}

async function encodePngWithinLimit(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob> {
  for (const step of PNG_SCALE_STEPS) {
    const target =
      step === 1
        ? canvas
        : drawResized(
            canvas,
            canvas.width,
            canvas.height,
            Math.max(1, Math.round(canvas.width * step)),
            Math.max(1, Math.round(canvas.height * step)),
          );
    try {
      const blob = await canvasToBlob(target, 'image/png');
      if (blob.size <= maxBytes) return blob;
    } finally {
      if (target !== canvas) releaseCanvas(target);
    }
  }
  throw new Error('optimized PNG still exceeds maxBytes');
}

// True when any pixel is not fully opaque. Runs on the already-resized canvas
// (≤ maxLongEdge²), so the scan stays cheap even for huge originals.
function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const { data } = getContext(canvas).getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) return true;
  }
  return false;
}

// Halve repeatedly until within 2x of the target, then draw the final size.
// A single large-ratio drawImage (e.g. 8000px → 2048px) samples too few source
// pixels and aliases fine detail; Firefox also ignores imageSmoothingQuality.
// Canvases start fully transparent, so alpha survives every step.
function drawResized(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
): HTMLCanvasElement {
  let current = source;
  let currentWidth = sourceWidth;
  let currentHeight = sourceHeight;
  let intermediate: HTMLCanvasElement | null = null;

  while (currentWidth / 2 >= width && currentHeight / 2 >= height) {
    const halfWidth = Math.round(currentWidth / 2);
    const halfHeight = Math.round(currentHeight / 2);
    const next = createCanvas(halfWidth, halfHeight);
    getContext(next).drawImage(current, 0, 0, halfWidth, halfHeight);
    if (intermediate) releaseCanvas(intermediate);
    intermediate = next;
    current = next;
    currentWidth = halfWidth;
    currentHeight = halfHeight;
  }

  const output = createCanvas(width, height);
  getContext(output).drawImage(current, 0, 0, width, height);
  if (intermediate) releaseCanvas(intermediate);
  return output;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function getContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas context unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

// Safari keeps canvas backing stores alive until GC; shrinking to 0 frees the
// memory immediately, which matters when 25 photos go through in a row.
function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('canvas encode failed'))),
      type,
      quality,
    );
  });
}

function replaceExtension(name: string, ext: string): string {
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name}.${ext}`;
}
