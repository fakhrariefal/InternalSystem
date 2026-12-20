import { PackagePlus, QrCode } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
} from '../../../components/ui/primitives';
import { isServiceOrderItem } from '../../../models/erpLogic';
import type { Product, PurchaseOrder } from '../../../models/types';
import { sanitizeDigits } from './inventoryShared';

export interface GoodsReceiptFormProps {
  canReceive: boolean;
  receivablePos: PurchaseOrder[];
  activeGrPo?: PurchaseOrder;
  products: Product[];
  grQtys: Record<string, string>;
  setGrQtys: Dispatch<SetStateAction<Record<string, string>>>;
  grNotes: string;
  setGrNotes: Dispatch<SetStateAction<string>>;
  onSelectGrPo: (poId: string) => void;
  onOpenScannerGr: () => void;
  onReceiveGoodsFromPo: (
    poId: string,
    receiveMap: Record<string, number>,
    notes: string
  ) => Promise<unknown>;
}

export function GoodsReceiptForm({
  canReceive,
  receivablePos,
  activeGrPo,
  products,
  grQtys,
  setGrQtys,
  grNotes,
  setGrNotes,
  onSelectGrPo,
  onOpenScannerGr,
  onReceiveGoodsFromPo,
}: GoodsReceiptFormProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Goods Receipt dari Purchase Order (Partial Receiving Didukung)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!canReceive ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Hanya role Warehouse atau Direktur yang dapat memproses Goods Receipt.
          </p>
        ) : receivablePos.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Tidak ada Purchase Order berstatus Approved/Ordered/Partially Received saat ini.
          </p>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div className="space-y-1 flex-1 max-w-md">
                <Label htmlFor="inv-gr-po">Pilih Purchase Order</Label>
                <NativeSelect
                  id="inv-gr-po"
                  value={activeGrPo?.id || ''}
                  onChange={(e) => {
                    onSelectGrPo(e.target.value);
                    setGrQtys({});
                  }}
                >
                  {receivablePos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} — {po.supplierName} ({po.status})
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={onOpenScannerGr}>
                <QrCode className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                Scan SKU Penerimaan
              </Button>
            </div>

            {activeGrPo && (
              <div className="space-y-4">
                {/* Mobile GR Cards */}
                <div className="space-y-2.5 md:hidden">
                  {activeGrPo.items.map((it, idx) => {
                    const lineKey = `line_${idx}`;
                    const rem = Math.max(0, it.qty - it.fulfilledQty);
                    const isSvc = isServiceOrderItem(it, products);
                    return (
                      <div
                        key={`m_gr_${lineKey}_${it.productId}`}
                        className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3 space-y-2 text-xs"
                      >
                        <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                          <span>
                            {it.sku} — {it.productName}
                          </span>
                          {isSvc && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EBF3FA] dark:bg-sky-500/15 text-[#154C7E] dark:text-sky-300">
                              Service / Non-Stok
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded bg-[#F4F7FB] dark:bg-white/[0.04] p-2 text-[11px]">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">Dipesan</span>
                            <span className="font-mono font-semibold">{it.qty}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 block">Diterima</span>
                            <span className="font-mono font-semibold text-[#1B5E99] dark:text-sky-400">
                              {it.fulfilledQty}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-slate-500 dark:text-slate-400 block">Sisa</span>
                            <span className="font-mono font-semibold">{rem}</span>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-slate-600 dark:text-slate-400">Qty Terima</Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={grQtys[lineKey] ?? grQtys[it.productId] ?? String(rem)}
                            onChange={(e) => {
                              const clean = sanitizeDigits(e.target.value);
                              const clamped = clean ? String(Math.min(rem, Number(clean))) : '0';
                              setGrQtys((prev) => ({
                                ...prev,
                                [lineKey]: clamped,
                              }));
                            }}
                            className="text-right font-mono tabular-nums"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop GR Table */}
                <div className="hidden md:block border border-slate-200 dark:border-white/[0.08] rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08]">
                      <tr>
                        <th className="py-2.5 px-3">Item</th>
                        <th className="py-2.5 px-3 text-right">Dipesan</th>
                        <th className="py-2.5 px-3 text-right">Sudah Diterima</th>
                        <th className="py-2.5 px-3 text-right">Sisa</th>
                        <th className="py-2.5 px-3 text-right">Qty Terima</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {activeGrPo.items.map((it, idx) => {
                        const lineKey = `line_${idx}`;
                        const rem = Math.max(0, it.qty - it.fulfilledQty);
                        const isSvc = isServiceOrderItem(it, products);
                        return (
                          <tr key={`${lineKey}_${it.productId}`}>
                            <td className="py-2.5 px-3 font-medium">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>
                                  {it.sku} — {it.productName}
                                </span>
                                {isSvc && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EBF3FA] dark:bg-sky-500/15 text-[#154C7E] dark:text-sky-300">
                                    Non-Stok
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {it.qty}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {it.fulfilledQty}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {rem}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <Input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                aria-label={`Qty terima ${it.sku} baris ${idx + 1}`}
                                value={grQtys[lineKey] ?? grQtys[it.productId] ?? String(rem)}
                                onChange={(e) => {
                                  const clean = sanitizeDigits(e.target.value);
                                  const clamped = clean
                                    ? String(Math.min(rem, Number(clean)))
                                    : '0';
                                  setGrQtys((prev) => ({
                                    ...prev,
                                    [lineKey]: clamped,
                                  }));
                                }}
                                className="h-9 w-24 ml-auto text-right font-mono tabular-nums"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                  <div className="flex-1 space-y-1 w-full">
                    <Label htmlFor="gr-notes">Catatan Surat Jalan / Penerimaan</Label>
                    <Input
                      id="gr-notes"
                      placeholder="No. SJ / kondisi barang..."
                      value={grNotes}
                      onChange={(e) => setGrNotes(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="accent"
                    className="w-full sm:w-auto"
                    onClick={async () => {
                      const map: Record<string, number> = {};
                      activeGrPo.items.forEach((it, idx) => {
                        const lineKey = `line_${idx}`;
                        const rem = Math.max(0, it.qty - it.fulfilledQty);
                        map[lineKey] =
                          Number(grQtys[lineKey] ?? grQtys[it.productId] ?? rem) || 0;
                      });
                      await onReceiveGoodsFromPo(activeGrPo.id, map, grNotes);
                      setGrQtys({});
                      setGrNotes('');
                    }}
                  >
                    <PackagePlus className="h-4 w-4" />
                    Catat Goods Receipt &amp; Buat AP
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
