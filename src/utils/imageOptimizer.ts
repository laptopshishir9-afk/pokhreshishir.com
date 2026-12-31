// Utility to compress and optimize uploaded images so they load instantly
// and fit cleanly within Cloud Firestore's 1 MiB (1,048,576 byte) document limit
// even when two images share the same document (`site_media/default`, `site_settings/profile`).

export const MAX_DUAL_MEDIA_FIELD_LENGTH = 450000;
export const MAX_COMBINED_MEDIA_BYTES = 900000;
export const MAX_PROFILE_DOCUMENT_BYTES = 950000;
export const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB safety limit before decoding

const QUALITY_STEPS = [0.75, 0.65, 0.55, 0.45, 0.35];
const SCALE_STEP = 0.8;
const MAX_SCALE_PASSES = 5;
const MIN_DIMENSION = 64;
const JPEG_BACKGROUND_COLOR = '#FFFFFF';
const ALLOWED_UPLOAD_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_OUTPUT_DATA_URL_REGEX = /^data:image\/(jpeg|png|webp);base64,.+$/;

type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export function getUtf8ByteLength(value: string): number {
  if (!value) return 0;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(value).length;
  }
  return unescape(encodeURIComponent(value)).length;
}

function detectImageMimeFromBytes(bytes: Uint8Array): SupportedImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'image/webp';
  }
  return null;
}

function detectImageMimeFromDataUrl(dataUrl: string): SupportedImageMime | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1 || !dataUrl.startsWith('data:')) return null;
  const headerMeta = dataUrl.slice(5, commaIdx).toLowerCase();
  if (!headerMeta.includes(';base64')) return null;

  const base64Sample = dataUrl.slice(commaIdx + 1, commaIdx + 33).replace(/\s+/g, '');
  if (!base64Sample) return null;

  try {
    const padded = base64Sample.slice(0, Math.floor(base64Sample.length / 4) * 4);
    if (!padded) return null;
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return detectImageMimeFromBytes(bytes);
  } catch {
    return null;
  }
}

async function sniffFileHeaderMime(file: File): Promise<SupportedImageMime | null> {
  if (typeof file.slice !== 'function') return null;
  try {
    const headerBlob = file.slice(0, 16);
    if (typeof headerBlob.arrayBuffer !== 'function') return null;
    const buffer = await headerBlob.arrayBuffer();
    return detectImageMimeFromBytes(new Uint8Array(buffer));
  } catch {
    return null;
  }
}

function fitsWithinLimit(dataUrl: string, maxDataUrlLength: number): boolean {
  return (
    VALID_OUTPUT_DATA_URL_REGEX.test(dataUrl) &&
    dataUrl.length <= maxDataUrlLength &&
    getUtf8ByteLength(dataUrl) <= maxDataUrlLength
  );
}

function hasTransparentPixels(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): boolean {
  try {
    const imageData = ctx.getImageData(0, 0, w, h);
    const pixels = imageData.data;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] < 255) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function computeFittedDimensions(
  srcW: number,
  srcH: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  const safeMaxW = Math.max(1, Number.isFinite(maxWidth) ? maxWidth : 500);
  const safeMaxH = Math.max(1, Number.isFinite(maxHeight) ? maxHeight : 500);
  const scale = Math.min(1, safeMaxW / srcW, safeMaxH / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export function optimizeImageForUpload(
  file: File,
  maxWidth = 500,
  maxHeight = 500,
  quality = 0.8,
  maxDataUrlLength = MAX_DUAL_MEDIA_FIELD_LENGTH
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No image file was selected.'));
      return;
    }
    if (!Number.isFinite(maxDataUrlLength) || maxDataUrlLength <= 0) {
      reject(new Error('Invalid image size limit configuration.'));
      return;
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
      reject(new Error('The selected image file is empty.'));
      return;
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      reject(
        new Error(
          `Image file is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed file size is ${Math.round(MAX_RAW_IMAGE_BYTES / (1024 * 1024))} MB.`
        )
      );
      return;
    }

    const declaredMime = (file.type || '').trim().toLowerCase();
    if (declaredMime && !ALLOWED_UPLOAD_MIME_TYPES.has(declaredMime)) {
      reject(new Error('Only JPEG, PNG, and WebP images are supported.'));
      return;
    }

    const processWithVerifiedMime = (headerMime: SupportedImageMime | null) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const rawResult = e.target?.result;
        if (typeof rawResult !== 'string' || !rawResult.startsWith('data:')) {
          reject(new Error('The selected file is not a valid image or appears to be corrupted.'));
          return;
        }

        const verifiedMime = headerMime ?? detectImageMimeFromDataUrl(rawResult);
        if (!verifiedMime) {
          reject(
            new Error(
              'Only valid JPEG, PNG, and WebP image files are supported. The file may be unsupported or corrupted.'
            )
          );
          return;
        }

        const commaIdx = rawResult.indexOf(',');
        if (commaIdx === -1) {
          reject(new Error('The selected file is not a valid image or appears to be corrupted.'));
          return;
        }
        const safeDataUrl = `data:${verifiedMime};base64,${rawResult.slice(commaIdx + 1)}`;

        const img = new Image();
        img.onload = () => {
          const srcW = img.naturalWidth || img.width;
          const srcH = img.naturalHeight || img.height;
          if (!Number.isFinite(srcW) || !Number.isFinite(srcH) || srcW <= 0 || srcH <= 0) {
            reject(
              new Error('The selected file is not a valid image or appears to be corrupted.')
            );
            return;
          }

          const { width, height } = computeFittedDimensions(srcW, srcH, maxWidth, maxHeight);
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Image optimization is unavailable in this browser context.'));
            return;
          }

          const drawTransparent = (w: number, h: number) => {
            canvas.width = w;
            canvas.height = h;
            ctx.clearRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
          };

          const renderJpeg = (w: number, h: number, q: number): string => {
            canvas.width = w;
            canvas.height = h;
            // Use an intentional consistent white background when flattening to JPEG
            ctx.fillStyle = JPEG_BACKGROUND_COLOR;
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            return canvas.toDataURL('image/jpeg', q);
          };

          const renderPng = (w: number, h: number): string => {
            drawTransparent(w, h);
            return canvas.toDataURL('image/png');
          };

          const renderWebp = (w: number, h: number, q: number): string => {
            drawTransparent(w, h);
            return canvas.toDataURL('image/webp', q);
          };

          const initialQuality = Number.isFinite(quality)
            ? Math.max(0.1, Math.min(1, quality))
            : 0.8;

          const checkAlpha = verifiedMime === 'image/png' || verifiedMime === 'image/webp';
          let preserveAlpha = false;
          if (checkAlpha) {
            drawTransparent(width, height);
            preserveAlpha = hasTransparentPixels(ctx, width, height);
          }

          // For transparent PNG/WebP images (such as school logos), preserve transparency first
          if (preserveAlpha) {
            const pngInitial = renderPng(width, height);
            if (fitsWithinLimit(pngInitial, maxDataUrlLength)) {
              resolve(pngInitial);
              return;
            }

            // Try downscaling PNG while preserving exact aspect ratio and transparency
            for (let pass = 0; pass < MAX_SCALE_PASSES; pass++) {
              const scale = Math.pow(SCALE_STEP, pass + 1);
              const nextW = Math.max(1, Math.round(width * scale));
              const nextH = Math.max(1, Math.round(height * scale));
              if (Math.max(nextW, nextH) < MIN_DIMENSION) break;

              const pngScaled = renderPng(nextW, nextH);
              if (fitsWithinLimit(pngScaled, maxDataUrlLength)) {
                resolve(pngScaled);
                return;
              }
            }

            // If PNG stays over budget, try alpha-capable WebP compression before JPEG fallback
            const webpQualities = [initialQuality, ...QUALITY_STEPS.filter((q) => q < initialQuality)];
            for (const q of webpQualities) {
              const webpCandidate = renderWebp(width, height, q);
              if (
                webpCandidate.startsWith('data:image/webp;base64,') &&
                fitsWithinLimit(webpCandidate, maxDataUrlLength)
              ) {
                resolve(webpCandidate);
                return;
              }
            }

            for (let pass = 0; pass < MAX_SCALE_PASSES; pass++) {
              const scale = Math.pow(SCALE_STEP, pass + 1);
              const nextW = Math.max(1, Math.round(width * scale));
              const nextH = Math.max(1, Math.round(height * scale));
              if (Math.max(nextW, nextH) < MIN_DIMENSION) break;

              for (const q of QUALITY_STEPS) {
                const webpScaled = renderWebp(nextW, nextH, q);
                if (
                  webpScaled.startsWith('data:image/webp;base64,') &&
                  fitsWithinLimit(webpScaled, maxDataUrlLength)
                ) {
                  resolve(webpScaled);
                  return;
                }
              }
            }
          }

          // Standard JPEG optimization (intentional white background, quality steps, aspect-ratio scaling)
          let dataUrl = renderJpeg(width, height, initialQuality);
          if (fitsWithinLimit(dataUrl, maxDataUrlLength)) {
            resolve(dataUrl);
            return;
          }

          for (const q of QUALITY_STEPS) {
            if (q >= initialQuality) continue;
            dataUrl = renderJpeg(width, height, q);
            if (fitsWithinLimit(dataUrl, maxDataUrlLength)) {
              resolve(dataUrl);
              return;
            }
          }

          for (let pass = 0; pass < MAX_SCALE_PASSES; pass++) {
            const scale = Math.pow(SCALE_STEP, pass + 1);
            const nextW = Math.max(1, Math.round(width * scale));
            const nextH = Math.max(1, Math.round(height * scale));
            if (Math.max(nextW, nextH) < MIN_DIMENSION) break;

            for (const q of QUALITY_STEPS) {
              dataUrl = renderJpeg(nextW, nextH, q);
              if (fitsWithinLimit(dataUrl, maxDataUrlLength)) {
                resolve(dataUrl);
                return;
              }
            }
          }

          reject(
            new Error(
              `Could not compress image under ${Math.round(maxDataUrlLength / 1000)} KB for Firestore.`
            )
          );
        };

        img.onerror = () =>
          reject(new Error('The selected file is not a valid image or appears to be corrupted.'));
        img.src = safeDataUrl;
      };

      reader.onerror = () => reject(new Error('Failed to read the selected image file.'));
      reader.readAsDataURL(file);
    };

    if (typeof file.slice === 'function') {
      sniffFileHeaderMime(file)
        .then((headerMime) => {
          if (headerMime === null && typeof file.slice(0, 16).arrayBuffer === 'function') {
            reject(
              new Error(
                'Only valid JPEG, PNG, and WebP image files are supported. The file may be unsupported or corrupted.'
              )
            );
            return;
          }
          processWithVerifiedMime(headerMime);
        })
        .catch(() => processWithVerifiedMime(null));
    } else {
      processWithVerifiedMime(null);
    }
  });
}
