/**
 * Shrinks an oversized JPEG in the browser before it is queued for upload.
 *
 * Full-size phone photos (5-8 MB, 4000+ px) take ~10s to send on a typical
 * uplink and often die mid-transfer. Storefront images are displayed at
 * ~800-1200 px and the server derives its own smaller variants, so pixels
 * beyond SHRINK_MAX_EDGE are never shown.
 *
 * Deliberately conservative: only JPEGs larger than the cap are touched
 * (PNG/WebP may carry transparency), the result is used only if it is
 * actually smaller, and any failure returns the original file unchanged.
 */

export const SHRINK_MAX_EDGE = 2400;
export const SHRINK_JPEG_QUALITY = 0.9;

type EncodableCanvas = {
  getContext(
    id: "2d",
  ): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  toJpeg(): Promise<Blob | null>;
};

function makeCanvas(width: number, height: number): EncodableCanvas {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    return Object.assign(canvas, {
      toJpeg: () =>
        canvas.convertToBlob({
          type: "image/jpeg",
          quality: SHRINK_JPEG_QUALITY,
        }),
    });
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return Object.assign(canvas, {
    toJpeg: () =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", SHRINK_JPEG_QUALITY),
      ),
  });
}

export async function shrinkImageForUpload(file: File): Promise<File> {
  if (file.type !== "image/jpeg" || typeof createImageBitmap === "undefined")
    return file;

  let bitmap: ImageBitmap;
  try {
    // "from-image" bakes the EXIF rotation into the pixels.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }

  try {
    const { width, height } = bitmap;
    const longest = Math.max(width, height);
    if (longest <= SHRINK_MAX_EDGE) return file;

    const scale = SHRINK_MAX_EDGE / longest;
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);

    const blob = await canvas.toJpeg();
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
}
