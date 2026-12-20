import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { parseMasterImportCsv } from '../../../models/erpUpgrades';
import { exportTableToCsv } from '../../../services/exportService';
import type { ConfirmDeletePayload } from './masterDataShared';

export interface DummyMasterTargetsSummary {
  productIds: string[];
  supplierIds: string[];
  customerIds: string[];
  warehouseIds: string[];
  categoryIds: string[];
  uomIds: string[];
  totalCount: number;
}

export interface ConfirmClearDummyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dummyTargets: DummyMasterTargetsSummary;
  onClearDummyMasterData: ErpController['clearDummyMasterData'];
}

export function ConfirmClearDummyDialog({
  open,
  onOpenChange,
  dummyTargets,
  onClearDummyMasterData,
}: ConfirmClearDummyDialogProps) {
  const [isClearingDummy, setIsClearingDummy] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hapus Semua Data Dummy Master?</DialogTitle>
          <DialogDescription>
            Tindakan ini hanya menghapus data bawaan/dummy sistem. Data produk, supplier, customer, atau gudang baru yang Anda buat sendiri tetap aman dan tidak terhapus.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            Total data dummy yang akan dihapus: {dummyTargets.totalCount} entri
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            <div>Produk: <span className="font-mono font-semibold">{dummyTargets.productIds.length}</span></div>
            <div>Supplier: <span className="font-mono font-semibold">{dummyTargets.supplierIds.length}</span></div>
            <div>Customer: <span className="font-mono font-semibold">{dummyTargets.customerIds.length}</span></div>
            <div>Gudang: <span className="font-mono font-semibold">{dummyTargets.warehouseIds.length}</span></div>
            <div>Kategori: <span className="font-mono font-semibold">{dummyTargets.categoryIds.length}</span></div>
            <div>Satuan: <span className="font-mono font-semibold">{dummyTargets.uomIds.length}</span></div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
            Data dummy yang sudah dihapus tidak akan muncul kembali saat Anda login berikutnya.
          </p>
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={isClearingDummy}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="button"
            disabled={isClearingDummy}
            onClick={async () => {
              setIsClearingDummy(true);
              try {
                await onClearDummyMasterData();
                onOpenChange(false);
              } finally {
                setIsClearingDummy(false);
              }
            }}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {isClearingDummy ? 'Menghapus...' : 'Ya, Hapus Data Dummy'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export interface ConfirmDeleteMasterDialogProps {
  confirmDelete: ConfirmDeletePayload | null;
  onClose: () => void;
}

export function ConfirmDeleteMasterDialog({
  confirmDelete,
  onClose,
}: ConfirmDeleteMasterDialogProps) {
  const [isConfirmDeleting, setIsConfirmDeleting] = useState(false);

  return (
    <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{confirmDelete?.title}</DialogTitle>
          <DialogDescription>{confirmDelete?.description}</DialogDescription>
        </DialogHeader>
        {confirmDelete && (
          <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs font-medium text-slate-800 dark:text-slate-200">
            {confirmDelete.detail}
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={isConfirmDeleting}
            onClick={onClose}
          >
            Batal
          </Button>
          <Button
            type="button"
            disabled={isConfirmDeleting}
            onClick={async () => {
              if (!confirmDelete) return;
              setIsConfirmDeleting(true);
              try {
                await confirmDelete.onConfirm();
                onClose();
              } finally {
                setIsConfirmDeleting(false);
              }
            }}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {isConfirmDeleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export interface MasterBulkCsvImportDialogProps {
  importKind: 'products' | 'suppliers' | null;
  onClose: () => void;
  onBulkImportProducts: ErpController['bulkImportProducts'];
  onBulkImportSuppliers: ErpController['bulkImportSuppliers'];
}

export function MasterBulkCsvImportDialog({
  importKind,
  onClose,
  onBulkImportProducts,
  onBulkImportSuppliers,
}: MasterBulkCsvImportDialogProps) {
  const [importCsvText, setImportCsvText] = useState('');
  const [importBusy, setImportBusy] = useState(false);

  const importPreview = useMemo(
    () =>
      importKind
        ? parseMasterImportCsv(importCsvText, importKind)
        : { products: [], suppliers: [], errors: [] },
    [importCsvText, importKind]
  );

  return (
    <Dialog
      open={importKind !== null}
      onOpenChange={(open) => {
        if (!open) {
          setImportCsvText('');
          onClose();
        }
      }}
    >
      <DialogContent size="lg" structured>
        <DialogHeader structured>
          <DialogTitle>
            {importKind === 'products'
              ? 'Import Massal Katalog Produk (CSV)'
              : 'Import Massal Supplier (CSV)'}
          </DialogTitle>
          <DialogDescription>
            Unggah file CSV atau tempel baris CSV sesuai template kolom standar ERP untuk menambahkan banyak data sekaligus.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1 flex-1 min-w-[200px]">
              <Label htmlFor="master-csv-file">Pilih File CSV (.csv)</Label>
              <Input
                id="master-csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setImportCsvText(await file.text());
                }}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (importKind === 'products') {
                    exportTableToCsv(
                      'Template_Import_Produk',
                      ['SKU', 'Nama', 'Kategori', 'Satuan', 'Harga Beli', 'Harga Jual', 'Min Stok', 'Jasa'],
                      [['PRD-NEW-01', 'Helm Proyek SNI Biru', 'Safety & PPE', 'PCS', 65000, 95000, 10, 'false']]
                    );
                  } else {
                    exportTableToCsv(
                      'Template_Import_Supplier',
                      ['Kode', 'Nama', 'Kategori', 'NPWP', 'PIC', 'Telepon', 'Email', 'Skema', 'Term'],
                      [['SUP-NEW-01', 'PT Mitra Logam Jaya', 'Safety/MRO', '01.234.567.8-012.000', 'Budi Santoso', '081234567890', 'sales@mitralogam.id', 'TOP', 30]]
                    );
                  }
                }}
              >
                <Download className="h-3.5 w-3.5" />
                Download Template CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (importKind === 'products') {
                    setImportCsvText(
                      'SKU,Nama,Kategori,Satuan,Harga Beli,Harga Jual,Min Stok,Jasa\nPRD-CSV-001,Sarung Tangan Safety Nitril,Safety & PPE,PASANG,18000,28500,20,false'
                    );
                  } else {
                    setImportCsvText(
                      'Kode,Nama,Kategori,NPWP,PIC,Telepon,Email,Skema,Term\nSUP-CSV-001,PT Baja Nusantara Industri,Raw Material,02.111.222.3-444.000,Hendra Wijaya,081398765432,vendor@bajanusantara.co.id,TOP,30'
                    );
                  }
                }}
              >
                Muat Contoh CSV
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="master-csv-text">Isi CSV</Label>
            <Textarea
              id="master-csv-text"
              rows={5}
              value={importCsvText}
              onChange={(e) => setImportCsvText(e.target.value)}
              placeholder={
                importKind === 'products'
                  ? 'SKU,Nama,Kategori,Satuan,Harga Beli,Harga Jual,Min Stok,Jasa'
                  : 'Kode,Nama,Kategori,NPWP,PIC,Telepon,Email,Skema,Term'
              }
              className="font-mono text-xs"
            />
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs space-y-1">
            <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
              Pratinjau Import:{' '}
              {importKind === 'products'
                ? `${importPreview.products.length} produk valid siap diimport`
                : `${importPreview.suppliers.length} supplier valid siap diimport`}
            </div>
            {importPreview.errors.length > 0 && (
              <ul className="list-disc pl-4 text-red-700 dark:text-rose-400 space-y-0.5 text-[11px]">
                {importPreview.errors.slice(0, 4).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={importBusy}
            onClick={() => {
              setImportCsvText('');
              onClose();
            }}
          >
            Batal
          </Button>
          <Button
            type="button"
            variant="accent"
            disabled={
              importBusy ||
              (importKind === 'products'
                ? importPreview.products.length === 0
                : importPreview.suppliers.length === 0)
            }
            onClick={async () => {
              if (!importKind) return;
              setImportBusy(true);
              try {
                if (importKind === 'products') {
                  await onBulkImportProducts(importPreview.products);
                } else {
                  await onBulkImportSuppliers(importPreview.suppliers);
                }
                setImportCsvText('');
                onClose();
              } finally {
                setImportBusy(false);
              }
            }}
          >
            {importBusy ? 'Mengimport...' : 'Import Sekarang'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
