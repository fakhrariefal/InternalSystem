import { CheckCircle2, Download, Trash2 } from 'lucide-react';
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
import type { GoodsReturn, PurchaseOrder } from '../../../models/types';
import type { PurchaseConfirmItemDeletePayload } from './purchasingShared';
import { getReturnTone, sanitizeDigits } from './purchasingShared';

export interface PurchaseReturnTabProps {
  purchaseReturns: GoodsReturn[];
  returnablePos: PurchaseOrder[];
  allPurchaseOrders: PurchaseOrder[];
  canCompleteReturn: boolean;
  canReturn: boolean;
  canDelete: boolean;
  returnSelection: ReturnType<typeof useBulkSelection>;
  selectedPendingReturnIds: string[];
  onExportSelectedReturns: () => void;
  onCompleteGoodsReturn: (id: string) => Promise<unknown>;
  onCancelGoodsReturn: (id: string) => Promise<unknown>;
  onBulkCompleteGoodsReturns: (ids: string[]) => Promise<unknown>;
  onBulkCancelGoodsReturns: (ids: string[]) => Promise<unknown>;
  onDeleteGoodsReturn: (id: string) => Promise<unknown>;
  onBulkDeleteGoodsReturns: (ids: string[]) => Promise<unknown>;
  onRequestItemDelete: (payload: PurchaseConfirmItemDeletePayload) => void;
  // Create Return Dialog state
  returnOpen: boolean;
  setReturnOpen: Dispatch<SetStateAction<boolean>>;
  retPoId: string;
  setRetPoId: Dispatch<SetStateAction<string>>;
  retDate: string;
  setRetDate: Dispatch<SetStateAction<string>>;
  retReason: string;
  setRetReason: Dispatch<SetStateAction<string>>;
  retQtys: Record<string, string>;
  setRetQtys: Dispatch<SetStateAction<Record<string, string>>>;
  activeRetPo?: PurchaseOrder;
  onSaveGoodsReturn: (payload: {
    returnType: 'PURCHASE_RETURN';
    referenceOrderId: string;
    returnDate: string;
    reason: string;
    items: Array<{ productId: string; qty: number }>;
  }) => Promise<boolean>;
}

export function PurchaseReturnTab({
  purchaseReturns,
  returnablePos,
  allPurchaseOrders,
  canCompleteReturn,
  canReturn,
  canDelete,
  returnSelection,
  selectedPendingReturnIds,
  onExportSelectedReturns,
  onCompleteGoodsReturn,
  onCancelGoodsReturn,
  onBulkCompleteGoodsReturns,
  onBulkCancelGoodsReturns,
  onDeleteGoodsReturn,
  onBulkDeleteGoodsReturns,
  onRequestItemDelete,
  returnOpen,
  setReturnOpen,
  retPoId,
  setRetPoId,
  retDate,
  setRetDate,
  retReason,
  setRetReason,
  retQtys,
  setRetQtys,
  activeRetPo,
  onSaveGoodsReturn,
}: PurchaseReturnTabProps) {
  return (
    <>
      {purchaseReturns.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={returnSelection.allVisibleSelected}
              indeterminate={returnSelection.someVisibleSelected}
              onChange={returnSelection.toggleAllVisible}
              ariaLabel="Pilih semua Retur Pembelian"
            />
            <span>Pilih Semua ({purchaseReturns.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={returnSelection.selectedCount}
        itemLabel="retur pembelian"
        onClear={returnSelection.clearSelection}
        actions={[
          {
            id: 'export-ret-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: onExportSelectedReturns,
          },
          ...(canCompleteReturn && selectedPendingReturnIds.length > 0
            ? [
                {
                  id: 'complete-ret-bulk',
                  label: `Selesaikan (${selectedPendingReturnIds.length})`,
                  icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                  variant: 'accent' as const,
                  onClick: async () => {
                    await onBulkCompleteGoodsReturns(selectedPendingReturnIds);
                    returnSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canReturn && selectedPendingReturnIds.length > 0
            ? [
                {
                  id: 'cancel-ret-bulk',
                  label: `Batalkan (${selectedPendingReturnIds.length})`,
                  variant: 'outline' as const,
                  onClick: async () => {
                    await onBulkCancelGoodsReturns(selectedPendingReturnIds);
                    returnSelection.clearSelection();
                  },
                },
              ]
            : []),
          ...(canDelete
            ? [
                {
                  id: 'delete-ret-bulk',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: `Konfirmasi Hapus (${returnSelection.selectedCount})`,
                  onClick: async () => {
                    await onBulkDeleteGoodsReturns(Array.from(returnSelection.selectedIds));
                    returnSelection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile Purchase Returns Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {purchaseReturns.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada catatan Retur Pembelian.
            </CardContent>
          </Card>
        ) : (
          purchaseReturns.map((ret) => (
            <Card
              key={`m_ret_po_${ret.id}`}
              className={returnSelection.isSelected(ret.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
            >
              <CardContent className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <SelectCheckbox
                      checked={returnSelection.isSelected(ret.id)}
                      onChange={() => returnSelection.toggleOne(ret.id)}
                      ariaLabel={`Pilih retur ${ret.returnNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{ret.returnNumber}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Ref PO: {ret.referenceOrderNumber} · {ret.returnDate}
                      </div>
                    </div>
                  </div>
                  <StatusLabel status={ret.status} tone={getReturnTone(ret.status)} />
                </div>
                <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{ret.counterpartyName}</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">{ret.reason}</div>
                <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] px-3 py-2">
                  <span className="text-slate-500 dark:text-slate-400">Nilai Debit Note</span>
                  <span className="font-mono font-bold tabular-nums text-[#0B1B3A] dark:text-slate-100">
                    {formatCurrency(ret.totalAmount, ret.currency)}
                  </span>
                </div>
                {(ret.status === 'Pending' || canDelete) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {ret.status === 'Pending' && canCompleteReturn && (
                      <Button
                        type="button"
                        variant="accent"
                        size="sm"
                        className="flex-1"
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
                            title: 'Hapus Riwayat Retur Pembelian?',
                            description:
                              'Catatan retur pembelian yang dipilih akan dihapus permanen.',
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

      {/* Desktop Purchase Returns Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={returnSelection.allVisibleSelected}
                    indeterminate={returnSelection.someVisibleSelected}
                    onChange={returnSelection.toggleAllVisible}
                    ariaLabel="Pilih semua Retur Pembelian"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">No. Retur</th>
                <th className="py-3 px-3 font-semibold">Ref. PO</th>
                <th className="py-3 px-3 font-semibold">Supplier</th>
                <th className="py-3 px-3 font-semibold">Tanggal</th>
                <th className="py-3 px-3 font-semibold">Alasan</th>
                <th className="py-3 px-3 font-semibold text-right">Total</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {purchaseReturns.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada catatan Retur Pembelian.
                  </td>
                </tr>
              ) : (
                purchaseReturns.map((ret) => (
                  <tr
                    key={ret.id}
                    className={
                      returnSelection.isSelected(ret.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                    }
                  >
                    <td className="py-3 pl-4 pr-2">
                      <SelectCheckbox
                        checked={returnSelection.isSelected(ret.id)}
                        onChange={() => returnSelection.toggleOne(ret.id)}
                        ariaLabel={`Pilih retur ${ret.returnNumber}`}
                      />
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {ret.returnNumber}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-400">
                      {ret.referenceOrderNumber}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200">{ret.counterpartyName}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {ret.returnDate}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">{ret.reason}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(ret.totalAmount, ret.currency)}
                    </td>
                    <td className="py-3 px-3">
                      <StatusLabel status={ret.status} tone={getReturnTone(ret.status)} />
                    </td>
                    <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                      {ret.status === 'Pending' && canCompleteReturn && (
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
                              title: 'Hapus Riwayat Retur Pembelian?',
                              description:
                                'Catatan retur pembelian yang dipilih akan dihapus permanen.',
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

      {/* CREATE PURCHASE RETURN DIALOG */}
      <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>Buat Retur Pembelian (Debit Note)</DialogTitle>
            <DialogDescription>
              Ajukan pengembalian barang rusak/tidak sesuai ke supplier berdasarkan PO yang telah
              diterima.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!activeRetPo) return;
              const items = activeRetPo.items
                .map((it) => ({
                  productId: it.productId,
                  qty: Number(retQtys[it.productId] || 0),
                }))
                .filter((i) => i.qty > 0);
              const ok = await onSaveGoodsReturn({
                returnType: 'PURCHASE_RETURN',
                referenceOrderId: activeRetPo.id,
                returnDate: retDate,
                reason: retReason,
                items,
              });
              if (ok) setReturnOpen(false);
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="ret-po">Pilih Purchase Order</Label>
                  <NativeSelect
                    id="ret-po"
                    value={retPoId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setRetPoId(nextId);
                      const nextPo = allPurchaseOrders.find((p) => p.id === nextId);
                      const map: Record<string, string> = {};
                      nextPo?.items.forEach((it) => {
                        map[it.productId] = '0';
                      });
                      setRetQtys(map);
                    }}
                  >
                    {(returnablePos.length > 0 ? returnablePos : allPurchaseOrders).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.poNumber} — {p.supplierName}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ret-po-date">Tanggal Retur</Label>
                  <Input
                    id="ret-po-date"
                    type="date"
                    required
                    value={retDate}
                    onChange={(e) => setRetDate(e.target.value)}
                  />
                </div>
              </div>

              {activeRetPo && (
                <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Jumlah Item Diretur
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden bg-white dark:bg-[#111827] divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {activeRetPo.items.map((it) => (
                      <div
                        key={it.productId}
                        className="p-3.5 grid grid-cols-12 gap-3 items-center text-xs"
                      >
                        <div className="col-span-8">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{it.productName}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {it.sku} · Diterima: {it.fulfilledQty} / Order: {it.qty} {it.uomCode}
                          </div>
                        </div>
                        <div className="col-span-4">
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={retQtys[it.productId] ?? '0'}
                            onChange={(e) =>
                              setRetQtys((prev) => ({
                                ...prev,
                                [it.productId]: sanitizeDigits(e.target.value),
                              }))
                            }
                            className="text-right font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-1.5">
                <Label htmlFor="ret-po-reason">Alasan Retur</Label>
                <Textarea
                  id="ret-po-reason"
                  required
                  rows={3}
                  placeholder="Kemasan penyok / spesifikasi tidak sesuai PO..."
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value)}
                />
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button type="button" variant="outline" onClick={() => setReturnOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Pengajuan Retur
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
