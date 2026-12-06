import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/primitives';
import type { ConfirmDialogPayload } from './accountingShared';

export interface AccountingConfirmDialogProps {
  confirmDialog: ConfirmDialogPayload | null;
  onClose: () => void;
}

export function AccountingConfirmDialog({
  confirmDialog,
  onClose,
}: AccountingConfirmDialogProps) {
  const [confirmBusy, setConfirmBusy] = useState(false);

  return (
    <Dialog open={!!confirmDialog} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        {confirmDialog && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle>{confirmDialog.title}</DialogTitle>
              <DialogDescription>{confirmDialog.description}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Batal
              </Button>
              <Button
                type="button"
                variant={confirmDialog.tone === 'danger' ? 'destructive' : 'gold'}
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                    onClose();
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
              >
                {confirmDialog.confirmLabel}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
