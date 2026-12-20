import { Download, Package, Pencil, Plus, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { BulkActionBar, SelectCheckbox } from '../../../components/ui/BulkActions';
import { DensityToggleButton, TablePaginationBar } from '../../../components/ui/DataTableEnhancements';
import { EmptyState } from '../../../components/ui/EmptyState';
import { Button, Card, CardContent, Input, StatusLabel, TabsContent } from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { useI18n } from '../../../lib/i18n';
import { getCategoryPathLabels } from '../../../models/catalogModel';
import {
  formatCurrency,
  getProductLeadTimeDays,
  getTotalProductStock,
  isIndentNonStockProduct,
  isLowStockProduct,
} from '../../../models/erpLogic';
import type { CatalogCategory, Product } from '../../../models/types';
import { exportTableToCsv } from '../../../services/exportService';
import type { MasterBulkSelection, PaginationSummary } from './masterDataShared';

export interface ProductTableProps {
  products: Product[];
  totalFilteredCount: number;
  lowStockCount?: number;
  catalogCategories: CatalogCategory[];
  canWrite: boolean;
  canDeleteMaster: boolean;
  hasActiveFilter?: boolean;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  selection: MasterBulkSelection;
  pagination: PaginationSummary;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenCreate: () => void;
  onOpenEdit: (product: Product) => void;
  onOpenImportCsv: () => void;
  onResetFilter?: () => void;
  onOpenDetailDrawer: (productId: string) => void;
  onRequestDelete: (product: Product) => void;
  onBulkDelete: ErpController['bulkDeleteProducts'];
}

export function ProductTable({
  products,
  totalFilteredCount,
  lowStockCount,
  catalogCategories,
  canWrite,
  canDeleteMaster,
  hasActiveFilter = false,
  searchQuery = '',
  onSearchChange,
  selection,
  pagination,
  onPageChange,
  onPageSizeChange,
  onOpenCreate,
  onOpenEdit,
  onOpenImportCsv,
  onResetFilter,
  onOpenDetailDrawer,
  onRequestDelete,
  onBulkDelete,
}: ProductTableProps) {
  const { tr } = useI18n();
  const visibleLowStock =
    lowStockCount ?? products.filter((p) => isLowStockProduct(p)).length;

  const productEmptyState = (
    <EmptyState
      icon={<Package className="h-6 w-6" />}
      title={
        hasActiveFilter
          ? tr('Produk Tidak Ditemukan', 'No Matching Products Found')
          : tr('Belum Ada Data Produk', 'No Products Added Yet')
      }
      description={
        hasActiveFilter
          ? tr(
              'Tidak ada produk yang cocok dengan kata kunci pencarian saat ini. Ubah atau reset pencarian untuk melihat seluruh katalog.',
              'No products match your current search query. Adjust or reset the search to view the full catalog.'
            )
          : tr(
              'Tambahkan produk atau jasa secara manual maupun melalui import CSV untuk memulai transaksi pembelian, stok, dan penjualan.',
              'Add products or services manually or via CSV import to start managing purchasing, inventory, and sales.'
            )
      }
      primaryAction={
        hasActiveFilter && onResetFilter
          ? {
              label: tr('Reset Pencarian', 'Reset Search'),
              onClick: onResetFilter,
              icon: <RotateCcw className="h-3.5 w-3.5" />,
              variant: 'outline',
            }
          : canWrite
            ? {
                label: tr('Tambah Produk', 'Add Product'),
                onClick: onOpenCreate,
                icon: <Plus className="h-4 w-4" />,
              }
            : undefined
      }
      secondaryAction={
        hasActiveFilter
          ? canWrite
            ? {
                label: tr('Tambah Produk', 'Add Product'),
                onClick: onOpenCreate,
                icon: <Plus className="h-4 w-4" />,
                variant: 'accent',
              }
            : undefined
          : canWrite
            ? {
                label: tr('Import CSV', 'Import CSV'),
                onClick: onOpenImportCsv,
                icon: <Upload className="h-3.5 w-3.5" />,
              }
            : undefined
      }
      className="border-0 bg-transparent py-8"
    />
  );

  return (
    <TabsContent value="products" className="space-y-3">
      <div
        data-testid="product-table-toolbar"
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          {onSearchChange && (
            <div className="relative w-full sm:w-72">
              <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                aria-label={tr('Cari produk (SKU, nama, brand, kategori)', 'Search products (SKU, name, brand, category)')}
                placeholder={tr('Cari SKU, nama, brand, kategori...', 'Search SKU, name, brand, category...')}
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                className="pl-9 pr-8 h-9 min-h-[36px] md:min-h-[36px]"
              />
              {searchQuery.trim() !== '' && (
                <button
                  type="button"
                  aria-label={tr('Hapus pencarian produk', 'Clear product search')}
                  onClick={() => onSearchChange('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 whitespace-nowrap">
              {tr('Katalog', 'Catalog')} ({totalFilteredCount})
            </span>
            <StatusLabel
              status={
                visibleLowStock > 0
                  ? tr(`${visibleLowStock} Stok Menipis`, `${visibleLowStock} Low Stock`)
                  : tr('Stok Aman', 'Stock OK')
              }
              tone={visibleLowStock > 0 ? 'warning' : 'success'}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          <DensityToggleButton />
          {canWrite && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Import CSV Produk"
                onClick={onOpenImportCsv}
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </Button>
              <Button type="button" variant="accent" size="sm" onClick={onOpenCreate}>
                <Plus className="h-4 w-4" />
                Tambah Produk
              </Button>
            </>
          )}
        </div>
      </div>

      <BulkActionBar
        selectedCount={selection.selectedCount}
        itemLabel="produk"
        onClear={selection.clearSelection}
        actions={[
          {
            id: 'export-prd-csv',
            label: 'Export Terpilih CSV',
            icon: <Download className="h-3.5 w-3.5" />,
            variant: 'outline',
            onClick: () => {
              const picked = products.filter((p) => selection.isSelected(p.id));
              exportTableToCsv(
                'Master_Produk_Terpilih',
                ['SKU', 'Nama Produk', 'Kategori', 'Satuan', 'Mata Uang', 'Harga Beli', 'Harga Jual', 'Total Stok', 'Kebijakan Stok', 'Lead Time (Hari)'],
                picked.map((p) => [
                  p.sku,
                  p.name,
                  p.categoryName || '-',
                  p.uomCode,
                  p.currency,
                  p.buyPrice,
                  p.sellPrice,
                  p.isService ? 0 : getTotalProductStock(p),
                  p.isService
                    ? 'Service / Jasa'
                    : isIndentNonStockProduct(p)
                      ? 'Tidak Wajib Stok (Indent)'
                      : 'Wajib Stok',
                  p.isService ? 0 : getProductLeadTimeDays(p),
                ])
              );
              toast.success(`${picked.length} produk diekspor ke CSV.`);
            },
          },
          ...(canDeleteMaster
            ? [
                {
                  id: 'delete-prd',
                  label: 'Hapus Terpilih',
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  variant: 'destructive' as const,
                  requiresConfirm: true,
                  confirmLabel: 'Konfirmasi Hapus',
                  onClick: async () => {
                    const ids = Array.from(selection.selectedIds);
                    const deletedCount = await onBulkDelete(ids);
                    if (deletedCount > 0) selection.clearSelection();
                  },
                },
              ]
            : []),
        ]}
      />

      {/* Mobile Products Select All + Bounded Scroll Cards */}
      {products.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3 py-2 text-xs md:hidden">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <SelectCheckbox
              checked={selection.allVisibleSelected}
              indeterminate={selection.someVisibleSelected}
              onChange={selection.toggleAllVisible}
              ariaLabel="Pilih semua produk"
            />
            <span>Pilih Semua ({products.length})</span>
          </label>
          {selection.selectedCount > 0 && (
            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">
              {selection.selectedCount} dipilih
            </span>
          )}
        </div>
      )}

      <div className="space-y-3 md:hidden">
        {products.length === 0 ? (
          <Card>
            <CardContent className="p-2">{productEmptyState}</CardContent>
          </Card>
        ) : (
          products.map((p) => {
            const total = getTotalProductStock(p);
            const low = isLowStockProduct(p);
            const isIndent = isIndentNonStockProduct(p);
            const leadDays = getProductLeadTimeDays(p);
            return (
              <Card
                key={`m_prd_${p.id}`}
                className={selection.isSelected(p.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD] dark:bg-white/[0.04]' : ''}
              >
                <CardContent className="p-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SelectCheckbox
                        checked={selection.isSelected(p.id)}
                        onChange={() => selection.toggleOne(p.id)}
                        ariaLabel={`Pilih produk ${p.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => onOpenDetailDrawer(p.id)}
                        aria-label={`Buka detail ${p.name}`}
                        className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer"
                      >
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 rounded-lg object-cover border border-slate-200 dark:border-white/[0.08] shrink-0"
                          />
                        ) : (
                          <div className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                            <Package className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 group-hover:text-[#1B5E99] group-hover:underline truncate">
                            {p.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {p.sku}
                            {p.brand ? ` · ${p.brand}` : ''}
                          </div>
                          <div className="text-[11px] text-[#1B5E99] dark:text-sky-400 truncate">
                            {getCategoryPathLabels(
                              catalogCategories,
                              p.catalogCategoryId,
                              p.subCategoryId,
                              p.subSubCategoryId,
                              {
                                categoryName: p.categoryName,
                                subCategoryName: p.subCategoryName,
                                subSubCategoryName: p.subSubCategoryName,
                              }
                            ).join(' › ') || p.categoryName}
                          </div>
                        </div>
                      </button>
                    </div>
                    <StatusLabel
                      status={
                        p.isService
                          ? tr('Service / Jasa', 'Service')
                          : isIndent
                            ? tr(`Indent · LT ${leadDays} hr`, `Indent · LT ${leadDays}d`)
                            : low
                              ? tr(`Stok Menipis (${total})`, `Low Stock (${total})`)
                              : `${total} ${p.uomCode}`
                      }
                      tone={p.isService ? 'info' : isIndent ? 'neutral' : low ? 'warning' : 'success'}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] p-2.5">
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Harga Beli</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {formatCurrency(p.buyPrice, p.currency)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Harga Jual</span>
                      <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                        {formatCurrency(p.sellPrice, p.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-100 dark:border-white/[0.06]">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Detail produk ${p.name}`}
                      onClick={() => onOpenDetailDrawer(p.id)}
                    >
                      Detail
                    </Button>
                    {canWrite && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenEdit(p)}
                        className="flex-1"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    )}
                    {canDeleteMaster && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onRequestDelete(p)}
                        className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      </div>

      {/* Desktop Products Table */}
      <Card className="hidden md:block">
        <div className="erp-table-scroll max-h-[540px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-white/[0.08] shadow-[0_1px_0_0_rgba(226,232,240,1)]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-10">
                  <SelectCheckbox
                    checked={selection.allVisibleSelected}
                    indeterminate={selection.someVisibleSelected}
                    onChange={selection.toggleAllVisible}
                    ariaLabel="Pilih semua produk"
                  />
                </th>
                <th className="py-3 px-3 font-semibold">SKU &amp; Nama Produk</th>
                <th className="py-3 px-3 font-semibold">Kategori</th>
                <th className="py-3 px-3 font-semibold text-right">Harga Beli</th>
                <th className="py-3 px-3 font-semibold text-right">Harga Jual</th>
                <th className="py-3 px-3 font-semibold text-right">Total Stok</th>
                <th className="py-3 px-3 font-semibold">Status Stok</th>
                <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-4">
                    {productEmptyState}
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const total = getTotalProductStock(p);
                  const low = isLowStockProduct(p);
                  const isIndent = isIndentNonStockProduct(p);
                  const leadDays = getProductLeadTimeDays(p);
                  return (
                    <tr
                      key={p.id}
                      className={selection.isSelected(p.id) ? 'bg-[#EFF5FB]/70 dark:bg-sky-500/10' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'}
                    >
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={selection.isSelected(p.id)}
                          onChange={() => selection.toggleOne(p.id)}
                          ariaLabel={`Pilih produk ${p.name}`}
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => onOpenDetailDrawer(p.id)}
                          aria-label={`Buka detail ${p.name}`}
                          className="flex items-center gap-3 text-left group cursor-pointer"
                        >
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 rounded object-cover border border-slate-200 dark:border-white/[0.08] shrink-0"
                            />
                          ) : (
                            <div className="h-9 w-9 rounded bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center shrink-0">
                              <Package className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-[#1B5E99] group-hover:underline flex items-center gap-1.5 flex-wrap">
                              <span>{p.name}</span>
                              {p.brand && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                                  {p.brand}
                                </span>
                              )}
                              {p.isService && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#EBF3FA] dark:bg-sky-500/15 text-[#154C7E] dark:text-sky-300 text-[10px] font-semibold">
                                  Service / Non-Stok
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {p.sku} · {p.uomCode}
                              {(p.galleryImages?.length || 0) > 1 ? ` · ${p.galleryImages?.length} foto` : ''}
                              {(p.variants?.length || 0) > 0 ? ` · ${p.variants?.length} varian` : ''}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {getCategoryPathLabels(
                            catalogCategories,
                            p.catalogCategoryId,
                            p.subCategoryId,
                            p.subSubCategoryId,
                            {
                              categoryName: p.categoryName,
                              subCategoryName: p.subCategoryName,
                              subSubCategoryName: p.subSubCategoryName,
                            }
                          ).join(' › ') || p.categoryName || 'Belum dikategorikan'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(p.buyPrice, p.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                        {formatCurrency(p.sellPrice, p.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {p.isService ? (
                          <span className="text-slate-400 dark:text-slate-500">Non-Stok</span>
                        ) : (
                          <div>
                            <span>{total} {p.uomCode}</span>
                            {isIndent && (
                              <span className="block text-[10px] font-sans text-slate-500 dark:text-slate-400">
                                LT {leadDays} hr
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel
                          status={
                            p.isService
                              ? tr('Service / Jasa', 'Service')
                              : isIndent
                                ? tr(`Tidak Wajib Stok · LT ${leadDays} hr`, `Non-Stock · LT ${leadDays}d`)
                                : low
                                  ? tr(`Stok Menipis (Min ${p.minStock})`, `Low Stock (Min ${p.minStock})`)
                                  : tr('Stok Aman', 'In Stock')
                          }
                          tone={p.isService ? 'info' : isIndent ? 'neutral' : low ? 'warning' : 'success'}
                        />
                      </td>
                      <td className="sticky-action-col py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Detail produk ${p.name}`}
                          onClick={() => onOpenDetailDrawer(p.id)}
                        >
                          Detail
                        </Button>
                        {canWrite && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Edit produk ${p.name}`}
                            onClick={() => onOpenEdit(p)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {canDeleteMaster && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus produk ${p.name}`}
                            onClick={() => onRequestDelete(p)}
                            className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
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
        <TablePaginationBar
          totalItems={pagination.totalItems}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          pageSize={pagination.pageSize}
          startIndex={pagination.startIndex}
          endIndex={pagination.endIndex}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      </Card>
    </TabsContent>
  );
}
