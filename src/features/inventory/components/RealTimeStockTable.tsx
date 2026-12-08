import { Download, FileSpreadsheet, QrCode, Search } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import { Button, Card, CardContent, Input, NativeSelect, StatusLabel } from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import type { GlobalSearchEntityType, paginateItems } from '../../../models/erpUpgrades';
import {
  convertToIdr,
  formatCurrency,
  getProductLeadTimeDays,
  getTotalProductStock,
  isIndentNonStockProduct,
  isLowStockProduct,
} from '../../../models/erpLogic';
import type { CompanySettings, Product, Warehouse } from '../../../models/types';

export interface RealTimeStockTableProps {
  filteredStockProducts: Product[];
  pagedStock: ReturnType<typeof paginateItems<Product>>;
  stockSelection: ReturnType<typeof useBulkSelection>;
  warehouses: Warehouse[];
  visibleWarehouses: Warehouse[];
  selectedWh: string;
  setSelectedWh: Dispatch<SetStateAction<string>>;
  skuSearch: string;
  setSkuSearch: Dispatch<SetStateAction<string>>;
  reservedMap: Record<string, number>;
  warehouseReservedMap: Record<string, number>;
  settings: CompanySettings;
  onStockPageChange: (page: number) => void;
  onStockPageSizeChange: (size: number) => void;
  onOpenScannerLookup: () => void;
  onExportSelectedStock: (format: 'csv' | 'excel') => void;
  onOpenStockCard: (productId: string) => void;
  onOpenDetailDrawer: (target: { entityType: GlobalSearchEntityType; id: string }) => void;
}

export function RealTimeStockTable({
  filteredStockProducts,
  pagedStock,
  stockSelection,
  warehouses,
  visibleWarehouses,
  selectedWh,
  setSelectedWh,
  skuSearch,
  setSkuSearch,
  reservedMap,
  warehouseReservedMap,
  settings,
  onStockPageChange,
  onStockPageSizeChange,
  onOpenScannerLookup,
  onExportSelectedStock,
  onOpenStockCard,
  onOpenDetailDrawer,
}: RealTimeStockTableProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="space-y-0.5">
          <span className="text-sm font-semibold text-[#0B1B3A] block">
            Posisi Stok Multi-Gudang &amp; ATP ({filteredStockProducts.length} SKU Fisik)
          </span>
          <span className="text-[11px] text-slate-500 block">
            Memisahkan stok fisik (On Hand), unit yang sudah dipesan SO aktif (Reserved), dan stok
            siap jual (ATP).
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-none sm:w-52">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              aria-label="Cari SKU atau nama produk"
              placeholder="Cari SKU / Produk..."
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              className="pl-8 h-9 text-xs"
            />
          </div>
          <NativeSelect
            aria-label="Filter gudang"
            value={selectedWh}
            onChange={(e) => setSelectedWh(e.target.value)}
            className="w-full sm:w-52"
          >
            <option value="ALL">Semua Gudang ({warehouses.length})</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </NativeSelect>
          <Button type="button" variant="outline" size="sm" onClick={onOpenScannerLookup}>
            <QrCode className="h-3.5 w-3.5 text-[#1B5E99]" />
            Scan Barcode / QR
          </Button>
          <DensityToggleButton />
        </div>
      </div>

      {filteredStockProducts.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <SelectCheckbox
              checked={stockSelection.allVisibleSelected}
              indeterminate={stockSelection.someVisibleSelected}
              onChange={stockSelection.toggleAllVisible}
              ariaLabel="Pilih semua SKU stok"
            />
            <span>Pilih Semua ({filteredStockProducts.length})</span>
          </label>
        </div>
      )}

      <BulkActionBar
        selectedCount={stockSelection.selectedCount}
        itemLabel="SKU stok"
        onClear={stockSelection.clearSelection}
        actions={[
          {
            id: 'export-stock-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => onExportSelectedStock('csv'),
          },
          {
            id: 'export-stock-xlsx',
            label: 'Export Terpilih Excel',
            icon: <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />,
            variant: 'outline',
            onClick: () => onExportSelectedStock('excel'),
          },
        ]}
      />

      {/* Mobile Stock Cards */}
      <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
        {pagedStock.items.map((p) => {
          const total =
            selectedWh === 'ALL' ? getTotalProductStock(p) : p.warehouseStocks[selectedWh] ?? 0;
          const reserved =
            selectedWh === 'ALL'
              ? reservedMap[p.id] ?? 0
              : warehouseReservedMap[`${selectedWh}::${p.id}`] ?? 0;
          const atp = Math.max(0, total - reserved);
          const low = isLowStockProduct(p);
          const isIndent = isIndentNonStockProduct(p);
          const leadDays = getProductLeadTimeDays(p);
          return (
            <Card
              key={`m_stk_${p.id}`}
              className={stockSelection.isSelected(p.id) ? 'border-[#1B5E99] bg-[#F4F8FC]' : ''}
            >
              <CardContent className="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <SelectCheckbox
                      checked={stockSelection.isSelected(p.id)}
                      onChange={() => stockSelection.toggleOne(p.id)}
                      ariaLabel={`Pilih stok ${p.name}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0B1B3A]">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {p.sku} · {p.uomCode}
                      </div>
                    </div>
                  </div>
                  <StatusLabel
                    status={
                      isIndent
                        ? `Indent · LT ${leadDays} hr`
                        : low
                          ? 'Low Stock'
                          : 'Normal'
                    }
                    tone={isIndent ? 'neutral' : low ? 'danger' : 'success'}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] p-2.5">
                  {visibleWarehouses.map((w) => (
                    <div key={w.id}>
                      <span className="text-[10px] text-slate-500 block">{w.code}</span>
                      <span className="font-mono font-semibold text-[#0B1B3A] tabular-nums">
                        {p.warehouseStocks[w.id] ?? 0}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-white p-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">On Hand</span>
                    <span className="font-mono font-semibold tabular-nums">{total}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Direservasi SO</span>
                    <span className="font-mono font-semibold text-amber-700 tabular-nums">
                      {reserved}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-500 block">Tersedia (ATP)</span>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      {atp} {p.uomCode}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-100">
                  <div className="space-y-0.5">
                    <span className="text-slate-500 block">
                      HPP/Unit:{' '}
                      <span className="font-mono font-semibold text-[#0B1B3A]">
                        {formatCurrency(
                          p.movingAvgCostIdr ??
                            convertToIdr(p.buyPrice, p.currency, settings.defaultExchangeRateUsdIdr),
                          'IDR'
                        )}
                      </span>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {(p.valuationMethod || 'MOVING_AVERAGE') === 'FIFO' ? 'FIFO' : 'Moving Avg'} ·{' '}
                      {isIndent ? (
                        <span>Tidak Wajib Stok (LT {leadDays} hr)</span>
                      ) : (
                        <>Min/Maks: <span className="font-mono">{p.minStock}/{p.maxStock}</span></>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenStockCard(p.id)}
                    >
                      Kartu Stok
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Detail stok ${p.sku}`}
                      onClick={() => onOpenDetailDrawer({ entityType: 'product', id: p.id })}
                    >
                      Detail
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="md:hidden">
        <TablePaginationBar
          totalItems={pagedStock.totalItems}
          currentPage={pagedStock.currentPage}
          totalPages={pagedStock.totalPages}
          pageSize={pagedStock.pageSize}
          startIndex={pagedStock.startIndex}
          endIndex={pagedStock.endIndex}
          onPageChange={onStockPageChange}
          onPageSizeChange={onStockPageSizeChange}
        />
      </div>

      {/* Desktop Stock Table */}
      <Card className="hidden md:block">
        <div className="max-h-[500px] overflow-auto erp-table-scroll">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={stockSelection.allVisibleSelected}
                    indeterminate={stockSelection.someVisibleSelected}
                    onChange={stockSelection.toggleAllVisible}
                    ariaLabel="Pilih semua SKU stok"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">SKU &amp; Produk</th>
                {visibleWarehouses.map((w) => (
                  <th key={w.id} className="py-3 px-3 font-semibold text-right">
                    {w.code}
                  </th>
                ))}
                <th className="py-3 px-3 font-semibold text-right">On Hand</th>
                <th className="py-3 px-3 font-semibold text-right">Direservasi</th>
                <th className="py-3 px-3 font-semibold text-right">ATP Tersedia</th>
                <th className="py-3 px-3 font-semibold text-right">HPP / Unit (IDR)</th>
                <th className="py-3 px-3 font-semibold text-right">Min / Maks</th>
                <th className="py-3 px-3 font-semibold">Alert</th>
                <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedStock.items.map((p) => {
                const total =
                  selectedWh === 'ALL'
                    ? getTotalProductStock(p)
                    : p.warehouseStocks[selectedWh] ?? 0;
                const reserved =
                  selectedWh === 'ALL'
                    ? reservedMap[p.id] ?? 0
                    : warehouseReservedMap[`${selectedWh}::${p.id}`] ?? 0;
                const atp = Math.max(0, total - reserved);
                const low = isLowStockProduct(p);
                const isIndent = isIndentNonStockProduct(p);
                const leadDays = getProductLeadTimeDays(p);
                const hppUnitIdr =
                  p.movingAvgCostIdr ??
                  convertToIdr(p.buyPrice, p.currency, settings.defaultExchangeRateUsdIdr);
                return (
                  <tr
                    key={p.id}
                    className={
                      stockSelection.isSelected(p.id) ? 'bg-[#F0F6FC]' : 'hover:bg-slate-50/70'
                    }
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <SelectCheckbox
                        checked={stockSelection.isSelected(p.id)}
                        onChange={() => stockSelection.toggleOne(p.id)}
                        ariaLabel={`Pilih stok ${p.name}`}
                      />
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {p.sku} · {p.uomCode} ·{' '}
                        <span className="text-[#154C7E] font-semibold">
                          {(p.valuationMethod || 'MOVING_AVERAGE') === 'FIFO' ? 'FIFO' : 'AVG'}
                        </span>
                      </div>
                    </td>
                    {visibleWarehouses.map((w) => (
                      <td key={w.id} className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {p.warehouseStocks[w.id] ?? 0}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                      {total}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                      {reserved}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {atp}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0B1B3A]">
                      {formatCurrency(hppUnitIdr, 'IDR')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                      {isIndent ? (
                        <span className="font-sans text-[11px] text-slate-500">
                          Indent ({leadDays} hr)
                        </span>
                      ) : (
                        `${p.minStock} / ${p.maxStock}`
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusLabel
                        status={
                          isIndent
                            ? `Indent · LT ${leadDays} hr`
                            : low
                              ? 'Low Stock'
                              : 'Normal'
                        }
                        tone={isIndent ? 'neutral' : low ? 'danger' : 'success'}
                      />
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1 sticky-action-col">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenStockCard(p.id)}
                      >
                        Kartu Stok
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Detail stok ${p.sku}`}
                        onClick={() => onOpenDetailDrawer({ entityType: 'product', id: p.id })}
                      >
                        Detail
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <TablePaginationBar
            totalItems={pagedStock.totalItems}
            currentPage={pagedStock.currentPage}
            totalPages={pagedStock.totalPages}
            pageSize={pagedStock.pageSize}
            startIndex={pagedStock.startIndex}
            endIndex={pagedStock.endIndex}
            onPageChange={onStockPageChange}
            onPageSizeChange={onStockPageSizeChange}
          />
        </div>
      </Card>
    </div>
  );
}
