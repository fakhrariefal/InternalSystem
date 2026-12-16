import { Download, Eye, FileDown, Plus, Send, ShoppingBag, Sparkles, Trash2, X } from 'lucide-react';
import React from 'react';
import {
  formatCatalogMetaLine,
  getTotalSelectionUnits,
  type CatalogSelectionEntry,
  type CustomRfqItem,
} from '../../models/catalogModel';
import type { PdfHeaderStyle } from '../../models/pdfHelpers';
import type { CatalogItem } from '../../models/types';
import type { CatalogPdfLayoutMode } from '../../utils/catalogPdfExport';
import { CatalogProductImage } from '../CatalogProductImage';
import { Button, NativeSelect } from '../ui/primitives';
import { CatalogQtyStepper } from './CatalogQtyStepper';

export interface SelectedCatalogRow {
  item: CatalogItem;
  entry: CatalogSelectionEntry;
}

interface CatalogSelectionDrawerProps {
  open: boolean;
  selectedRows: SelectedCatalogRow[];
  customItems: CustomRfqItem[];
  selectedCategoryCount: number;
  featuredCount: number;
  totalAllItems: number;
  exportingPdf: boolean;
  onClose: () => void;
  onSelectFeaturedStarter: () => void;
  onClearSelection: () => void;
  onChangeQty: (itemId: string, qty: number) => void;
  onRemoveItem: (itemId: string) => void;
  onChangeCustomQty: (customId: string, qty: number) => void;
  onRemoveCustomItem: (customId: string) => void;
  onOpenRfqModal: (focusCustom?: boolean) => void;
  onDownloadPdf: (mode: 'selected' | 'all') => void;
  onPreviewPdf?: (mode: 'selected' | 'all') => void;
  pdfLayoutMode?: CatalogPdfLayoutMode;
  onChangePdfLayoutMode?: (mode: CatalogPdfLayoutMode) => void;
  pdfHeaderStyle?: PdfHeaderStyle;
  onChangePdfHeaderStyle?: (style: PdfHeaderStyle) => void;
}

export function CatalogSelectionDrawer({
  open,
  selectedRows,
  customItems,
  selectedCategoryCount,
  featuredCount,
  totalAllItems,
  exportingPdf,
  onClose,
  onSelectFeaturedStarter,
  onClearSelection,
  onChangeQty,
  onRemoveItem,
  onChangeCustomQty,
  onRemoveCustomItem,
  onOpenRfqModal,
  onDownloadPdf,
  onPreviewPdf,
  pdfLayoutMode = 'grid',
  onChangePdfLayoutMode,
  pdfHeaderStyle = 'clean',
  onChangePdfHeaderStyle,
}: CatalogSelectionDrawerProps) {
  if (!open) return null;

  const totalItemsCount = selectedRows.length + customItems.length;
  const totalUnits = getTotalSelectionUnits(
    selectedRows.map((r) => r.entry),
    customItems
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0B1B3A]/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Daftar Pilihan Produk E-Katalog"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl border-l border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#0B1B3A] truncate">
              Pilihan Produk Anda ({totalItemsCount})
            </h2>
            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
              {selectedRows.length} produk katalog ({selectedCategoryCount} kategori)
              {customItems.length > 0 ? ` · ${customItems.length} custom` : ''} · Total{' '}
              {totalUnits} unit
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup daftar pilihan"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {totalItemsCount === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
              <div className="mx-auto h-11 w-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#0B1B3A]">
                  Daftar Pilihan Masih Kosong
                </h3>
                <p className="text-xs text-slate-500">
                  Centang produk di katalog atau ajukan barang khusus di luar katalog dalam satu permintaan penawaran.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {featuredCount > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onSelectFeaturedStarter}
                    className="gap-1.5"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#D9AA32]" />
                    Pilih {featuredCount} Produk Unggulan
                  </Button>
                )}
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  onClick={() => onOpenRfqModal(true)}
                  className="gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Request Barang Khusus
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 tabular-nums">
                  {totalItemsCount} Item · {totalUnits} Total Qty
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenRfqModal(true)}
                    className="text-xs font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                  >
                    + Barang Custom
                  </button>
                  <button
                    type="button"
                    onClick={onClearSelection}
                    className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                  >
                    Hapus Pilihan
                  </button>
                </div>
              </div>

              {selectedRows.length > 0 && (
                <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  {selectedRows.map(({ item, entry }) => {
                    const meta = formatCatalogMetaLine(item, { includePrice: false });
                    return (
                      <li key={item.id} className="p-2.5 space-y-2">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 shrink-0 rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                            <CatalogProductImage
                              src={item.imageUrl}
                              alt={item.name}
                              categoryName={item.categoryName}
                              aspectClassName="aspect-square"
                              compact
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-[#0B1B3A] line-clamp-1">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {[item.brand, entry.variantLabel, meta].filter(Boolean).join(' · ') ||
                                item.categoryName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.id)}
                            aria-label={`Hapus ${item.name} dari pilihan`}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pl-14">
                          <span className="text-[11px] text-slate-500">
                            Qty diminta ({item.unitLabel || 'Unit'})
                          </span>
                          <CatalogQtyStepper
                            qty={entry.qty}
                            unitLabel={item.unitLabel}
                            itemName={item.name}
                            onChangeQty={(nextQty) => onChangeQty(item.id, nextQty)}
                            compact
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {customItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-[#1B5E99]">
                    Barang Custom / Di Luar Katalog ({customItems.length})
                  </div>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-[#F8FAFC]">
                    {customItems.map((custom) => (
                      <li key={custom.id} className="p-2.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#0B1B3A]">{custom.name}</div>
                            <div className="text-[11px] text-slate-500">
                              Custom Request · {custom.unitLabel || 'Unit'}
                              {custom.notes ? ` · ${custom.notes}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveCustomItem(custom.id)}
                            aria-label={`Hapus barang custom ${custom.name}`}
                            className="p-1 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500">Qty ({custom.unitLabel || 'Unit'})</span>
                          <CatalogQtyStepper
                            qty={custom.qty}
                            unitLabel={custom.unitLabel}
                            itemName={custom.name}
                            onChangeQty={(nextQty) => onChangeCustomQty(custom.id, nextQty)}
                            compact
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2">
          <Button
            type="button"
            variant="gold"
            onClick={() => onOpenRfqModal(totalItemsCount === 0)}
            className="w-full gap-1.5"
          >
            <Send className="h-4 w-4" />
            <span>
              {totalItemsCount > 0
                ? `Minta Penawaran (${totalItemsCount} Item · ${totalUnits} Qty)`
                : 'Request Barang Khusus / Penawaran'}
            </span>
          </Button>
          {(onChangePdfLayoutMode || onChangePdfHeaderStyle) && (
            <div className="grid grid-cols-2 gap-2">
              {onChangePdfLayoutMode && (
                <NativeSelect
                  value={pdfLayoutMode}
                  onChange={(e) => onChangePdfLayoutMode(e.target.value as CatalogPdfLayoutMode)}
                  aria-label="Format PDF Katalog"
                  className="bg-white text-[11px] h-8 min-h-[32px] md:min-h-[32px] py-1"
                >
                  <option value="grid">Format: Brosur Grid</option>
                  <option value="spec_sheet">Format: Spec Sheet</option>
                </NativeSelect>
              )}
              {onChangePdfHeaderStyle && (
                <NativeSelect
                  value={pdfHeaderStyle}
                  onChange={(e) => onChangePdfHeaderStyle(e.target.value as PdfHeaderStyle)}
                  aria-label="Gaya Kop PDF Katalog"
                  className="bg-white text-[11px] h-8 min-h-[32px] md:min-h-[32px] py-1"
                >
                  <option value="clean">Kop: Bersih Putih</option>
                  <option value="classic">Kop: Klasik Navy</option>
                </NativeSelect>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingPdf || totalItemsCount === 0}
              onClick={() => onDownloadPdf('selected')}
              className="bg-white gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PDF Pilihan</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingPdf || totalAllItems === 0}
              onClick={() => onDownloadPdf('all')}
              className="bg-white gap-1.5"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Semua PDF</span>
            </Button>
          </div>
          {onPreviewPdf && (
            <button
              type="button"
              disabled={totalAllItems === 0 && totalItemsCount === 0}
              onClick={() => onPreviewPdf(totalItemsCount > 0 ? 'selected' : 'all')}
              className="w-full min-h-[34px] rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-[#1B5E99] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>
                {totalItemsCount > 0 ? 'Pratinjau Desain PDF Pilihan' : 'Pratinjau Desain Brosur PDF'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
