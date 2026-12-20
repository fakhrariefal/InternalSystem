import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  FileSpreadsheet,
  Package,
  PackageSearch,
  QrCode,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { getCatalogMonogram } from '../../../models/catalogModel';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import {
  DensityToggleButton,
  TablePaginationBar,
} from '../../../components/ui/DataTableEnhancements';
import { EmptyState } from '../../../components/ui/EmptyState';
import {
  Button,
  Card,
  CardContent,
  Input,
  NativeSelect,
  StatusLabel,
} from '../../../components/ui/primitives';
import type { useBulkSelection } from '../../../hooks/useBulkSelection';
import { cn } from '../../../lib/utils';
import {
  convertToIdr,
  formatCurrency,
  getProductLeadTimeDays,
  getTotalProductStock,
  isIndentNonStockProduct,
  isLowStockProduct,
} from '../../../models/erpLogic';
import type { GlobalSearchEntityType, paginateItems } from '../../../models/erpUpgrades';
import type { CompanySettings, Product, Warehouse } from '../../../models/types';
import type {
  StockAvailabilityFilter,
  StockQuickCounts,
  StockSortOption,
} from '../utils/inventoryStockFilters';

export interface RealTimeStockTableProps {
  filteredStockProducts: Product[];
  pagedStock: ReturnType<typeof paginateItems<Product>>;
  stockSelection: ReturnType<typeof useBulkSelection>;
  warehouses: Warehouse[];
  visibleWarehouses: Warehouse[];
  selectedWh: string;
  setSelectedWh: Dispatch<SetStateAction<string>>;
  onlyInSelectedWh: boolean;
  setOnlyInSelectedWh: Dispatch<SetStateAction<boolean>>;
  skuSearch: string;
  setSkuSearch: Dispatch<SetStateAction<string>>;
  availabilityFilter: StockAvailabilityFilter;
  setAvailabilityFilter: Dispatch<SetStateAction<StockAvailabilityFilter>>;
  selectedCategory: string;
  setSelectedCategory: Dispatch<SetStateAction<string>>;
  selectedBrand: string;
  setSelectedBrand: Dispatch<SetStateAction<string>>;
  sortBy: StockSortOption;
  setSortBy: Dispatch<SetStateAction<StockSortOption>>;
  categoryOptions: string[];
  brandOptions: string[];
  quickCounts: StockQuickCounts;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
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
  onlyInSelectedWh,
  setOnlyInSelectedWh,
  skuSearch,
  setSkuSearch,
  availabilityFilter,
  setAvailabilityFilter,
  selectedCategory,
  setSelectedCategory,
  selectedBrand,
  setSelectedBrand,
  sortBy,
  setSortBy,
  categoryOptions,
  brandOptions,
  quickCounts,
  hasActiveFilters,
  onResetFilters,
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
  const quickTabs: Array<{
    key: StockAvailabilityFilter;
    label: string;
    count: number;
    dotClass: string;
    activeClass: string;
  }> = [
    {
      key: 'ALL',
      label: 'Semua',
      count: quickCounts.all,
      dotClass: 'bg-slate-400',
      activeClass: 'border-[#0B1B3A] bg-[#0B1B3A] dark:border-sky-500 dark:bg-sky-500 text-white',
    },
    {
      key: 'READY',
      label: 'Ready Stock',
      count: quickCounts.ready,
      dotClass: 'bg-emerald-500',
      activeClass: 'border-emerald-700 bg-emerald-700 text-white',
    },
    {
      key: 'LOW',
      label: 'Stok Menipis',
      count: quickCounts.low,
      dotClass: 'bg-amber-500',
      activeClass: 'border-amber-600 bg-amber-600 text-white',
    },
    {
      key: 'OUT',
      label: 'Stok Habis',
      count: quickCounts.out,
      dotClass: 'bg-red-500',
      activeClass: 'border-red-600 bg-red-600 text-white',
    },
    {
      key: 'INDENT',
      label: 'Indent',
      count: quickCounts.indent,
      dotClass: 'bg-[#1B5E99]',
      activeClass: 'border-[#1B5E99] bg-[#1B5E99] text-white',
    },
  ];

  const handleHeaderAtpSort = () => {
    setSortBy((prev) => (prev === 'ATP_DESC' ? 'ATP_ASC' : 'ATP_DESC'));
  };

  const handleHeaderOnHandSort = () => {
    setSortBy((prev) => (prev === 'ON_HAND_DESC' ? 'DEFAULT' : 'ON_HAND_DESC'));
  };

  const handleHeaderNameSort = () => {
    setSortBy((prev) => (prev === 'NAME_ASC' ? 'DEFAULT' : 'NAME_ASC'));
  };

  return (
    <div className="space-y-3">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5 space-y-3">
        {/* Header & Utility Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="space-y-0.5">
            <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 block">
              Posisi Stok Multi-Gudang &amp; ATP ({filteredStockProducts.length} dari {quickCounts.all} SKU Fisik)
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              Memisahkan stok fisik (On Hand), unit yang sudah dipesan SO aktif (Reserved), dan stok
              siap jual (ATP).
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <Button type="button" variant="outline" size="sm" onClick={onResetFilters}>
                <RotateCcw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Reset Filter
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onOpenScannerLookup}>
              <QrCode className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
              Scan Barcode / QR
            </Button>
            <DensityToggleButton />
          </div>
        </div>

        {/* Quick Availability Filter Strip */}
        <div
          role="group"
          aria-label="Filter cepat status stok"
          className="flex flex-wrap items-center gap-1.5"
        >
          {quickTabs.map((tab) => {
            const active = availabilityFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => setAvailabilityFilter(tab.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? tab.activeClass
                    : 'border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-2 w-2 rounded-full shrink-0',
                    active ? 'bg-white dark:bg-[#111827]' : tab.dotClass
                  )}
                />
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'font-mono text-[11px] font-semibold tabular-nums rounded px-1 py-0.2',
                    active ? 'bg-white/20 text-white' : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400'
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Warehouse, Category, Brand & Sort Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_minmax(160px,1fr)_minmax(145px,1fr)_minmax(140px,0.9fr)_minmax(150px,1fr)] gap-2 items-center">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              aria-label="Cari SKU, nama produk, brand, atau kategori"
              placeholder="Cari SKU, nama, brand, kategori..."
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              className="pl-8 pr-8 min-h-[44px] md:min-h-[40px] h-10 text-xs"
            />
            {skuSearch && (
              <button
                type="button"
                aria-label="Hapus kata kunci pencarian"
                onClick={() => setSkuSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div>
            <NativeSelect
              aria-label="Filter gudang"
              value={selectedWh}
              onChange={(e) => setSelectedWh(e.target.value)}
              className="w-full h-10 text-xs"
            >
              <option value="ALL">Semua Gudang ({warehouses.length})</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <NativeSelect
              aria-label="Filter kategori"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full h-10 text-xs"
            >
              <option value="ALL">Semua Kategori</option>
              {categoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <NativeSelect
              aria-label="Filter brand"
              value={selectedBrand}
              onChange={(e) => setSelectedBrand(e.target.value)}
              className="w-full h-10 text-xs"
            >
              <option value="ALL">Semua Brand</option>
              {brandOptions.map((brand) => (
                <option key={brand} value={brand}>
                  {brand}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <NativeSelect
              aria-label="Urutkan stok"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as StockSortOption)}
              className="w-full h-10 text-xs"
            >
              <option value="DEFAULT">Urut: Default</option>
              <option value="ATP_DESC">ATP Terbanyak</option>
              <option value="ATP_ASC">ATP Paling Sedikit</option>
              <option value="ON_HAND_DESC">On Hand Terbanyak</option>
              <option value="VALUE_DESC">Nilai Stok Tertinggi</option>
              <option value="NAME_ASC">Nama Produk (A–Z)</option>
            </NativeSelect>
          </div>
        </div>

        {selectedWh !== 'ALL' && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyInSelectedWh}
                onChange={(e) => setOnlyInSelectedWh(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 dark:border-white/[0.14] text-[#1B5E99] dark:text-sky-400 focus:ring-[#1B5E99]"
              />
              <span>Hanya tampilkan barang yang tersedia (&gt; 0) di gudang ini</span>
            </label>
          </div>
        )}
      </div>

      {filteredStockProducts.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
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
            icon: <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />,
            variant: 'outline',
            onClick: () => onExportSelectedStock('excel'),
          },
        ]}
      />

      {filteredStockProducts.length === 0 ? (
        <EmptyState
          icon={<PackageSearch className="h-6 w-6" />}
          title="Tidak Ada Produk yang Cocok"
          description="Tidak ditemukan barang yang sesuai dengan filter gudang, status stok, atau kata kunci pencarian saat ini."
          primaryAction={
            hasActiveFilters
              ? {
                  label: 'Reset Semua Filter',
                  icon: <RotateCcw className="h-3.5 w-3.5" />,
                  onClick: onResetFilters,
                }
              : undefined
          }
        />
      ) : (
        <>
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
                  className={stockSelection.isSelected(p.id) ? 'border-[#1B5E99] bg-[#F4F8FC] dark:bg-white/[0.04]' : ''}
                >
                  <CardContent className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <SelectCheckbox
                          checked={stockSelection.isSelected(p.id)}
                          onChange={() => stockSelection.toggleOne(p.id)}
                          ariaLabel={`Pilih stok ${p.name}`}
                          className="mt-1"
                        />
                        <button
                          type="button"
                          onClick={() => onOpenDetailDrawer({ entityType: 'product', id: p.id })}
                          aria-label={`Buka detail ${p.name}`}
                          className="h-11 w-11 rounded-lg shrink-0 overflow-hidden border border-slate-200 dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-white/[0.03] flex items-center justify-center group/mthumb hover:border-[#1B5E99] cursor-pointer"
                        >
                          {p.imageUrl || p.galleryImages?.[0] ? (
                            <img
                              src={p.imageUrl || p.galleryImages?.[0]}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-150 group-hover/mthumb:scale-105"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display = 'none';
                                const fallback = e.currentTarget.parentElement?.querySelector('.stock-thumb-fallback-m') as HTMLElement | null;
                                if (fallback) fallback.style.display = 'flex';
                              }}
                            />
                          ) : null}
                          <div
                            className={cn(
                              'stock-thumb-fallback-m h-full w-full flex flex-col items-center justify-center',
                              p.imageUrl || p.galleryImages?.[0] ? 'hidden' : 'flex'
                            )}
                          >
                            <span className="text-[10px] font-bold text-[#1B5E99] dark:text-sky-400 tracking-tight">
                              {getCatalogMonogram(p.name)}
                            </span>
                            <span className="text-[8px] font-mono text-slate-400 dark:text-slate-500">
                              {p.uomCode}
                            </span>
                          </div>
                        </button>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenDetailDrawer({ entityType: 'product', id: p.id })}
                            className="font-semibold text-[#0B1B3A] dark:text-slate-100 text-left hover:text-[#1B5E99] dark:hover:text-sky-300 hover:underline cursor-pointer block truncate max-w-[190px] sm:max-w-[260px]"
                          >
                            {p.name}
                          </button>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {p.sku} · {p.uomCode}
                            {p.brand ? ` · ${p.brand}` : ''}
                          </div>
                        </div>
                      </div>
                      <StatusLabel
                        status={
                          isIndent
                            ? `Indent · LT ${leadDays} hr`
                            : low
                              ? 'Low Stock'
                              : atp > 0
                                ? 'Ready Stock'
                                : 'Habis'
                        }
                        tone={isIndent ? 'neutral' : low ? 'danger' : atp > 0 ? 'success' : 'danger'}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                      {visibleWarehouses.map((w) => (
                        <div key={w.id}>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block">{w.code}</span>
                          <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                            {p.warehouseStocks[w.id] ?? 0}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-2 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">On Hand</span>
                        <span className="font-mono font-semibold tabular-nums">{total}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Direservasi SO</span>
                        <span className="font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                          {reserved}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 dark:text-slate-400 block">Tersedia (ATP)</span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {atp} {p.uomCode}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                      <div className="space-y-0.5">
                        <span className="text-slate-500 dark:text-slate-400 block">
                          HPP/Unit:{' '}
                          <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {formatCurrency(
                              p.movingAvgCostIdr ??
                                convertToIdr(
                                  p.buyPrice,
                                  p.currency,
                                  settings.defaultExchangeRateUsdIdr
                                ),
                              'IDR'
                            )}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500">
                          {(p.valuationMethod || 'MOVING_AVERAGE') === 'FIFO' ? 'FIFO' : 'Moving Avg'}{' '}
                          ·{' '}
                          {isIndent ? (
                            <span>Tidak Wajib Stok (LT {leadDays} hr)</span>
                          ) : (
                            <>
                              Min/Maks:{' '}
                              <span className="font-mono">
                                {p.minStock}/{p.maxStock}
                              </span>
                            </>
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
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08]">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={stockSelection.allVisibleSelected}
                        indeterminate={stockSelection.someVisibleSelected}
                        onChange={stockSelection.toggleAllVisible}
                        ariaLabel="Pilih semua SKU stok"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">
                      <button
                        type="button"
                        onClick={handleHeaderNameSort}
                        className="inline-flex items-center gap-1 font-semibold hover:text-[#1B5E99] dark:hover:text-sky-300 cursor-pointer"
                      >
                        <span>SKU &amp; Produk</span>
                        {sortBy === 'NAME_ASC' ? (
                          <ArrowUp className="h-3 w-3 text-[#1B5E99] dark:text-sky-400" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                        )}
                      </button>
                    </th>
                    {visibleWarehouses.map((w) => (
                      <th key={w.id} className="py-3 px-3 font-semibold text-right">
                        {w.code}
                      </th>
                    ))}
                    <th className="py-3 px-3 font-semibold text-right">
                      <button
                        type="button"
                        onClick={handleHeaderOnHandSort}
                        className="inline-flex items-center justify-end gap-1 font-semibold hover:text-[#1B5E99] dark:hover:text-sky-300 cursor-pointer ml-auto"
                      >
                        <span>On Hand</span>
                        {sortBy === 'ON_HAND_DESC' ? (
                          <ArrowDown className="h-3 w-3 text-[#1B5E99] dark:text-sky-400" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">Direservasi</th>
                    <th className="py-3 px-3 font-semibold text-right">
                      <button
                        type="button"
                        onClick={handleHeaderAtpSort}
                        className="inline-flex items-center justify-end gap-1 font-semibold hover:text-[#1B5E99] dark:hover:text-sky-300 cursor-pointer ml-auto"
                      >
                        <span>ATP Tersedia</span>
                        {sortBy === 'ATP_DESC' ? (
                          <ArrowDown className="h-3 w-3 text-[#1B5E99] dark:text-sky-400" />
                        ) : sortBy === 'ATP_ASC' ? (
                          <ArrowUp className="h-3 w-3 text-[#1B5E99] dark:text-sky-400" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                        )}
                      </button>
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">HPP / Unit (IDR)</th>
                    <th className="py-3 px-3 font-semibold text-right">Min / Maks</th>
                    <th className="py-3 px-3 font-semibold">Alert</th>
                    <th className="py-3 px-4 font-semibold text-right sticky-action-col">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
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
                          stockSelection.isSelected(p.id) ? 'bg-[#F0F6FC] dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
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
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenDetailDrawer({ entityType: 'product', id: p.id })}
                              aria-label={`Buka detail ${p.name}`}
                              className="relative h-10 w-10 sm:h-11 sm:w-11 rounded-lg shrink-0 overflow-hidden border border-slate-200 dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-white/[0.03] flex items-center justify-center group/thumb hover:border-[#1B5E99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99] cursor-pointer"
                            >
                              {p.imageUrl || p.galleryImages?.[0] ? (
                                <img
                                  src={p.imageUrl || p.galleryImages?.[0]}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  loading="lazy"
                                  className="h-full w-full object-cover transition-transform duration-150 group-hover/thumb:scale-105"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = 'none';
                                    const fallback = e.currentTarget.parentElement?.querySelector('.stock-thumb-fallback') as HTMLElement | null;
                                    if (fallback) fallback.style.display = 'flex';
                                  }}
                                />
                              ) : null}
                              <div
                                className={cn(
                                  'stock-thumb-fallback h-full w-full flex flex-col items-center justify-center',
                                  p.imageUrl || p.galleryImages?.[0] ? 'hidden' : 'flex'
                                )}
                              >
                                <span className="text-[10px] font-bold text-[#1B5E99] dark:text-sky-400 tracking-tight">
                                  {getCatalogMonogram(p.name)}
                                </span>
                                <span className="text-[8px] font-mono text-slate-400 dark:text-slate-500">
                                  {p.uomCode}
                                </span>
                              </div>
                            </button>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onOpenDetailDrawer({ entityType: 'product', id: p.id })}
                                className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1B5E99] dark:hover:text-sky-300 hover:underline text-left block truncate max-w-[280px] lg:max-w-[340px] cursor-pointer"
                              >
                                {p.name}
                              </button>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                                <span>{p.sku}</span>
                                <span>·</span>
                                <span>{p.uomCode}</span>
                                {p.brand && (
                                  <>
                                    <span>·</span>
                                    <span className="text-slate-700 dark:text-slate-300 font-sans">{p.brand}</span>
                                  </>
                                )}
                                <span>·</span>
                                <span className="text-[#154C7E] dark:text-sky-300 font-semibold">
                                  {(p.valuationMethod || 'MOVING_AVERAGE') === 'FIFO' ? 'FIFO' : 'AVG'}
                                </span>
                              </div>
                            </div>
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
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {reserved}
                        </td>
                        <td
                          className={cn(
                            'py-2.5 px-3 text-right font-mono tabular-nums font-bold',
                            atp > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                          )}
                        >
                          {atp}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                          {formatCurrency(hppUnitIdr, 'IDR')}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {isIndent ? (
                            <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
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
                                  : atp > 0
                                    ? 'Normal'
                                    : 'Habis'
                            }
                            tone={
                              isIndent ? 'neutral' : low || atp <= 0 ? 'danger' : 'success'
                            }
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
        </>
      )}
    </div>
  );
}
