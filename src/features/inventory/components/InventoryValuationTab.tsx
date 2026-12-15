import { Anchor, Calculator, Download, FileSpreadsheet, Layers, Ship } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
} from '../../../components/ui/primitives';
import {
  buildProductStockCard,
  computeProductValuationSummary,
  formatCurrency,
} from '../../../models/erpLogic';
import type {
  InventoryCostLayer,
  InventoryValuationMethod,
  Product,
  Warehouse,
} from '../../../models/types';
import { exportTableToCsv, exportTableToExcel } from '../../../services/exportService';
import { SearchableProductSelect } from './SearchableProductSelect';

type ProductValuationSummary = ReturnType<typeof computeProductValuationSummary>[number];
type ProductStockCard = ReturnType<typeof buildProductStockCard>;

export interface InventoryValuationTabProps {
  stockProducts: Product[];
  warehouses: Warehouse[];
  canInventory: boolean;
  valuationWhId: string;
  setValuationWhId: Dispatch<SetStateAction<string>>;
  setValuationProdId: Dispatch<SetStateAction<string>>;
  selectedValProduct?: Product;
  selectedValSummary?: ProductValuationSummary;
  selectedProductLayers: InventoryCostLayer[];
  selectedStockCard: ProductStockCard | null;
  totalWarehouseValuationIdr: number;
  totalCapitalizedLandedCostIdr: number;
  totalActiveCostLayers: number;
  editValMethod: InventoryValuationMethod;
  setEditValMethod: Dispatch<SetStateAction<InventoryValuationMethod>>;
  editUnitWeightKg: string;
  setEditUnitWeightKg: Dispatch<SetStateAction<string>>;
  isSavingValConfig: boolean;
  setIsSavingValConfig: Dispatch<SetStateAction<boolean>>;
  onUpdateProductValuationMethod: (
    productId: string,
    method: InventoryValuationMethod,
    unitWeightKg: number
  ) => Promise<unknown>;
}

export function InventoryValuationTab({
  stockProducts,
  warehouses,
  canInventory,
  valuationWhId,
  setValuationWhId,
  setValuationProdId,
  selectedValProduct,
  selectedValSummary,
  selectedProductLayers,
  selectedStockCard,
  totalWarehouseValuationIdr,
  totalCapitalizedLandedCostIdr,
  totalActiveCostLayers,
  editValMethod,
  setEditValMethod,
  editUnitWeightKg,
  setEditUnitWeightKg,
  isSavingValConfig,
  setIsSavingValConfig,
  onUpdateProductValuationMethod,
}: InventoryValuationTabProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-slate-500">
                Total Nilai Persediaan ({valuationWhId === 'ALL' ? 'Semua Gudang' : 'Gudang Terpilih'})
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                {formatCurrency(totalWarehouseValuationIdr, 'IDR')}
              </div>
            </div>
            <Calculator className="h-5 w-5 text-[#1B5E99] shrink-0" />
          </CardContent>
        </Card>
        <Card className="border-[#BFD9EF] bg-[#EBF3FA]/50">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-[#154C7E]">
                Kapitalisasi Landed Cost Aktif
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                {formatCurrency(totalCapitalizedLandedCostIdr, 'IDR')}
              </div>
            </div>
            <Ship className="h-5 w-5 text-[#1B5E99] shrink-0" />
          </CardContent>
        </Card>
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-slate-500">
                Cost Layer Aktif (Sisa Qty &gt; 0)
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                {totalActiveCostLayers} Layer
              </div>
            </div>
            <Layers className="h-5 w-5 text-emerald-700 shrink-0" />
          </CardContent>
        </Card>
        <Card className="border-amber-200 bg-[#FDF7E3]/60">
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-[#8F670D]">
                HPP Efektif ({selectedValProduct?.sku || '-'})
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-[#0B1B3A]">
                {formatCurrency(
                  selectedValSummary
                    ? selectedValSummary.valuationMethod === 'FIFO'
                      ? selectedValSummary.fifoNextUnitCostIdr
                      : selectedValSummary.movingAvgUnitCostIdr
                    : 0,
                  'IDR'
                )}
              </div>
            </div>
            <Anchor className="h-5 w-5 text-[#8F670D] shrink-0" />
          </CardContent>
        </Card>
      </div>

      {/* Filter & Valuation Method Editor */}
      <Card>
        <CardHeader>
          <CardTitle>
            Kartu Stok Lengkap, Lapisan HPP (Cost Layers) &amp; Konfigurasi Valuasi
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3 space-y-1">
              <Label htmlFor="val-prod-select">Produk Fisik</Label>
              <SearchableProductSelect
                id="val-prod-select"
                products={stockProducts}
                value={selectedValProduct?.id || ''}
                warehouseId={valuationWhId}
                onChange={(productId) => setValuationProdId(productId)}
                ariaLabel="Pilih produk untuk Kartu Stok dan HPP"
              />
            </div>
            <div className="md:col-span-3 space-y-1">
              <Label htmlFor="val-wh-select">Filter Gudang</Label>
              <NativeSelect
                id="val-wh-select"
                value={valuationWhId}
                onChange={(e) => setValuationWhId(e.target.value)}
              >
                <option value="ALL">Semua Gudang ({warehouses.length})</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="md:col-span-2 space-y-1">
              <Label htmlFor="val-method-select">Metode Valuasi HPP</Label>
              <NativeSelect
                id="val-method-select"
                disabled={!canInventory}
                value={editValMethod}
                onChange={(e) => setEditValMethod(e.target.value as InventoryValuationMethod)}
              >
                <option value="FIFO">FIFO (First-In First-Out)</option>
                <option value="MOVING_AVERAGE">Moving Average (Rata-Rata)</option>
              </NativeSelect>
            </div>
            <div className="md:col-span-2 space-y-1">
              <Label htmlFor="val-weight-input">Berat/Unit (Kg)</Label>
              <Input
                id="val-weight-input"
                type="number"
                min="0.01"
                step="0.01"
                disabled={!canInventory}
                value={editUnitWeightKg}
                onChange={(e) => setEditUnitWeightKg(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="md:col-span-2 flex flex-wrap gap-2">
              {canInventory && selectedValProduct && (
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  disabled={isSavingValConfig}
                  className="w-full"
                  onClick={async () => {
                    setIsSavingValConfig(true);
                    try {
                      await onUpdateProductValuationMethod(
                        selectedValProduct.id,
                        editValMethod,
                        Number(editUnitWeightKg) || 1
                      );
                    } finally {
                      setIsSavingValConfig(false);
                    }
                  }}
                >
                  {isSavingValConfig ? 'Menyimpan...' : 'Simpan Valuasi'}
                </Button>
              )}
            </div>
          </div>

          {selectedValProduct && selectedStockCard && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-xl border border-slate-200 bg-[#F4F7FB] p-3 text-xs">
              <div>
                <span className="text-[11px] text-slate-500 block">Metode Aktif</span>
                <span className="font-semibold text-[#0B1B3A]">
                  {(selectedValProduct.valuationMethod || 'MOVING_AVERAGE') === 'FIFO'
                    ? 'FIFO (Layer Tertua)'
                    : 'Moving Average'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">Qty Tersedia</span>
                <span className="font-mono font-bold text-[#0B1B3A] tabular-nums">
                  {selectedValSummary?.onHandQty ?? 0} {selectedValProduct.uomCode}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">HPP Moving Avg</span>
                <span className="font-mono font-semibold text-[#154C7E] tabular-nums">
                  {formatCurrency(selectedValSummary?.movingAvgUnitCostIdr ?? 0, 'IDR')}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">HPP FIFO Layer Berikutnya</span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatCurrency(selectedValSummary?.fifoNextUnitCostIdr ?? 0, 'IDR')}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1 sm:text-right">
                <span className="text-[11px] text-slate-500 block">Nilai Persediaan SKU</span>
                <span className="font-mono font-bold text-[#0B1B3A] tabular-nums">
                  {formatCurrency(selectedValSummary?.totalInventoryValueIdr ?? 0, 'IDR')}
                </span>
              </div>
            </div>
          )}

          {/* Active & Historical Cost Layers */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Lapisan Persediaan (Inventory Cost Layers &amp; Batch/Serial)
              </h4>
              <span className="text-[11px] text-slate-500">
                {selectedProductLayers.length} layer tercatat untuk {selectedValProduct?.sku}
              </span>
            </div>

            {/* Mobile Cost Layer Cards */}
            <div className="space-y-2.5 md:hidden">
              {selectedProductLayers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                  Belum ada cost layer masuk untuk produk/gudang ini. Posting GRPO untuk membentuk
                  layer biaya.
                </div>
              ) : (
                selectedProductLayers.map((layer) => (
                  <div
                    key={`m_lay_${layer.id}`}
                    className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-[#0B1B3A]">
                          {layer.sourceDocumentNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {layer.layerDate} · {layer.warehouseName || layer.warehouseId}
                        </div>
                      </div>
                      <StatusLabel
                        status={layer.remainingQty > 0 ? 'Aktif' : 'Habis'}
                        tone={layer.remainingQty > 0 ? 'success' : 'neutral'}
                      />
                    </div>
                    {(layer.batchNumber || layer.serialNumber || layer.expiryDate) && (
                      <div className="text-[11px] font-mono text-[#154C7E] bg-[#EBF3FA] rounded px-2 py-1">
                        {layer.batchNumber ? `Batch: ${layer.batchNumber}` : ''}
                        {layer.serialNumber ? ` · SN: ${layer.serialNumber}` : ''}
                        {layer.expiryDate ? ` · Exp: ${layer.expiryDate}` : ''}
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2 rounded bg-[#F4F7FB] p-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">Qty Sisa / Awal</span>
                        <span className="font-mono font-semibold">
                          {layer.remainingQty} / {layer.initialQty}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">HPP / Unit</span>
                        <span className="font-mono font-semibold text-[#0B1B3A]">
                          {formatCurrency(layer.unitCostIdr, 'IDR')}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 block">Landed / Unit</span>
                        <span className="font-mono text-emerald-700">
                          +{formatCurrency(layer.landedUnitCostIdr, 'IDR')}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Cost Layer Table */}
            <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                    <th className="py-2.5 px-3 font-semibold">Sumber / GRPO</th>
                    <th className="py-2.5 px-3 font-semibold">Gudang</th>
                    <th className="py-2.5 px-3 font-semibold">Batch / Serial / Expired</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Qty Awal</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Qty Sisa</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Harga Beli (IDR)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Landed Cost / Unit</th>
                    <th className="py-2.5 px-3 font-semibold text-right">HPP Efektif / Unit</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai Sisa (IDR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedProductLayers.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-slate-500">
                        Belum ada inventory cost layer untuk produk/gudang yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    selectedProductLayers.map((layer) => (
                      <tr key={layer.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono text-slate-600">{layer.layerDate}</td>
                        <td className="py-2 px-3">
                          <div className="font-mono font-semibold text-[#0B1B3A]">
                            {layer.sourceDocumentNumber}
                          </div>
                          <div className="text-[10px] text-slate-500">{layer.sourceType}</div>
                        </td>
                        <td className="py-2 px-3 text-slate-600">
                          {layer.warehouseName || layer.warehouseId}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                          {layer.batchNumber || layer.serialNumber || layer.expiryDate ? (
                            <div className="space-y-0.5">
                              {layer.batchNumber && <div>Batch: {layer.batchNumber}</div>}
                              {layer.serialNumber && (
                                <div className="text-[#1B5E99]">SN: {layer.serialNumber}</div>
                              )}
                              {layer.expiryDate && (
                                <div className="text-amber-700">Exp: {layer.expiryDate}</div>
                              )}
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {layer.initialQty}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">
                          {layer.remainingQty}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(layer.baseUnitCostIdr, 'IDR')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700">
                          +{formatCurrency(layer.landedUnitCostIdr, 'IDR')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#0B1B3A]">
                          {formatCurrency(layer.unitCostIdr, 'IDR')}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#154C7E]">
                          {formatCurrency(layer.totalCostIdr, 'IDR')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Chronological Stock Card (Kartu Stok + Nilai HPP) */}
          {selectedValProduct && selectedStockCard && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Kartu Stok Kronologis &amp; Riwayat Valuasi HPP ({selectedValProduct.sku})
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Saldo Awal:{' '}
                    <span className="font-mono font-semibold">{selectedStockCard.openingQty}</span>{' '}
                    unit ({formatCurrency(selectedStockCard.openingValueIdr, 'IDR')}) → Saldo Akhir:{' '}
                    <span className="font-mono font-semibold">{selectedStockCard.closingQty}</span>{' '}
                    unit ({formatCurrency(selectedStockCard.closingValueIdr, 'IDR')})
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const headers = [
                        'Tanggal',
                        'No. Dokumen',
                        'Tipe Event',
                        'Gudang',
                        'Batch / SN',
                        'Masuk',
                        'Keluar',
                        'Saldo Qty',
                        'HPP/Unit (IDR)',
                        'Delta Nilai (IDR)',
                        'Saldo Nilai (IDR)',
                        'Catatan',
                      ];
                      const rows = selectedStockCard.rows.map((r) => [
                        r.date,
                        r.documentNumber,
                        r.eventType,
                        r.warehouseName,
                        [r.batchNumber, r.serialNumber, r.expiryDate].filter(Boolean).join(' / ') ||
                          '-',
                        r.qtyIn,
                        r.qtyOut,
                        r.runningQty,
                        r.unitCostIdr,
                        r.valueDeltaIdr,
                        r.runningValueIdr,
                        r.notes || '-',
                      ]);
                      exportTableToCsv(
                        `Kartu_Stok_${selectedValProduct.sku}_${new Date().toISOString().slice(0, 10)}`,
                        headers,
                        rows
                      );
                      toast.success(`Kartu Stok ${selectedValProduct.sku} diekspor ke CSV.`);
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const sheetRows = selectedStockCard.rows.map((r) => ({
                        Tanggal: r.date,
                        'No. Dokumen': r.documentNumber,
                        'Tipe Event': r.eventType,
                        Gudang: r.warehouseName,
                        'Batch / SN':
                          [r.batchNumber, r.serialNumber, r.expiryDate]
                            .filter(Boolean)
                            .join(' / ') || '-',
                        Masuk: r.qtyIn,
                        Keluar: r.qtyOut,
                        'Saldo Qty': r.runningQty,
                        'HPP/Unit (IDR)': r.unitCostIdr,
                        'Delta Nilai (IDR)': r.valueDeltaIdr,
                        'Saldo Nilai (IDR)': r.runningValueIdr,
                        Catatan: r.notes || '-',
                      }));
                      exportTableToExcel(
                        `Kartu_Stok_${selectedValProduct.sku}_${new Date().toISOString().slice(0, 10)}`,
                        'Kartu Stok',
                        sheetRows
                      );
                      toast.success(`Kartu Stok ${selectedValProduct.sku} diekspor ke Excel.`);
                    }}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                    Export Excel
                  </Button>
                </div>
              </div>

              {/* Mobile Stock Card Rows */}
              <div className="space-y-2 md:hidden">
                {selectedStockCard.rows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    Belum ada mutasi stok atau landed cost tercatat untuk SKU ini.
                  </div>
                ) : (
                  selectedStockCard.rows.map((row) => (
                    <div
                      key={`m_sc_${row.id}`}
                      className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono font-bold text-[#0B1B3A]">
                            {row.documentNumber}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.date} · {row.warehouseName}
                          </div>
                        </div>
                        <StatusLabel
                          status={row.eventType}
                          tone={
                            row.eventType === 'GOODS_RECEIPT'
                              ? 'success'
                              : row.eventType === 'GOODS_ISSUE'
                                ? 'warning'
                                : row.eventType === 'LANDED_COST'
                                  ? 'info'
                                  : 'neutral'
                          }
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded bg-[#F4F7FB] p-2 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">In / Out</span>
                          <span className="font-mono font-semibold">
                            +{row.qtyIn} / -{row.qtyOut}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Saldo Qty</span>
                          <span className="font-mono font-bold text-[#0B1B3A]">
                            {row.runningQty}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 block">HPP/Unit</span>
                          <span className="font-mono font-semibold">
                            {formatCurrency(row.unitCostIdr, 'IDR')}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">
                          Delta Nilai:{' '}
                          <span
                            className={`font-mono font-semibold ${
                              row.valueDeltaIdr >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {row.valueDeltaIdr >= 0 ? '+' : ''}
                            {formatCurrency(row.valueDeltaIdr, 'IDR')}
                          </span>
                        </span>
                        <span className="font-mono font-bold text-[#154C7E]">
                          Saldo: {formatCurrency(row.runningValueIdr, 'IDR')}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Stock Card Table */}
              <div className="hidden md:block border border-slate-200 rounded-lg overflow-x-auto max-h-[420px]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Tanggal</th>
                      <th className="py-2.5 px-3 font-semibold">Dokumen</th>
                      <th className="py-2.5 px-3 font-semibold">Tipe</th>
                      <th className="py-2.5 px-3 font-semibold">Gudang &amp; Batch/SN</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Masuk</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Keluar</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Saldo Qty</th>
                      <th className="py-2.5 px-3 font-semibold text-right">HPP / Unit</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Delta Nilai</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Saldo Nilai (IDR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-slate-50/70 font-medium text-slate-600">
                      <td colSpan={6} className="py-2 px-3">
                        Saldo Awal Sebelum Pergerakan Tercatat
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                        {selectedStockCard.openingQty}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">-</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">-</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(selectedStockCard.openingValueIdr, 'IDR')}
                      </td>
                    </tr>
                    {selectedStockCard.rows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-6 text-center text-slate-500">
                          Belum ada transaksi mutasi atau alokasi Landed Cost untuk produk ini.
                        </td>
                      </tr>
                    ) : (
                      selectedStockCard.rows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono text-slate-600">{row.date}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-[#0B1B3A]">
                            {row.documentNumber}
                          </td>
                          <td className="py-2 px-3">
                            <StatusLabel
                              status={row.eventType}
                              tone={
                                row.eventType === 'GOODS_RECEIPT'
                                  ? 'success'
                                  : row.eventType === 'GOODS_ISSUE'
                                    ? 'warning'
                                    : row.eventType === 'LANDED_COST'
                                      ? 'info'
                                      : 'neutral'
                              }
                            />
                          </td>
                          <td className="py-2 px-3 text-slate-600">
                            <div>{row.warehouseName}</div>
                            {(row.batchNumber || row.serialNumber || row.expiryDate) && (
                              <div className="font-mono text-[10px] text-[#154C7E]">
                                {row.batchNumber ? `Batch: ${row.batchNumber}` : ''}
                                {row.serialNumber ? ` · SN: ${row.serialNumber}` : ''}
                                {row.expiryDate ? ` · Exp: ${row.expiryDate}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                            {row.qtyIn > 0 ? `+${row.qtyIn}` : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700 font-semibold">
                            {row.qtyOut > 0 ? `-${row.qtyOut}` : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#0B1B3A]">
                            {row.runningQty}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">
                            {formatCurrency(row.unitCostIdr, 'IDR')}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                              row.valueDeltaIdr >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {row.valueDeltaIdr >= 0 ? '+' : ''}
                            {formatCurrency(row.valueDeltaIdr, 'IDR')}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#154C7E]">
                            {formatCurrency(row.runningValueIdr, 'IDR')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
