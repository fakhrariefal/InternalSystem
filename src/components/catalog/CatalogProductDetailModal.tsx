import { CheckCircle2, ChevronLeft, ChevronRight, Plus, Send, Tag, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  formatCatalogMetaLine,
  getCategoryPathLabels,
  getItemGalleryImages,
  sanitizeCatalogQty,
} from '../../models/catalogModel';
import { sanitizeRichHtml } from '../../models/richTextSanitizer';
import type { CatalogCategory, CatalogItem } from '../../models/types';
import { cn } from '../../lib/utils';
import { CatalogProductImage } from '../CatalogProductImage';
import { Button } from '../ui/primitives';
import { CatalogQtyStepper } from './CatalogQtyStepper';

interface CatalogProductDetailModalProps {
  item: CatalogItem | null;
  categories: CatalogCategory[];
  isInSelection: boolean;
  selectedQty: number;
  selectedVariantLabel?: string;
  onClose: () => void;
  onAddOrUpdateSelection: (itemId: string, qty: number, variantLabel?: string) => void;
  onRemoveFromSelection: (itemId: string) => void;
  onRequestQuoteNow: (itemId: string, qty: number, variantLabel?: string) => void;
}

export function CatalogProductDetailModal({
  item,
  categories,
  isInSelection,
  selectedQty,
  selectedVariantLabel,
  onClose,
  onAddOrUpdateSelection,
  onRemoveFromSelection,
  onRequestQuoteNow,
}: CatalogProductDetailModalProps) {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [draftQty, setDraftQty] = useState<number>(1);

  useEffect(() => {
    if (!item) return;
    setActivePhotoIdx(0);
    setDraftQty(isInSelection ? sanitizeCatalogQty(selectedQty, 1) : 1);
    const matchingVariant =
      selectedVariantLabel && item.variants?.length
        ? item.variants.find((v) => `${v.attributeType}: ${v.name}` === selectedVariantLabel)
        : item.variants?.[0];
    setSelectedVariantId(matchingVariant?.id ?? null);
  }, [item, isInSelection, selectedQty, selectedVariantLabel]);

  if (!item) return null;

  const gallery = getItemGalleryImages(item);
  const safeIdx = activePhotoIdx < gallery.length ? activePhotoIdx : 0;
  const activePhotoSrc = gallery[safeIdx] || item.imageUrl;
  const hierarchyPath = getCategoryPathLabels(
    categories,
    item.categoryId,
    item.subCategoryId,
    item.subSubCategoryId,
    {
      categoryName: item.categoryName,
      subCategoryName: item.subCategoryName,
      subSubCategoryName: item.subSubCategoryName,
    }
  );
  const sanitizedHtml = item.descriptionHtml ? sanitizeRichHtml(item.descriptionHtml) : '';
  const activeVariant = (item.variants || []).find((v) => v.id === selectedVariantId) || null;
  const activeVariantLabel = activeVariant
    ? `${activeVariant.attributeType}: ${activeVariant.name}`
    : undefined;
  const metaLine = formatCatalogMetaLine(item, { includePrice: false });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[1px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Detail ${item.name}`}
      data-testid="product-detail-modal"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
            <span className="font-bold text-[#1B5E99] truncate">
              {hierarchyPath.join(' › ') || item.categoryName}
            </span>
            {item.brand && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#0B1B3A]">
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <Tag className="h-3 w-3 text-[#1B5E99]" />
                {item.brand}
              </span>
            )}
            {item.isFeatured && (
              <span className="inline-flex items-center gap-1 font-bold text-[#B88918]">
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                Produk Unggulan
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail produk"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-12">
          {/* Left Gallery */}
          <div className="sm:col-span-5 bg-slate-50 border-b sm:border-b-0 sm:border-r border-slate-200 p-4 space-y-2.5">
            <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-white">
              <CatalogProductImage
                src={activePhotoSrc}
                alt={item.name}
                categoryName={item.categoryName}
                aspectClassName="aspect-square"
              />
              {gallery.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setActivePhotoIdx((idx) => (idx - 1 + gallery.length) % gallery.length)
                    }
                    aria-label="Foto sebelumnya"
                    className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-[#0B1B3A]/75 text-white flex items-center justify-center hover:bg-[#0B1B3A] cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePhotoIdx((idx) => (idx + 1) % gallery.length)}
                    aria-label="Foto berikutnya"
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-[#0B1B3A]/75 text-white flex items-center justify-center hover:bg-[#0B1B3A] cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <span className="absolute bottom-2 right-2 rounded bg-[#0B1B3A]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                    {safeIdx + 1} / {gallery.length}
                  </span>
                </>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {gallery.map((url, idx) => (
                  <button
                    key={`${url}_${idx}`}
                    type="button"
                    onClick={() => setActivePhotoIdx(idx)}
                    aria-label={`Lihat foto ${idx + 1}`}
                    className={cn(
                      'h-12 w-12 rounded-md overflow-hidden border shrink-0 cursor-pointer transition-all',
                      idx === safeIdx
                        ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/30'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    )}
                  >
                    <img
                      src={url}
                      alt={`${item.name} ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Product Details, Qty & Selection Actions */}
          <div className="sm:col-span-7 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[#0B1B3A] leading-snug">{item.name}</h3>
                {metaLine && (
                  <div className="text-xs font-mono font-semibold text-[#1B5E99] tabular-nums">
                    {metaLine}
                  </div>
                )}
              </div>

              {sanitizedHtml ? (
                <div
                  className="text-sm text-slate-700 leading-relaxed space-y-1.5 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-[#0B1B3A] [&_h4]:text-sm [&_h4]:font-bold [&_h4]:text-[#1B5E99] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5"
                  dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
                />
              ) : (
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                  {item.description}
                </p>
              )}

              {item.variants && item.variants.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-[#0B1B3A]">Pilihan Variasi / Tipe</div>
                  <div className="flex flex-wrap gap-1.5">
                    {item.variants.map((v) => {
                      const isVarActive = activeVariant?.id === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            setSelectedVariantId((cur) => (cur === v.id ? null : v.id))
                          }
                          aria-pressed={isVarActive}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs transition-colors cursor-pointer',
                            isVarActive
                              ? 'border-[#1B5E99] bg-[#EFF5FB] ring-2 ring-[#1B5E99]/20 text-[#0B1B3A]'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          )}
                        >
                          <span className="font-semibold text-[#1B5E99]">{v.attributeType}:</span>
                          <span className="font-medium text-[#0B1B3A]">{v.name}</span>
                          {v.sku && (
                            <span className="font-mono text-[10px] text-slate-500">({v.sku})</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {activeVariant && (
                    <div className="text-[11px] font-medium text-[#1B5E99]">
                      Terpilih: {activeVariant.attributeType} — {activeVariant.name}
                      {activeVariant.sku ? ` · SKU ${activeVariant.sku}` : ''}
                    </div>
                  )}
                </div>
              )}

              {item.highlights && (
                <div className="rounded-lg bg-[#F4F7FB] border border-slate-200 px-3 py-2 text-xs font-medium text-[#0B1B3A]">
                  Keunggulan: {item.highlights}
                </div>
              )}

              {/* Quantity Selector Row */}
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0B1B3A]">Jumlah Kebutuhan (Qty)</div>
                  <div className="text-[11px] text-slate-500">
                    Satuan: {item.unitLabel || 'Unit'} — dapat diubah kembali di form penawaran
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <CatalogQtyStepper
                    qty={draftQty}
                    unitLabel={item.unitLabel}
                    itemName={item.name}
                    onChangeQty={setDraftQty}
                  />
                  {item.unitLabel && (
                    <span className="text-xs font-mono font-semibold text-slate-600">
                      {item.unitLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="gold"
                size="sm"
                onClick={() => onAddOrUpdateSelection(item.id, draftQty, activeVariantLabel)}
                className="gap-1.5"
              >
                {isInSelection ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Simpan Qty ({draftQty})</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah ke Pilihan ({draftQty})</span>
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => {
                  const id = item.id;
                  onClose();
                  onRequestQuoteNow(id, draftQty, activeVariantLabel);
                }}
                className="gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Minta Penawaran</span>
              </Button>
              {isInSelection && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onRemoveFromSelection(item.id)}
                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  Hapus
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Tutup
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
