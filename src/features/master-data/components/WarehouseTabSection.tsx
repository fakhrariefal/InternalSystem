import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  TabsContent,
  Textarea,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import type { Warehouse } from '../../../models/types';

export interface WarehouseTabSectionProps {
  warehouses: Warehouse[];
  canWrite: boolean;
  canDeleteMaster: boolean;
  showMasterActions: boolean;
  onOpenCreate: () => void;
  onOpenEdit: (warehouse: Warehouse) => void;
  onRequestDelete: (warehouse: Warehouse) => void;
}

export function WarehouseTabSection({
  warehouses,
  canWrite,
  canDeleteMaster,
  showMasterActions,
  onOpenCreate,
  onOpenEdit,
  onRequestDelete,
}: WarehouseTabSectionProps) {
  return (
    <TabsContent value="warehouses">
      <Card>
        <div className="p-4 border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
            Lokasi Gudang ({warehouses.length})
          </span>
          {canWrite && (
            <Button type="button" size="sm" onClick={onOpenCreate}>
              <Plus className="h-4 w-4" />
              Tambah Gudang
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4">
          {warehouses.length === 0 ? (
            <div className="col-span-full py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada data gudang.
            </div>
          ) : (
            warehouses.map((w) => (
              <div key={w.id} className="rounded-xl border border-slate-200 dark:border-white/[0.08] p-4 space-y-2 bg-white dark:bg-[#111827]">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#1B5E99] dark:text-sky-400">{w.code}</span>
                  {showMasterActions && (
                    <div className="flex items-center gap-1">
                      {canWrite && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit gudang ${w.name}`}
                          onClick={() => onOpenEdit(w)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {canDeleteMaster && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus gudang ${w.name}`}
                          onClick={() => onRequestDelete(w)}
                          className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">{w.name}</div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{w.address}</p>
                <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] text-xs text-slate-600 dark:text-slate-400">
                  PIC: {w.picName || '-'} · {w.phone || '-'}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </TabsContent>
  );
}

export interface WarehouseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingWarehouse: Warehouse | null;
  warehousesCount: number;
  onSaveWarehouse: ErpController['saveWarehouse'];
}

export function WarehouseFormDialog({
  open,
  onOpenChange,
  editingWarehouse,
  warehousesCount,
  onSaveWarehouse,
}: WarehouseFormDialogProps) {
  const [wCode, setWCode] = useState('');
  const [wName, setWName] = useState('');
  const [wAddress, setWAddress] = useState('');
  const [wPic, setWPic] = useState('');
  const [wPhone, setWPhone] = useState('');

  useEffect(() => {
    if (!open) return;
    const wh = editingWarehouse;
    setWCode(wh?.code || `WH-0${warehousesCount + 1}`);
    setWName(wh?.name || '');
    setWAddress(wh?.address || '');
    setWPic(wh?.picName || '');
    setWPhone(wh?.phone || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingWarehouse]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" structured>
        <DialogHeader structured>
          <DialogTitle>{editingWarehouse ? 'Edit Gudang' : 'Tambah Gudang Baru'}</DialogTitle>
          <DialogDescription>
            Atur kode gudang, nama lokasi, PIC gudang, dan alamat lengkap.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            await onSaveWarehouse({
              isNew: !editingWarehouse,
              id: editingWarehouse?.id || '',
              code: wCode,
              name: wName,
              address: wAddress,
              picName: wPic,
              phone: wPhone,
              active: true,
            });
            onOpenChange(false);
          }}
        >
          <DialogBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="wh-code">Kode Gudang *</Label>
                <Input id="wh-code" required value={wCode} onChange={(e) => setWCode(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-name">Nama Gudang *</Label>
                <Input id="wh-name" required value={wName} onChange={(e) => setWName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-pic">PIC Gudang</Label>
                <Input id="wh-pic" value={wPic} onChange={(e) => setWPic(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-phone">Telepon</Label>
                <Input id="wh-phone" type="tel" value={wPhone} onChange={(e) => setWPhone(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wh-addr">Alamat Lengkap</Label>
              <Textarea id="wh-addr" rows={3} value={wAddress} onChange={(e) => setWAddress(e.target.value)} />
            </div>
          </DialogBody>

          <DialogFooter className="sm:justify-end">
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Batal
              </Button>
              <Button type="submit" variant="accent">
                Simpan Gudang
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
