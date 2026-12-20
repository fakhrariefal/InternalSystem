import type { Dispatch, SetStateAction } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/primitives';
import { formatCurrency } from '../../../models/erpLogic';
import type { SalesOrder } from '../../../models/types';
import type { SalesConfirmItemDeletePayload } from './salesShared';

export interface SalesConfirmDialogsProps {
  confirmDeleteSo: SalesOrder | null;
  setConfirmDeleteSo: Dispatch<SetStateAction<SalesOrder | null>>;
  confirmDummyOpen: boolean;
  setConfirmDummyOpen: Dispatch<SetStateAction<boolean>>;
  dummySoCount: number;
  confirmItemDelete: SalesConfirmItemDeletePayload | null;
  setConfirmItemDelete: Dispatch<SetStateAction<SalesConfirmItemDeletePayload | null>>;
  isDeleting: boolean;
  setIsDeleting: Dispatch<SetStateAction<boolean>>;
  selectedSoId: string | null;
  setSelectedSoId: Dispatch<SetStateAction<string | null>>;
  onDeleteSalesOrder: (id: string) => Promise<void>;
  onClearDummySalesOrders: () => Promise<void>;
}

export function SalesConfirmDialogs({
  confirmDeleteSo,
  setConfirmDeleteSo,
  confirmDummyOpen,
  setConfirmDummyOpen,
  dummySoCount,
  confirmItemDelete,
  setConfirmItemDelete,
  isDeleting,
  setIsDeleting,
  selectedSoId,
  setSelectedSoId,
  onDeleteSalesOrder,
  onClearDummySalesOrders,
}: SalesConfirmDialogsProps) {
  return (
    <>
      {/* CONFIRM DELETE SINGLE SO MODAL */}
      <Dialog open={!!confirmDeleteSo} onOpenChange={(open) => !open && setConfirmDeleteSo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Sales Order?</DialogTitle>
            <DialogDescription>
              Dokumen Sales Order akan dihapus permanen dari sistem.
            </DialogDescription>
          </DialogHeader>
          {confirmDeleteSo && (
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {confirmDeleteSo.soNumber}
              </div>
              <div>Customer: {confirmDeleteSo.customerName}</div>
              <div>
                Status: {confirmDeleteSo.status} · Total:{' '}
                <span className="font-mono font-semibold">
                  {formatCurrency(confirmDeleteSo.totalAmount, confirmDeleteSo.currency)}
                </span>
              </div>
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmDeleteSo(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                if (!confirmDeleteSo) return;
                setIsDeleting(true);
                try {
                  const targetId = confirmDeleteSo.id;
                  await onDeleteSalesOrder(targetId);
                  if (selectedSoId === targetId) setSelectedSoId(null);
                  setConfirmDeleteSo(null);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus SO'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM CLEAR DUMMY SO MODAL */}
      <Dialog open={confirmDummyOpen} onOpenChange={setConfirmDummyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Semua SO Dummy?</DialogTitle>
            <DialogDescription>
              Tindakan ini hanya menghapus {dummySoCount} Sales Order bawaan/dummy sistem. SO yang
              Anda buat sendiri tetap aman dan tidak terhapus.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmDummyOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                setIsDeleting(true);
                try {
                  await onClearDummySalesOrders();
                  setSelectedSoId(null);
                  setConfirmDummyOpen(false);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus SO Dummy'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE QUOTATION / SALES RETURN DIALOG */}
      <Dialog
        open={!!confirmItemDelete}
        onOpenChange={(open) => !open && setConfirmItemDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmItemDelete?.title}</DialogTitle>
            <DialogDescription>{confirmItemDelete?.description}</DialogDescription>
          </DialogHeader>
          {confirmItemDelete && (
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs font-medium text-slate-800 dark:text-slate-200">
              {confirmItemDelete.detail}
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmItemDelete(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                if (!confirmItemDelete) return;
                setIsDeleting(true);
                try {
                  await confirmItemDelete.onConfirm();
                  setConfirmItemDelete(null);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
