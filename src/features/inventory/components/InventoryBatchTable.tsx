import {
  AlertTriangle,
  ClipboardCheck,
  Download,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import { TablePaginationBar } from '../../../components/ui/DataTableEnhancements';
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
  Textarea,
} from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import type { useServerPaginatedCollection } from '../../../hooks/useServerPaginatedCollection';
import { computeBatchAlerts } from '../../../models/erpLogic';
import type {
  InventoryBatch,
  InventoryBatchStatus,
  Product,
  Warehouse,
} from '../../../models/types';
import type { BatchModalState, InventoryConfirmDeletePayload } from './inventoryShared';
import { sanitizeDigits } from './inventoryShared';

export interface InventoryBatchTableProps {
  inventoryBatches: InventoryBatch[];
  batchAlerts: ReturnType<typeof computeBatchAlerts>;
  pagedBatches: ReturnType<typeof useServerPaginatedCollection<InventoryBatch>>;
  batchSelection: ReturnType<typeof useBulkSelection>;
  stockProducts: Product[];
  warehouses: Warehouse[];
  canInventory: boolean;
  canDeleteBatch: boolean;
  batchModal: BatchModalState;
  setBatchModal: Dispatch<SetStateAction<BatchModalState>>;
  onOpenBatchModal: (existing?: InventoryBatch) => void;
  onBatchPageChange: (page: number) => void;
  onBatchPageSizeChange: (size: number) => void;
  onExportSelectedBatches: () => void;
  onBulkDeleteInventoryBatches: (ids: string[]) => Promise<unknown>;
  onDeleteInventoryBatch: (id: string) => Promise<unknown>;
  onSaveInventoryBatch: (payload: {
    id?: string;
    isNew: boolean;
    productId: string;
    warehouseId: string;
    batchNumber: string;
    serialNumber?: string;
    qty: number;
    warrantyUntil?: string;
    expiryDate?: string;
    status: InventoryBatchStatus;
    notes?: string;
  }) => Promise<boolean>;
  onRequestDelete: (payload: InventoryConfirmDeletePayload) => void;
}

export function InventoryBatchTable({
  inventoryBatches,
  batchAlerts,
  pagedBatches,
  batchSelection,
  stockProducts,
  warehouses,
  canInventory,
  canDeleteBatch,
  batchModal,
  setBatchModal,
  onOpenBatchModal,
  onBatchPageChange,
  onBatchPageSizeChange,
  onExportSelectedBatches,
  onBulkDeleteInventoryBatches,
  onDeleteInventoryBatch,
  onSaveInventoryBatch,
  onRequestDelete,
}: InventoryBatchTableProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="border-red-200 dark:border-rose-500/25 bg-red-50/40">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-red-700 dark:text-rose-400">Batch Kedaluwarsa</div>
              <div className="text-xl font-bold font-mono tabular-nums text-red-800 dark:text-rose-300">
                {batchAlerts.expired.length}
              </div>
            </div>
            <ShieldAlert className="h-5 w-5 text-red-600 dark:text-rose-400 shrink-0" />
          </CardContent>
        </Card>
        <Card className="border-amber-200 dark:border-amber-500/25 bg-amber-50/40">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Expired ≤ 60 Hari</div>
              <div className="text-xl font-bold font-mono tabular-nums text-amber-900 dark:text-amber-200">
                {batchAlerts.expiringSoon.length}
              </div>
            </div>
            <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
          </CardContent>
        </Card>
        <Card className="border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA]/50 dark:bg-sky-500/10">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-[#154C7E] dark:text-sky-300">
                Garansi Berakhir ≤ 60 Hari
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                {batchAlerts.warrantyExpiringSoon.length}
              </div>
            </div>
            <ClipboardCheck className="h-5 w-5 text-[#1B5E99] dark:text-sky-400 shrink-0" />
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5">
        <div>
          <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
            Pelacakan Batch, Nomor Seri &amp; Masa Garansi / Kedaluwarsa (FEFO)
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Pantau masa garansi produk IT dan tanggal kedaluwarsa material Packaging / Safety / MRO.
          </div>
        </div>
        {canInventory && (
          <Button
            type="button"
            variant="accent"
            size="sm"
            onClick={() => onOpenBatchModal()}
            className="w-full sm:w-auto shrink-0"
          >
            <Plus className="h-4 w-4" />
            Catat Batch / Serial
          </Button>
        )}
      </div>

      {inventoryBatches.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={batchSelection.allVisibleSelected}
              indeterminate={batchSelection.someVisibleSelected}
              onChange={batchSelection.toggleAllVisible}
              ariaLabel="Pilih semua batch dan serial"
            />
            <span>Pilih Semua ({inventoryBatches.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={batchSelection.selectedCount}
        itemLabel="batch / serial"
        onClear={batchSelection.clearSelection}
        actions={[
          {
            id: 'export-batch-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedBatches,
          },
          ...(canDeleteBatch
            ? [
                {
                  id: 'delete-batch-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${batchSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteInventoryBatches(Array.from(batchSelection.selectedIds));
                    batchSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile Batch Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedBatches.items.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada catatan batch atau nomor seri.
            </CardContent>
          </Card>
        ) : (
          pagedBatches.items.map((bat) => {
            const isExpired = batchAlerts.expired.some((x) => x.id === bat.id);
            const isSoon = batchAlerts.expiringSoon.some((x) => x.id === bat.id);
            return (
              <Card
                key={`m_bat_${bat.id}`}
                className={batchSelection.isSelected(bat.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
              >
                <CardContent className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <SelectCheckbox
                        checked={batchSelection.isSelected(bat.id)}
                        onChange={() => batchSelection.toggleOne(bat.id)}
                        ariaLabel={`Pilih batch ${bat.batchNumber}`}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                          Batch: {bat.batchNumber}
                        </div>
                        {bat.serialNumber && (
                          <div className="font-mono text-[11px] text-[#1B5E99] dark:text-sky-400">
                            SN: {bat.serialNumber}
                          </div>
                        )}
                      </div>
                    </div>
                    <StatusLabel
                      status={isExpired ? 'Expired' : isSoon ? 'Segera Expired' : bat.status}
                      tone={
                        isExpired || bat.status === 'Expired' || bat.status === 'Quarantine'
                          ? 'danger'
                          : isSoon
                            ? 'warning'
                            : bat.status === 'Active'
                              ? 'success'
                              : 'neutral'
                      }
                    />
                  </div>
                  <div>
                    <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {bat.productName || bat.productId}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {bat.productSku || '-'} · {bat.warehouseName || bat.warehouseId}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5 text-[11px]">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Qty</span>
                      <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{bat.qty}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Expired</span>
                      <span className="font-mono">{bat.expiryDate || '-'}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500 dark:text-slate-400 block">Garansi</span>
                      <span className="font-mono">{bat.warrantyUntil || '-'}</span>
                    </div>
                  </div>
                  {(canInventory || canDeleteBatch) && (
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                      {canInventory && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenBatchModal(bat)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      )}
                      {canDeleteBatch && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            onRequestDelete({
                              title: 'Hapus Catatan Batch / Serial?',
                              description: 'Catatan batch & serial produk akan dihapus permanen.',
                              detail: `${bat.batchNumber} · ${bat.productName || bat.productId}`,
                              onConfirm: async () => {
                                await onDeleteInventoryBatch(bat.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      <div className="md:hidden">
        <TablePaginationBar
          totalItems={pagedBatches.totalItems}
          currentPage={pagedBatches.currentPage}
          totalPages={pagedBatches.totalPages}
          pageSize={pagedBatches.pageSize}
          startIndex={pagedBatches.startIndex}
          endIndex={pagedBatches.endIndex}
          onPageChange={onBatchPageChange}
          onPageSizeChange={onBatchPageSizeChange}
        />
      </div>

      {/* Desktop Batch Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={batchSelection.allVisibleSelected}
                    indeterminate={batchSelection.someVisibleSelected}
                    onChange={batchSelection.toggleAllVisible}
                    ariaLabel="Pilih semua batch dan serial"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Batch &amp; Serial</th>
                <th className="py-3 px-3 font-semibold">SKU &amp; Produk</th>
                <th className="py-3 px-3 font-semibold">Gudang</th>
                <th className="py-3 px-3 font-semibold text-right">Qty</th>
                <th className="py-3 px-3 font-semibold">Tgl Expired</th>
                <th className="py-3 px-3 font-semibold">Garansi s/d</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {pagedBatches.items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada data batch atau nomor seri.
                  </td>
                </tr>
              ) : (
                pagedBatches.items.map((bat) => {
                  const isExpired = batchAlerts.expired.some((x) => x.id === bat.id);
                  const isSoon = batchAlerts.expiringSoon.some((x) => x.id === bat.id);
                  return (
                    <tr
                      key={bat.id}
                      className={
                        batchSelection.isSelected(bat.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                      }
                    >
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={batchSelection.isSelected(bat.id)}
                          onChange={() => batchSelection.toggleOne(bat.id)}
                          ariaLabel={`Pilih batch ${bat.batchNumber}`}
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {bat.batchNumber}
                        </div>
                        {bat.serialNumber && (
                          <div className="font-mono text-[11px] text-[#1B5E99] dark:text-sky-400">
                            SN: {bat.serialNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {bat.productName || bat.productId}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {bat.productSku || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                        {bat.warehouseName || bat.warehouseId}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {bat.qty}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {bat.expiryDate || '-'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {bat.warrantyUntil || '-'}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel
                          status={isExpired ? 'Expired' : isSoon ? 'Segera Expired' : bat.status}
                          tone={
                            isExpired || bat.status === 'Expired' || bat.status === 'Quarantine'
                              ? 'danger'
                              : isSoon
                                ? 'warning'
                                : bat.status === 'Active'
                                  ? 'success'
                                  : 'neutral'
                          }
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                        {canInventory && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenBatchModal(bat)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        )}
                        {canDeleteBatch && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus batch ${bat.batchNumber}`}
                            onClick={() =>
                              onRequestDelete({
                                title: 'Hapus Catatan Batch / Serial?',
                                description: 'Catatan batch & serial produk akan dihapus permanen.',
                                detail: `${bat.batchNumber} · ${bat.productName || bat.productId}`,
                                onConfirm: async () => {
                                  await onDeleteInventoryBatch(bat.id);
                                },
                              })
                            }
                            className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedBatches.totalItems}
            currentPage={pagedBatches.currentPage}
            totalPages={pagedBatches.totalPages}
            pageSize={pagedBatches.pageSize}
            startIndex={pagedBatches.startIndex}
            endIndex={pagedBatches.endIndex}
            onPageChange={onBatchPageChange}
            onPageSizeChange={onBatchPageSizeChange}
          />
        </div>
      </Card>

      {/* BATCH / SERIAL MODAL */}
      <Dialog
        open={batchModal.open}
        onOpenChange={(open) => !open && setBatchModal((p) => ({ ...p, open: false }))}
      >
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>
              {batchModal.isNew
                ? 'Catat Batch / Nomor Seri Baru'
                : `Edit Batch ${batchModal.batchNumber}`}
            </DialogTitle>
            <DialogDescription>
              Kelola nomor batch, serial number perangkat, tanggal expired, dan masa garansi produk.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onSaveInventoryBatch({
                id: batchModal.id,
                isNew: batchModal.isNew,
                productId: batchModal.productId,
                warehouseId: batchModal.warehouseId,
                batchNumber: batchModal.batchNumber,
                serialNumber: batchModal.serialNumber || undefined,
                qty: Number(batchModal.qty) || 0,
                warrantyUntil: batchModal.warrantyUntil || undefined,
                expiryDate: batchModal.expiryDate || undefined,
                status: batchModal.status,
                notes: batchModal.notes || undefined,
              });
              if (ok) setBatchModal((p) => ({ ...p, open: false }));
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="bat-prod">Produk</Label>
                  <NativeSelect
                    id="bat-prod"
                    value={batchModal.productId}
                    onChange={(e) => setBatchModal((p) => ({ ...p, productId: e.target.value }))}
                  >
                    {stockProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-wh">Gudang</Label>
                  <NativeSelect
                    id="bat-wh"
                    value={batchModal.warehouseId}
                    onChange={(e) => setBatchModal((p) => ({ ...p, warehouseId: e.target.value }))}
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-no">Nomor Batch *</Label>
                  <Input
                    id="bat-no"
                    required
                    placeholder="Contoh: BATCH-2026-11A"
                    value={batchModal.batchNumber}
                    onChange={(e) => setBatchModal((p) => ({ ...p, batchNumber: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-sn">Nomor Seri (Opsional)</Label>
                  <Input
                    id="bat-sn"
                    placeholder="SN-IT-..."
                    value={batchModal.serialNumber}
                    onChange={(e) =>
                      setBatchModal((p) => ({ ...p, serialNumber: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-qty">Kuantitas Batch</Label>
                  <Input
                    id="bat-qty"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={batchModal.qty}
                    onChange={(e) =>
                      setBatchModal((p) => ({ ...p, qty: sanitizeDigits(e.target.value) }))
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-status">Status Batch</Label>
                  <NativeSelect
                    id="bat-status"
                    value={batchModal.status}
                    onChange={(e) =>
                      setBatchModal((p) => ({
                        ...p,
                        status: e.target.value as InventoryBatchStatus,
                      }))
                    }
                  >
                    <option value="Active">Active</option>
                    <option value="Quarantine">Quarantine</option>
                    <option value="Expired">Expired</option>
                    <option value="Depleted">Depleted</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-exp">Tanggal Expired (Opsional)</Label>
                  <Input
                    id="bat-exp"
                    type="date"
                    value={batchModal.expiryDate}
                    onChange={(e) => setBatchModal((p) => ({ ...p, expiryDate: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bat-war">Garansi Berlaku s/d (Opsional)</Label>
                  <Input
                    id="bat-war"
                    type="date"
                    value={batchModal.warrantyUntil}
                    onChange={(e) =>
                      setBatchModal((p) => ({ ...p, warrantyUntil: e.target.value }))
                    }
                  />
                </div>
              </div>
              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 space-y-1.5">
                <Label htmlFor="bat-notes">Catatan Kondisi / Lokasi Rak</Label>
                <Textarea
                  id="bat-notes"
                  rows={3}
                  value={batchModal.notes}
                  onChange={(e) => setBatchModal((p) => ({ ...p, notes: e.target.value }))}
                />
              </div>
            </DialogBody>
            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setBatchModal((p) => ({ ...p, open: false }))}
                >
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Batch
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
