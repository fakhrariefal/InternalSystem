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
import type { PurchaseOrder } from '../../../models/types';
import type { PurchaseConfirmItemDeletePayload } from './purchasingShared';

export interface PurchaseConfirmDialogsProps {
  confirmDeletePo: PurchaseOrder | null;
  setConfirmDeletePo: Dispatch<SetStateAction<PurchaseOrder | null>>;
  confirmDummyOpen: boolean;
  setConfirmDummyOpen: Dispatch<SetStateAction<boolean>>;
  dummyPoCount: number;
  confirmItemDelete: PurchaseConfirmItemDeletePayload | null;
  setConfirmItemDelete: Dispatch<SetStateAction<PurchaseConfirmItemDeletePayload | null>>;
  isDeleting: boolean;
  setIsDeleting: Dispatch<SetStateAction<boolean>>;
  selectedPoId: string | null;
  setSelectedPoId: Dispatch<SetStateAction<string | null>>;
  onDeletePurchaseOrder: (id: string) => Promise<void>;
  onClearDummyPurchaseOrders: () => Promise<void>;
}

export function PurchaseConfirmDialogs({
  confirmDeletePo,
  setConfirmDeletePo,
  confirmDummyOpen,
  setConfirmDummyOpen,
  dummyPoCount,
  confirmItemDelete,
  setConfirmItemDelete,
  isDeleting,
  setIsDeleting,
  selectedPoId,
  setSelectedPoId,
  onDeletePurchaseOrder,
  onClearDummyPurchaseOrders,
}: PurchaseConfirmDialogsProps) {
  return (
    <>
      {/* CONFIRM DELETE SINGLE PO MODAL */}
      <Dialog open={!!confirmDeletePo} onOpenChange={(open) => !open && setConfirmDeletePo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Purchase Order?</DialogTitle>
            <DialogDescription>
              Dokumen PO beserta riwayat aktivitasnya akan dihapus permanen dari sistem.
            </DialogDescription>
          </DialogHeader>
          {confirmDeletePo && (
            <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {confirmDeletePo.poNumber}
              </div>
              <div>Supplier: {confirmDeletePo.supplierName}</div>
              <div>
                Status: {confirmDeletePo.status} · Total:{' '}
                <span className="font-mono font-semibold">
                  {formatCurrency(confirmDeletePo.totalAmount, confirmDeletePo.currency)}
                </span>
              </div>
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setConfirmDeletePo(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                if (!confirmDeletePo) return;
                setIsDeleting(true);
                try {
                  const targetId = confirmDeletePo.id;
                  await onDeletePurchaseOrder(targetId);
                  if (selectedPoId === targetId) setSelectedPoId(null);
                  setConfirmDeletePo(null);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus PO'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM CLEAR DUMMY PO MODAL */}
      <Dialog open={confirmDummyOpen} onOpenChange={setConfirmDummyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Semua PO Dummy?</DialogTitle>
            <DialogDescription>
              Tindakan ini hanya menghapus {dummyPoCount} Purchase Order bawaan/dummy sistem. PO yang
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
                  await onClearDummyPurchaseOrders();
                  setSelectedPoId(null);
                  setConfirmDummyOpen(false);
                } finally {
                  setIsDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isDeleting ? 'Menghapus...' : 'Ya, Hapus PO Dummy'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE RFQ / PURCHASE RETURN MODAL */}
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
