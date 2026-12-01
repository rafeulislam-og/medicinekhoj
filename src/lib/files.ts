/** Upload validation (type, size, magic bytes). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export function sniffType(bytes: Uint8Array): string | null {
  const h = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  if (h(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (h(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (h(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (h(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  return null;
}

export async function validateFile(file: File, allowPdf = true): Promise<string | null> {
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_FILE_BYTES) return 'File is larger than 10 MB.';
  const real = sniffType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!real || !ALLOWED_TYPES.includes(real)) return 'Unsupported file. Use JPG, PNG, WebP' + (allowPdf ? ' or PDF.' : '.');
  if (real === 'application/pdf' && !allowPdf) return 'PDF is not supported here.';
  return null;
}

export const safeExt = (type: string) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' } as Record<string, string>)[type] ?? 'bin';
