import { CheckCircle2, Download, RotateCcw, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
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
import { formatCurrency } from '../../../models/erpLogic';
import type { GoodsReturn, SalesOrder } from '../../../models/types';
import type { SalesConfirmItemDeletePayload } from './salesShared';
import { getSalesReturnTone, sanitizeDigits } from './salesShared';

export interface SalesReturnTabProps {
  salesReturns: GoodsReturn[];
  returnableSos: SalesOrder[];
  canReturn: boolean;
  canInvoice: boolean;
  canDelete: boolean;
  retSelection: ReturnType<typeof useBulkSelection>;
  selectedPendingRetIds: string[];
  onExportSelectedReturns: () => void;
  onOpenReturnModal: () => void;
  onCompleteGoodsReturn: (id: string) => Promise<unknown>;
  onCancelGoodsReturn: (id: string) => Promise<unknown>;
  onBulkCompleteGoodsReturns: (ids: string[]) => Promise<unknown>;
  onBulkCancelGoodsReturns: (ids: string[]) => Promise<unknown>;
  onDeleteGoodsReturn: (id: string) => Promise<unknown>;
  onBulkDeleteGoodsReturns: (ids: string[]) => Promise<unknown>;
  onRequestItemDelete: (payload: SalesConfirmItemDeletePayload) => void;
  // Create Return Modal state
  retOpen: boolean;
  setRetOpen: Dispatch<SetStateAction<boolean>>;
  retSoId: string;
  setRetSoId: Dispatch<SetStateAction<string>>;
  retDate: string;
  setRetDate: Dispatch<SetStateAction<string>>;
  retReason: string;
  setRetReason: Dispatch<SetStateAction<string>>;
  retQtys: Record<string, string>;
  setRetQtys: Dispatch<SetStateAction<Record<string, string>>>;
  onSaveGoodsReturn: (payload: {
    returnType: 'SALES_RETURN';
    referenceOrderId: string;
    returnDate: string;
    reason: string;
    items: Array<{ productId: string; qty: number }>;
  }) => Promise<boolean>;
}

export function SalesReturnTab({
  salesReturns,
  returnableSos,
  canReturn,
  canInvoice,
  canDelete,
  retSelection,
  selectedPendingRetIds,
  onExportSelectedReturns,
  onOpenReturnModal,
  onCompleteGoodsReturn,
  onCancelGoodsReturn,
  onBulkCompleteGoodsReturns,
  onBulkCancelGoodsReturns,
  onDeleteGoodsReturn,
  onBulkDeleteGoodsReturns,
  onRequestItemDelete,
  retOpen,
  setRetOpen,
  retSoId,
  setRetSoId,
  retDate,
  setRetDate,
  retReason,
  setRetReason,
  retQtys,
  setRetQtys,
  onSaveGoodsReturn,
}: SalesReturnTabProps) {
  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5">
        <div>
          <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
            Retur Penjualan / Credit Note ({salesReturns.length})
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Retur dari buyer mengembalikan stok ke gudang dan membalikkan omzet, PPN Keluaran,
            serta HPP otomatis.
          </div>
        </div>
        {canReturn && returnableSos.length > 0 && (
          <Button
            type="button"
            variant="accent"
            size="sm"
            onClick={onOpenReturnModal}
            className="w-full sm:w-auto shrink-0"
          >
            <RotateCcw className="h-4 w-4" />
            Ajukan Retur Penjualan
          </Button>
        )}
      </div>

      {salesReturns.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={retSelection.allVisibleSelected}
              indeterminate={retSelection.someVisibleSelected}
              onChange={retSelection.toggleAllVisible}
              ariaLabel="Pilih semua Retur Penjualan"
            />
            <span>Pilih Semua ({salesReturns.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={retSelection.selectedCount}
        itemLabel="retur penjualan"
        onClear={retSelection.clearSelection}
        actions={[
          {
            id: 'export-sret-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedReturns,
          },
          ...(canInvoice && selectedPendingRetIds.length > 0
            ? [
                {
                  id: 'complete-sret-bulk',
                  label: `Selesaikan (${selectedPendingRetIds.length})`,
                  icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                  variant: 'accent' as const,
                  onClick: async () => {
                    await onBulkCompleteGoodsReturns(selectedPendingRetIds);
                    retSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canReturn && selectedPendingRetIds.length > 0
            ? [
                {
                  id: 'cancel-sret-bulk',
                  label: `Batalkan (${selectedPendingRetIds.length})`,
                  variant: 'outline' as const,
                  onClick: async () => {
                    await onBulkCancelGoodsReturns(selectedPendingRetIds);
                    retSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canDelete
            ? [
                {
                  id: 'delete-sret-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${retSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteGoodsReturns(Array.from(retSelection.selectedIds));
                    retSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {salesReturns.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada dokumen retur penjualan.
            </CardContent>
          </Card>
        ) : (
          salesReturns.map((ret) => (
            <Card
              key={`m_sret_${ret.id}`}
              className={retSelection.isSelected(ret.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
            >
              <CardContent className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <SelectCheckbox
                      checked={retSelection.isSelected(ret.id)}
                      onChange={() => retSelection.toggleOne(ret.id)}
                      ariaLabel={`Pilih retur ${ret.returnNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                        {ret.returnNumber}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Ref: {ret.referenceOrderNumber} · {ret.returnDate}
                      </div>
                    </div>
                  </div>
                  <StatusLabel status={ret.status} tone={getSalesReturnTone(ret.status)} />
                </div>
                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{ret.counterpartyName}</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">{ret.reason}</div>
                <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                  <span className="text-slate-500 dark:text-slate-400">{ret.items.length} item</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(ret.totalAmount, ret.currency)}
                  </span>
                </div>
                {(ret.status === 'Pending' || canDelete) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {ret.status === 'Pending' && canInvoice && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        className="flex-1"
                        onClick={() => void onCompleteGoodsReturn(ret.id)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Selesaikan &amp; Posting
                      </Button>
                    )}
                    {ret.status === 'Pending' && canReturn && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void onCancelGoodsReturn(ret.id)}
                        className="text-red-600 dark:text-rose-400 border-red-200 dark:border-rose-500/25"
                      >
                        Batalkan
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus retur ${ret.returnNumber}`}
                        onClick={() =>
                          onRequestItemDelete({
                            title: 'Hapus Riwayat Retur Penjualan?',
                            description: 'Catatan retur penjualan yang dipilih akan dihapus permanen.',
                            detail: `${ret.returnNumber} · ${ret.counterpartyName} (${ret.status})`,
                            onConfirm: async () => {
                              await onDeleteGoodsReturn(ret.id);
                            },
                          })
                        }
                        className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 ml-auto"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={retSelection.allVisibleSelected}
                    indeterminate={retSelection.someVisibleSelected}
                    onChange={retSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Retur Penjualan"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">No. Retur</th>
                <th className="py-3 px-3 font-semibold">Ref SO</th>
                <th className="py-3 px-3 font-semibold">Buyer</th>
                <th className="py-3 px-3 font-semibold">Alasan</th>
                <th className="py-3 px-3 font-semibold text-right">Nilai Credit Note</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {salesReturns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada dokumen retur penjualan.
                  </td>
                </tr>
              ) : (
                salesReturns.map((ret) => (
                  <tr
                    key={ret.id}
                    className={
                      retSelection.isSelected(ret.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                    }
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <SelectCheckbox
                        checked={retSelection.isSelected(ret.id)}
                        onChange={() => retSelection.toggleOne(ret.id)}
                        ariaLabel={`Pilih retur ${ret.returnNumber}`}
                      />
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {ret.returnNumber}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">
                      {ret.referenceOrderNumber}
                    </td>
                    <td className="py-2.5 px-3 font-medium">{ret.counterpartyName}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">{ret.reason}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(ret.totalAmount, ret.currency)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusLabel status={ret.status} tone={getSalesReturnTone(ret.status)} />
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
                      {ret.status === 'Pending' && canInvoice && (
                        <Button
                          type="button"
                          variant="accent"
                          size="sm"
                          onClick={() => void onCompleteGoodsReturn(ret.id)}
                        >
                          Selesaikan &amp; Posting
                        </Button>
                      )}
                      {ret.status === 'Pending' && canReturn && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void onCancelGoodsReturn(ret.id)}
                          className="text-red-600 dark:text-rose-400 border-red-200 dark:border-rose-500/25"
                        >
                          Batalkan
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus retur ${ret.returnNumber}`}
                          onClick={() =>
                            onRequestItemDelete({
                              title: 'Hapus Riwayat Retur Penjualan?',
                              description: 'Catatan retur penjualan yang dipilih akan dihapus permanen.',
                              detail: `${ret.returnNumber} · ${ret.counterpartyName} (${ret.status})`,
                              onConfirm: async () => {
                                await onDeleteGoodsReturn(ret.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* CREATE SALES RETURN MODAL */}
      <Dialog open={retOpen} onOpenChange={setRetOpen}>
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>Ajukan Retur Penjualan (Credit Note)</DialogTitle>
            <DialogDescription>
              Pilih Sales Order yang sudah dikirim untuk mencatat barang retur dari customer.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const items = Object.entries(retQtys)
                .map(([productId, qtyStr]) => ({ productId, qty: Number(qtyStr) || 0 }))
                .filter((x) => x.qty > 0);
              const ok = await onSaveGoodsReturn({
                returnType: 'SALES_RETURN',
                referenceOrderId: retSoId,
                returnDate: retDate,
                reason: retReason,
                items,
              });
              if (ok) setRetOpen(false);
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="sret-so">Referensi Sales Order</Label>
                  <NativeSelect
                    id="sret-so"
                    value={retSoId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setRetSoId(nextId);
                      const found = returnableSos.find((s) => s.id === nextId);
                      const map: Record<string, string> = {};
                      found?.items.forEach((it) => {
                        map[it.productId] = '0';
                      });
                      setRetQtys(map);
                    }}
                  >
                    {returnableSos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.soNumber} — {s.customerName}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sret-date">Tanggal Retur</Label>
                  <Input
                    id="sret-date"
                    type="date"
                    required
                    value={retDate}
                    onChange={(e) => setRetDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-2.5">
                <Label>Kuantitas Item Diretur</Label>
                <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06] bg-white dark:bg-[#111827]">
                  {(returnableSos.find((s) => s.id === retSoId)?.items || []).map((it) => (
                    <div
                      key={it.productId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                          {it.productName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          Terkirim: {it.fulfilledQty} {it.uomCode}
                        </div>
                      </div>
                      <Input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={retQtys[it.productId] ?? '0'}
                        onChange={(e) =>
                          setRetQtys((prev) => ({
                            ...prev,
                            [it.productId]: sanitizeDigits(e.target.value),
                          }))
                        }
                        className="w-24 text-right font-mono tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                <Label htmlFor="sret-reason">Alasan Retur *</Label>
                <Textarea
                  id="sret-reason"
                  required
                  placeholder="Contoh: Barang tidak sesuai spesifikasi PO / rusak pengiriman..."
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value)}
                />
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 w-full sm:w-auto">
                <Button type="button" variant="outline" onClick={() => setRetOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Dokumen Retur
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
