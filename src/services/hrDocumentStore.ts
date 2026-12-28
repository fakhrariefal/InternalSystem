import {
  inferDocumentCategoryFromName,
  validateEmployeeDocumentFile,
} from '../features/hr/utils/hrDocumentHelpers';
import type { HrDocumentCategory, HrEmployeeDocument } from '../models/hrTypes';
import {
  compressImageFile,
  fileToDataUrl,
  isCompressibleImageFile,
} from '../utils/mediaUtils';
import { deleteStorageFilesByUrls, uploadFileToStorage } from './supabaseService';

const IDB_NAME = 'dqh_hr_documents_v1';
const IDB_STORE = 'files';
const IDB_VERSION = 1;

interface StoredBlobRecord {
  id: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  updatedAt: string;
}

function openDocumentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan dokumen lokal.'));
  });
}

async function putBlobInIdb(record: StoredBlobRecord): Promise<void> {
  const db = await openDocumentDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan file dokumen.'));
    });
  } finally {
    db.close();
  }
}

async function getBlobFromIdb(id: string): Promise<StoredBlobRecord | null> {
  const db = await openDocumentDb();
  try {
    return await new Promise<StoredBlobRecord | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as StoredBlobRecord | undefined) || null);
      req.onerror = () => reject(req.error || new Error('Gagal membaca file dokumen.'));
    });
  } finally {
    db.close();
  }
}

async function deleteBlobFromIdb(id: string): Promise<void> {
  const db = await openDocumentDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Gagal menghapus file dokumen.'));
    });
  } catch {
    // ignore cleanup failures
  } finally {
    db.close();
  }
}

export interface ProcessAndSaveHrDocumentOptions {
  file: File;
  employeeId: string;
  companyId?: string;
  authMode?: 'supabase' | 'preview' | 'loading' | 'unauthenticated' | string;
  category?: HrDocumentCategory;
  uploadedBy?: string;
  notes?: string;
}

/**
 * Validates, auto-compresses photos into small WebP/JPEG files, enforces strict 1 MB PDF limit,
 * and persists the file to Supabase Storage (when authenticated) or IndexedDB (persistent local DB).
 */
export async function processAndSaveHrDocument(
  options: ProcessAndSaveHrDocumentOptions
): Promise<HrEmployeeDocument> {
  const { file, employeeId, companyId, authMode, uploadedBy, notes } = options;

  const validation = validateEmployeeDocumentFile({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (validation.valid === false) {
    throw new Error(validation.reason);
  }

  const originalSizeBytes = file.size || 0;
  let preparedFile = file;
  let compressed = false;

  if (validation.kind === 'image' && isCompressibleImageFile(file)) {
    preparedFile = await compressImageFile(file, {
      maxDimension: 1280,
      targetBytes: 120 * 1024,
      minQuality: 0.42,
      initialQuality: 0.78,
    });
    compressed = preparedFile.size < originalSizeBytes;
  }

  const storedSizeBytes = preparedFile.size || originalSizeBytes;
  const savingsPercent =
    originalSizeBytes > 0 && storedSizeBytes < originalSizeBytes
      ? Math.round(((originalSizeBytes - storedSizeBytes) / originalSizeBytes) * 100)
      : 0;

  const docId = `hrdoc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const resolvedMime =
    preparedFile.type ||
    (validation.kind === 'pdf' ? 'application/pdf' : 'image/jpeg');
  const resolvedCategory = options.category || inferDocumentCategoryFromName(file.name);
  const uploadedAt = new Date().toISOString();

  // 1) Try Supabase Storage when signed in via Supabase
  if (authMode === 'supabase') {
    try {
      const storageUrl = await uploadFileToStorage('hr-docs', preparedFile, companyId);
      return {
        id: docId,
        employeeId,
        category: resolvedCategory,
        fileName: preparedFile.name,
        mimeType: resolvedMime,
        originalSizeBytes,
        storedSizeBytes,
        compressed,
        savingsPercent: compressed ? savingsPercent : undefined,
        storageUrl,
        storageKind: 'supabase',
        uploadedAt,
        uploadedBy,
        notes,
      };
    } catch {
      // Fallback to IndexedDB cleanly so users can still save compressed photos & PDF <= 1 MB
    }
  }

  // 2) Persistent IndexedDB storage (avoids localStorage 5 MB QuotaExceededError)
  try {
    await putBlobInIdb({
      id: docId,
      blob: preparedFile,
      fileName: preparedFile.name,
      mimeType: resolvedMime,
      updatedAt: uploadedAt,
    });
    return {
      id: docId,
      employeeId,
      category: resolvedCategory,
      fileName: preparedFile.name,
      mimeType: resolvedMime,
      originalSizeBytes,
      storedSizeBytes,
      compressed,
      savingsPercent: compressed ? savingsPercent : undefined,
      storageUrl: `idb:${docId}`,
      storageKind: 'indexeddb',
      uploadedAt,
      uploadedBy,
      notes,
    };
  } catch {
    // 3) Final inline data URL fallback only for small files
    if (storedSizeBytes <= 250 * 1024) {
      const dataUrl = await fileToDataUrl(preparedFile);
      return {
        id: docId,
        employeeId,
        category: resolvedCategory,
        fileName: preparedFile.name,
        mimeType: resolvedMime,
        originalSizeBytes,
        storedSizeBytes,
        compressed,
        savingsPercent: compressed ? savingsPercent : undefined,
        storageUrl: dataUrl,
        storageKind: 'inline',
        uploadedAt,
        uploadedBy,
        notes,
      };
    }
    throw new Error(
      `Gagal menyimpan "${file.name}". Pastikan browser mengizinkan penyimpanan dokumen lokal (IndexedDB).`
    );
  }
}

export interface ResolvedHrDocumentUrl {
  url: string;
  revoke: () => void;
}

export async function resolveHrDocumentPreviewUrl(
  doc: HrEmployeeDocument
): Promise<ResolvedHrDocumentUrl> {
  if (doc.storageKind === 'indexeddb' || doc.storageUrl.startsWith('idb:')) {
    const id = doc.storageUrl.startsWith('idb:') ? doc.storageUrl.slice(4) : doc.id;
    const record = await getBlobFromIdb(id);
    if (!record) {
      throw new Error(`Berkas "${doc.fileName}" tidak ditemukan di penyimpanan lokal.`);
    }
    const objectUrl = URL.createObjectURL(record.blob);
    return {
      url: objectUrl,
      revoke: () => URL.revokeObjectURL(objectUrl),
    };
  }
  return {
    url: doc.storageUrl,
    revoke: () => {},
  };
}

export async function removeHrDocumentBinary(doc: HrEmployeeDocument): Promise<void> {
  if (doc.storageKind === 'indexeddb' || doc.storageUrl.startsWith('idb:')) {
    const id = doc.storageUrl.startsWith('idb:') ? doc.storageUrl.slice(4) : doc.id;
    await deleteBlobFromIdb(id);
    return;
  }
  if (doc.storageKind === 'supabase') {
    await deleteStorageFilesByUrls([doc.storageUrl]);
  }
}

export async function removeManyHrDocumentBinaries(
  docs: HrEmployeeDocument[] | undefined
): Promise<void> {
  if (!docs || docs.length === 0) return;
  const supabaseUrls: string[] = [];
  const idbPromises: Promise<void>[] = [];

  for (const doc of docs) {
    if (doc.storageKind === 'indexeddb' || doc.storageUrl.startsWith('idb:')) {
      const id = doc.storageUrl.startsWith('idb:') ? doc.storageUrl.slice(4) : doc.id;
      idbPromises.push(deleteBlobFromIdb(id));
    } else if (doc.storageKind === 'supabase') {
      supabaseUrls.push(doc.storageUrl);
    }
  }

  await Promise.allSettled([
    ...idbPromises,
    ...(supabaseUrls.length > 0 ? [deleteStorageFilesByUrls(supabaseUrls)] : []),
  ]);
}
