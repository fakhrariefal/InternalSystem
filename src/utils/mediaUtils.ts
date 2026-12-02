export const ERP_STORAGE_BUCKET = 'erp-documents';

export interface ImageDimensionResult {
  width: number;
  height: number;
  resized: boolean;
}

export interface CompressImageOptions {
  maxDimension?: number;
  targetBytes?: number;
  minQuality?: number;
  initialQuality?: number;
}

const COMPRESSIBLE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export function isCompressibleImageFile(file: { name?: string; type?: string }): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime) {
    if (mime === 'image/svg+xml' || mime === 'image/gif') return false;
    if (COMPRESSIBLE_IMAGE_MIMES.has(mime)) return true;
    if (mime.startsWith('image/')) return true;
  }
  const name = (file.name || '').trim().toLowerCase();
  return /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(name);
}

export function computeScaledImageDimensions(
  width: number,
  height: number,
  maxDimension: number = 1280
): ImageDimensionResult {
  const safeMax = Math.max(64, Math.floor(maxDimension || 1280));
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));

  if (w <= safeMax && h <= safeMax) {
    return { width: w, height: h, resized: false };
  }

  if (w >= h) {
    const scaledH = Math.max(1, Math.round((h * safeMax) / w));
    return { width: safeMax, height: scaledH, resized: true };
  }

  const scaledW = Math.max(1, Math.round((w * safeMax) / h));
  return { width: scaledW, height: safeMax, resized: true };
}

export function buildCompressedImageFilename(originalName: string, outputMimeType: string): string {
  const safe = (originalName || 'image').replace(/[^a-zA-Z0-9._-]/g, '_');
  const base = safe.replace(/\.[^.]+$/, '') || 'image';
  const ext = outputMimeType.includes('webp')
    ? 'webp'
    : outputMimeType.includes('png')
      ? 'png'
      : 'jpg';
  return `${base}.${ext}`;
}

export function extractStoragePathFromUrl(
  rawUrl: string | undefined | null,
  bucketName: string = ERP_STORAGE_BUCKET
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('local://') ||
    trimmed.startsWith('/assets/')
  ) {
    return null;
  }

  const escapedBucket = bucketName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`/storage/v1/object/public/${escapedBucket}/([^?#]+)`),
    new RegExp(`/storage/v1/object/sign/${escapedBucket}/([^?#]+)`),
    new RegExp(`/storage/v1/object/authenticated/${escapedBucket}/([^?#]+)`),
    new RegExp(`/storage/v1/object/${escapedBucket}/([^?#]+)`),
  ];

  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match?.[1]) {
      try {
        return decodeURIComponent(match[1]).replace(/^\/+/, '');
      } catch {
        return match[1].replace(/^\/+/, '');
      }
    }
  }

  return null;
}

export interface EntityWithMediaUrls {
  imageUrl?: string;
  logoUrl?: string;
  nibDocUrl?: string;
  npwpDocUrl?: string;
  ktpDirectorDocUrl?: string;
  attachmentUrls?: string[];
  podImageUrl?: string;
}

export function collectEntityMediaUrls(
  entities: Array<EntityWithMediaUrls | undefined | null>
): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const push = (val?: string) => {
    if (!val || typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    urls.push(trimmed);
  };

  for (const item of entities) {
    if (!item) continue;
    push(item.imageUrl);
    push(item.logoUrl);
    push(item.nibDocUrl);
    push(item.npwpDocUrl);
    push(item.ktpDirectorDocUrl);
    push(item.podImageUrl);
    if (Array.isArray(item.attachmentUrls)) {
      for (const att of item.attachmentUrls) {
        push(att);
      }
    }
  }
  return urls;
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function loadImageElementFromFile(file: File): Promise<{ img: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, cleanup: () => URL.revokeObjectURL(objectUrl) });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal memuat gambar untuk kompresi.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageFile(
  file: File,
  options: CompressImageOptions = {}
): Promise<File> {
  if (!isCompressibleImageFile(file)) {
    return file;
  }
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return file;
  }

  const maxDimension = options.maxDimension ?? 1280;
  const targetBytes = options.targetBytes ?? 160 * 1024;
  const minQuality = options.minQuality ?? 0.4;
  const initialQuality = options.initialQuality ?? 0.8;

  if (file.size <= Math.min(targetBytes, 70 * 1024)) {
    return file;
  }

  try {
    const { img, cleanup } = await loadImageElementFromFile(file);
    try {
      const dims = computeScaledImageDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height, maxDimension);
      if (!dims.resized && file.size <= targetBytes) {
        return file;
      }

      const canvas = document.createElement('canvas');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      // Paint white background for JPEG fallback if source has transparency
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, dims.width, dims.height);
      ctx.drawImage(img, 0, 0, dims.width, dims.height);

      const mimeCandidates = ['image/webp', 'image/jpeg'];
      const qualities = [initialQuality, 0.7, 0.58, 0.48, minQuality].filter(
        (q, idx, arr) => q >= minQuality && arr.indexOf(q) === idx
      );

      let bestBlob: Blob | null = null;

      for (const mime of mimeCandidates) {
        for (const q of qualities) {
          const blob = await canvasToBlob(canvas, mime, q);
          if (!blob || blob.size === 0) continue;
          if (!bestBlob || blob.size < bestBlob.size) {
            bestBlob = blob;
          }
          if (blob.size <= targetBytes) {
            bestBlob = blob;
            break;
          }
        }
        if (bestBlob && bestBlob.size <= targetBytes) {
          break;
        }
      }

      if (!bestBlob) return file;
      if (!dims.resized && bestBlob.size >= file.size) {
        return file;
      }

      const outputMime = bestBlob.type || 'image/jpeg';
      const nextName = buildCompressedImageFilename(file.name, outputMime);
      return new File([bestBlob], nextName, {
        type: outputMime,
        lastModified: Date.now(),
      });
    } finally {
      cleanup();
    }
  } catch {
    return file;
  }
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

export async function fileToCompressedDataUrl(
  file: File,
  options: CompressImageOptions = {}
): Promise<string> {
  const processed = await compressImageFile(file, options);
  return fileToDataUrl(processed);
}

export interface CatalogPhotoCompressionResult {
  file: File;
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  savedPercent: number;
}

export function formatFileSizeLabel(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Automatically compresses uploaded catalog photos into lightweight WebP/JPEG files
 * (~95KB target at up to 1200px) while preserving crisp display clarity.
 */
export async function compressCatalogPhotoWithStats(
  file: File
): Promise<CatalogPhotoCompressionResult> {
  const originalBytes = file.size;
  const processed = await compressImageFile(file, {
    maxDimension: 1200,
    targetBytes: 95 * 1024,
    initialQuality: 0.86,
    minQuality: 0.54,
  });
  const dataUrl = await fileToDataUrl(processed);
  let width = 0;
  let height = 0;

  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const { img, cleanup } = await loadImageElementFromFile(processed);
      width = img.naturalWidth || img.width || 0;
      height = img.naturalHeight || img.height || 0;
      cleanup();
    } catch {
      // Ignore metadata inspection failure
    }
  }

  const compressedBytes = processed.size || Math.round((dataUrl.length * 3) / 4);
  const savedPercent =
    originalBytes > 0 && compressedBytes < originalBytes
      ? Math.round(((originalBytes - compressedBytes) / originalBytes) * 100)
      : 0;

  return {
    file: processed,
    dataUrl,
    originalBytes,
    compressedBytes,
    width,
    height,
    savedPercent,
  };
}

export function readSessionDraft<T>(key: string): T | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeSessionDraft<T>(key: string, value: T): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearSessionDraft(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}
