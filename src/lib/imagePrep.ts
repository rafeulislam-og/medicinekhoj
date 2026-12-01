/**
 * Client-side package image crop, rotation, tilt correction, multi-variant contrast/adaptive preprocessing,
 * and Laplacian blur detection. Pure pixel math functions are exported separately for deterministic unit testing.
 */

export type RotationDeg = 0 | 90 | 180 | 270;

/** Inset percentages (0–40%) trimmed from each edge before rotation. */
export interface CropInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const DEFAULT_CROP: CropInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export const clampInset = (v: number) => Math.max(0, Math.min(40, Math.round(v)));
export const clampTilt = (v: number) => Math.max(-15, Math.min(15, Math.round(v * 2) / 2));

/** Computes variance of the 3x3 discrete Laplacian operator on an 8-bit grayscale buffer. Low values (< 38) indicate blur/flatness. */
export function laplacianSharpness(gray: Uint8ClampedArray, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return Math.max(0, sumSq / n - mean * mean);
}

/** Stretches 1st–99th percentile grayscale intensities to [0, 255] to improve OCR on low-contrast or shadowed packaging. */
export function applyAutocontrast(gray: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length);
  if (!gray.length) return out;
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const loTarget = Math.floor(gray.length * 0.01);
  const hiTarget = Math.ceil(gray.length * 0.99);
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= loTarget) {
      lo = i;
      break;
    }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= hiTarget) {
      hi = i;
      break;
    }
  }
  const span = hi - lo;
  if (span < 12) {
    out.set(gray);
    return out;
  }
  for (let i = 0; i < gray.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round(((gray[i] - lo) * 255) / span)));
  }
  return out;
}

/** Mild 3x3 unsharp mask to crisp up slightly soft package lettering without harsh ringing. */
export function applyUnsharpMask(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  amount = 0.55,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length);
  if (width < 3 || height < 3) {
    out.set(gray);
    return out;
  }
  out.set(gray);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const blur =
        (gray[idx - width - 1] +
          2 * gray[idx - width] +
          gray[idx - width + 1] +
          2 * gray[idx - 1] +
          4 * gray[idx] +
          2 * gray[idx + 1] +
          gray[idx + width - 1] +
          2 * gray[idx + width] +
          gray[idx + width + 1]) /
        16;
      out[idx] = Math.max(0, Math.min(255, Math.round(gray[idx] + amount * (gray[idx] - blur))));
    }
  }
  return out;
}

/**
 * Integral-image O(W*H) local adaptive thresholding to isolate printed text on glossy foil/shadowed boxes.
 * Automatically normalizes dark-on-light polarity so background stays bright (255) and ink stays dark (0).
 */
export function applyAdaptiveThreshold(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  radius = 14,
  bias = 8,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length);
  if (!width || !height || gray.length !== width * height) return out;

  const stride = width + 1;
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    const srcRow = (y - 1) * width;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 1; x <= width; x++) {
      rowSum += gray[srcRow + x - 1];
      integral[dstRow + x] = integral[prevRow + x] + rowSum;
    }
  }

  let darkCount = 0;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const area = (y1 - y0) * (x1 - x0);
      const sum =
        integral[y1 * stride + x1] -
        integral[y0 * stride + x1] -
        integral[y1 * stride + x0] +
        integral[y0 * stride + x0];
      const localMean = sum / Math.max(1, area);
      const idx = y * width + x;
      const isInk = gray[idx] < localMean - bias;
      if (isInk) darkCount++;
      out[idx] = isInk ? 0 : 255;
    }
  }

  // If image had light lettering on a dark background, invert so OCR always sees dark ink on white paper
  if (darkCount > gray.length * 0.58) {
    for (let i = 0; i < out.length; i++) out[i] = 255 - out[i];
  }
  return out;
}

export interface PreparedImage {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  sharpness: number;
  isBlurry: boolean;
}

export interface PreparedOcrBundle extends PreparedImage {
  colorBlob: Blob;
  grayBlob: Blob;
  binaryBlob: Blob;
  /** Size-capped <= 900 KB image for Cloud Edge OCR (1 MB free-tier safe). */
  cloudBlob?: Blob;
}

const MAX_CLOUD_OCR_BYTES = 900 * 1024;

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Failed exporting ${mime} OCR image`))),
      mime,
      quality,
    );
  });
}

async function prepareCloudBlob(canvas: HTMLCanvasElement, colorPng: Blob): Promise<Blob> {
  if (colorPng.size <= MAX_CLOUD_OCR_BYTES) return colorPng;
  for (const quality of [0.9, 0.8, 0.68]) {
    const jpg = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (jpg.size <= MAX_CLOUD_OCR_BYTES) return jpg;
  }
  const scaled = document.createElement('canvas');
  const ratio = Math.min(0.75, Math.sqrt(MAX_CLOUD_OCR_BYTES / Math.max(1, colorPng.size)));
  scaled.width = Math.max(64, Math.round(canvas.width * ratio));
  scaled.height = Math.max(48, Math.round(canvas.height * ratio));
  const sctx = scaled.getContext('2d');
  if (!sctx) return canvasToBlob(canvas, 'image/jpeg', 0.65);
  sctx.fillStyle = '#ffffff';
  sctx.fillRect(0, 0, scaled.width, scaled.height);
  sctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
  return canvasToBlob(scaled, 'image/jpeg', 0.8);
}

function decodeImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image. The file may be corrupted or unsupported.'));
    };
    img.src = url;
  });
}

function grayBufferToBlob(gray: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D context is unavailable.'));
  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = gray[p];
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed exporting processed OCR buffer'))), 'image/png');
  });
}

function computeSharpnessMetric(gray: Uint8ClampedArray, width: number, height: number): number {
  // Measure sharpness on up to ~900px long side so high-res camera photos aren't skewed by JPEG micro-noise
  const maxSide = Math.max(width, height);
  if (maxSide <= 900) return laplacianSharpness(gray, width, height);
  const step = Math.max(2, Math.floor(maxSide / 800));
  const dw = Math.max(3, Math.floor(width / step));
  const dh = Math.max(3, Math.floor(height / step));
  const down = new Uint8ClampedArray(dw * dh);
  for (let y = 0; y < dh; y++) {
    const sy = y * step * width;
    for (let x = 0; x < dw; x++) {
      down[y * dw + x] = gray[sy + x * step];
    }
  }
  return laplacianSharpness(down, dw, dh);
}

/**
 * Prepares high-resolution color, contrast-sharpened grayscale, and locally-thresholded binary PNGs
 * from the original uploaded file without shrinking high-detail photos unnecessarily.
 */
export async function preparePackageOcrBundle(
  file: Blob,
  opts: { rotation: RotationDeg; tiltDeg?: number; crop: CropInsets; enhance: boolean },
): Promise<PreparedOcrBundle> {
  const img = await decodeImage(file);
  if (img.naturalWidth < 60 || img.naturalHeight < 30) {
    throw new Error('Image resolution is too small to read package text (minimum 60x30 px).');
  }

  const top = clampInset(opts.crop.top) / 100;
  const right = clampInset(opts.crop.right) / 100;
  const bottom = clampInset(opts.crop.bottom) / 100;
  const left = clampInset(opts.crop.left) / 100;

  const sx = Math.round(img.naturalWidth * left);
  const sy = Math.round(img.naturalHeight * top);
  const sw = Math.max(32, Math.round(img.naturalWidth * (1 - left - right)));
  const sh = Math.max(24, Math.round(img.naturalHeight * (1 - top - bottom)));

  const swapped = opts.rotation === 90 || opts.rotation === 270;
  const baseW = swapped ? sh : sw;
  const baseH = swapped ? sw : sh;

  // Preserve original resolution up to 2400px; upscale small labels (<1100px) so Tesseract has >=30px glyphs
  const maxDim = Math.max(baseW, baseH);
  const scale = maxDim < 1100 ? Math.min(2.2, 1400 / maxDim) : maxDim > 2400 ? 2400 / maxDim : 1;
  const outW = Math.max(32, Math.round(baseW * scale));
  const outH = Math.max(24, Math.round(baseH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const totalDeg = opts.rotation + clampTilt(opts.tiltDeg ?? 0);
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((totalDeg * Math.PI) / 180);
  const drawW = swapped ? outH : outW;
  const drawH = swapped ? outW : outH;
  ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  const colorBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed exporting color image'))), 'image/png');
  });

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;
  const gray = new Uint8ClampedArray(outW * outH);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const a = data[i + 3] / 255;
    const r = data[i] * a + 255 * (1 - a);
    const g = data[i + 1] * a + 255 * (1 - a);
    const b = data[i + 2] * a + 255 * (1 - a);
    gray[p] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  const sharpness = computeSharpnessMetric(gray, outW, outH);
  const isBlurry = sharpness < 38;

  const stretched = opts.enhance ? applyAutocontrast(gray) : gray;
  const enhancedGray = opts.enhance ? applyUnsharpMask(stretched, outW, outH, 0.5) : stretched;
  const binary = applyAdaptiveThreshold(stretched, outW, outH, 16, 7);

  const [grayBlob, binaryBlob, cloudBlob] = await Promise.all([
    grayBufferToBlob(enhancedGray, outW, outH),
    grayBufferToBlob(binary, outW, outH),
    prepareCloudBlob(canvas, colorBlob),
  ]);

  const previewBlob = opts.enhance ? grayBlob : colorBlob;

  return {
    blob: previewBlob,
    colorBlob,
    grayBlob,
    binaryBlob,
    cloudBlob,
    previewUrl: URL.createObjectURL(previewBlob),
    width: outW,
    height: outH,
    sharpness: Math.round(sharpness * 10) / 10,
    isBlurry,
  };
}

export async function preparePackageImage(
  file: Blob,
  opts: { rotation: RotationDeg; tiltDeg?: number; crop: CropInsets; enhance: boolean },
): Promise<PreparedImage> {
  return preparePackageOcrBundle(file, opts);
}
