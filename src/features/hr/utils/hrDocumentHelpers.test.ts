import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyEmployeeDocumentFile,
  deriveDocFlagsFromDocuments,
  formatDocSizeBadge,
  HR_DOC_MAX_PDF_BYTES,
  inferDocumentCategoryFromName,
  validateEmployeeDocumentFile,
} from './hrDocumentHelpers';

test('classifyEmployeeDocumentFile accepts PDF and images, rejects SVG/GIF/DOCX', () => {
  assert.equal(classifyEmployeeDocumentFile({ name: 'kontrak.pdf', type: 'application/pdf' }), 'pdf');
  assert.equal(classifyEmployeeDocumentFile({ name: 'scan.PDF', type: '' }), 'pdf');
  assert.equal(classifyEmployeeDocumentFile({ name: 'ktp.jpg', type: 'image/jpeg' }), 'image');
  assert.equal(classifyEmployeeDocumentFile({ name: 'foto.png', type: 'image/png' }), 'image');
  assert.equal(classifyEmployeeDocumentFile({ name: 'scan.webp', type: 'image/webp' }), 'image');
  assert.equal(classifyEmployeeDocumentFile({ name: 'iphone.HEIC', type: '' }), 'image');
  assert.equal(classifyEmployeeDocumentFile({ name: 'logo.svg', type: 'image/svg+xml' }), 'unsupported');
  assert.equal(classifyEmployeeDocumentFile({ name: 'anim.gif', type: 'image/gif' }), 'unsupported');
  assert.equal(
    classifyEmployeeDocumentFile({
      name: 'cv.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
    'unsupported'
  );
});

test('validateEmployeeDocumentFile enforces exact 1 MB PDF limit and rejects empty or oversized files', () => {
  // Exactly 1 MB passes
  assert.deepEqual(
    validateEmployeeDocumentFile({
      name: 'pkwt.pdf',
      type: 'application/pdf',
      size: HR_DOC_MAX_PDF_BYTES,
    }),
    { valid: true, kind: 'pdf' }
  );

  // 1 MB + 1 byte fails
  const overPdf = validateEmployeeDocumentFile({
    name: 'pkwt-besar.pdf',
    type: 'application/pdf',
    size: HR_DOC_MAX_PDF_BYTES + 1,
  });
  assert.equal(overPdf.valid, false);
  if (!overPdf.valid) {
    assert.ok(overPdf.reason.includes('1 MB'));
  }

  // Large camera photo (8 MB) allowed before auto-compression
  assert.deepEqual(
    validateEmployeeDocumentFile({
      name: 'ktp_hp.jpg',
      type: 'image/jpeg',
      size: 8 * 1024 * 1024,
    }),
    { valid: true, kind: 'image' }
  );

  // Empty file fails
  assert.equal(
    validateEmployeeDocumentFile({ name: 'kosong.pdf', type: 'application/pdf', size: 0 }).valid,
    false
  );
});

test('inferDocumentCategoryFromName detects standard Indonesian HR doc types', () => {
  assert.equal(inferDocumentCategoryFromName('KTP_Budi_Santoso.jpg'), 'KTP');
  assert.equal(inferDocumentCategoryFromName('scan-e-ktp.png'), 'KTP');
  assert.equal(inferDocumentCategoryFromName('NPWP_2026.pdf'), 'NPWP');
  assert.equal(inferDocumentCategoryFromName('kartu_bpjs_tk.jpg'), 'BPJS');
  assert.equal(inferDocumentCategoryFromName('Kontrak_PKWT_Rina.pdf'), 'KONTRAK');
  assert.equal(inferDocumentCategoryFromName('Ijazah_S1.pdf'), 'IJAZAH');
  assert.equal(inferDocumentCategoryFromName('KK_terbaru.jpg'), 'KK');
  assert.equal(inferDocumentCategoryFromName('SKCK_Polres.pdf'), 'SKCK');
  assert.equal(inferDocumentCategoryFromName('sertifikat_k3.pdf'), 'SERTIFIKAT');
  assert.equal(inferDocumentCategoryFromName('dokumen_lain.pdf'), 'LAINNYA');
});

test('formatDocSizeBadge and deriveDocFlagsFromDocuments work cleanly', () => {
  assert.equal(
    formatDocSizeBadge({
      mimeType: 'application/pdf',
      originalSizeBytes: 512 * 1024,
      storedSizeBytes: 512 * 1024,
      compressed: false,
    }),
    '512 KB · PDF'
  );
  assert.equal(
    formatDocSizeBadge({
      mimeType: 'image/webp',
      originalSizeBytes: 2 * 1024 * 1024,
      storedSizeBytes: 90 * 1024,
      compressed: true,
      savingsPercent: 96,
    }),
    '2.0 MB → 90 KB (-96%)'
  );

  const flags = deriveDocFlagsFromDocuments(
    [
      {
        id: 'd1',
        employeeId: 'e1',
        category: 'KTP',
        fileName: 'ktp.webp',
        mimeType: 'image/webp',
        originalSizeBytes: 100000,
        storedSizeBytes: 50000,
        compressed: true,
        storageUrl: 'idb:d1',
        storageKind: 'indexeddb',
        uploadedAt: '',
      },
    ],
    false,
    false
  );
  assert.deepEqual(flags, { hasKtpDoc: true, hasContractDoc: false });
});
