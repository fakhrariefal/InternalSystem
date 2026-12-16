import { CheckCircle2, Download, Layers, Mail, MapPin, Phone, QrCode, X } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { cn } from '../lib/utils';
import {
  CATALOG_VALUE_PILLARS,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCategoryPathLabels,
  getItemGalleryImages,
  sanitizeCatalogQty,
  type CatalogCategoryGroup,
  type CustomRfqItem,
  type PublicCompanyProfile,
} from '../models/catalogModel';
import { resolveCompanyLogoSrc, type PdfHeaderStyle } from '../models/pdfHelpers';
import { richHtmlToStructuredLines } from '../models/richTextSanitizer';
import type { CatalogCategory } from '../models/types';
import type { CatalogPdfLayoutMode } from '../utils/catalogPdfExport';
import { CatalogProductImage } from './CatalogProductImage';
import { Button } from './ui/primitives';

interface CatalogBrochurePreviewModalProps {
  open: boolean;
  onClose: () => void;
  company: PublicCompanyProfile;
  groups: CatalogCategoryGroup[];
  categories?: CatalogCategory[];
  customItems?: CustomRfqItem[];
  recipientName?: string;
  publicUrl: string;
  exporting: boolean;
  layoutMode?: CatalogPdfLayoutMode;
  onChangeLayoutMode?: (mode: CatalogPdfLayoutMode) => void;
  headerStyle?: PdfHeaderStyle;
  onChangeHeaderStyle?: (style: PdfHeaderStyle) => void;
  onExportPdf: () => void;
}

export function CatalogBrochurePreviewModal({
  open,
  onClose,
  company,
  groups,
  categories = [],
  customItems = [],
  recipientName,
  publicUrl,
  exporting,
  layoutMode = 'grid',
  onChangeLayoutMode,
  headerStyle = 'clean',
  onChangeHeaderStyle,
  onExportPdf,
}: CatalogBrochurePreviewModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    if (!open || !publicUrl) return;
    let active = true;
    QRCode.toDataURL(publicUrl, {
      width: 180,
      margin: 1,
      color: { dark: '#0B1B3A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, publicUrl]);

  if (!open) return null;

  const totalItems = groups.reduce((sum, g) => sum + g.items.length, 0);
  const logoSrc = resolveCompanyLogoSrc(company.logoUrl);
  const isClassic = headerStyle === 'classic';
  const cleanRecipient = (recipientName || '').trim();
  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[2px] p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau Brosur Katalog ${company.companyName}`}
      data-testid="brochure-preview-modal"
    >
      <div className="bg-slate-100 rounded-xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0B1B3A]">
              Pratinjau Desain Brosur PDF — {company.companyName}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              {groups.length} Kategori · {totalItems} Produk Tayang · Format A4 Siap Cetak &amp; Kirim Klien
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onChangeLayoutMode && (
              <div
                className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-100 text-xs"
                role="group"
                aria-label="Mode tata letak katalog PDF"
              >
                <button
                  type="button"
                  onClick={() => onChangeLayoutMode('grid')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    layoutMode === 'grid'
                      ? 'bg-[#0B1B3A] text-white'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Brosur Grid
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLayoutMode('spec_sheet')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    layoutMode === 'spec_sheet'
                      ? 'bg-[#0B1B3A] text-white'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Spec Sheet
                </button>
              </div>
            )}

            {onChangeHeaderStyle && (
              <div
                className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-100 text-xs"
                role="group"
                aria-label="Gaya kop surat katalog PDF"
              >
                <button
                  type="button"
                  onClick={() => onChangeHeaderStyle('clean')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    headerStyle === 'clean'
                      ? 'bg-[#1B5E99] text-white'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Kop Bersih
                </button>
                <button
                  type="button"
                  onClick={() => onChangeHeaderStyle('classic')}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    headerStyle === 'classic'
                      ? 'bg-[#1B5E99] text-white'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Kop Klasik Navy
                </button>
              </div>
            )}

            <Button
              type="button"
              onClick={onExportPdf}
              disabled={exporting || (totalItems === 0 && customItems.length === 0)}
              className="gap-2"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Menyusun PDF...' : 'Unduh Dokumen PDF'}
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau brosur"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Brochure Canvas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-4xl bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            {/* Editorial Masthead Header */}
            <div
              className={cn(
                'px-6 sm:px-8 py-6 space-y-4',
                isClassic
                  ? 'bg-[#0B1B3A] text-white border-b-4 border-[#D9AA32]'
                  : 'bg-white text-[#0B1B3A] border-b border-slate-200'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  className={cn(
                    'inline-flex items-center',
                    isClassic ? 'bg-white rounded-md px-3 py-1.5' : ''
                  )}
                >
                  <img
                    src={logoSrc}
                    alt={company.companyName}
                    referrerPolicy="no-referrer"
                    className="h-9 w-auto object-contain"
                  />
                </div>
                <div className="text-right">
                  <div
                    className={cn(
                      'text-[11px] font-bold tracking-wider uppercase',
                      isClassic ? 'text-[#D9AA32]' : 'text-[#1B5E99]'
                    )}
                  >
                    {layoutMode === 'spec_sheet'
                      ? 'DOKUMEN SPESIFIKASI TEKNIS B2B'
                      : 'E-KATALOG PRODUK RESMI B2B'}
                  </div>
                  <div
                    className={cn(
                      'mt-0.5 text-[11px] font-mono tabular-nums',
                      isClassic ? 'text-slate-300' : 'text-slate-500'
                    )}
                  >
                    {groups.length} Kategori · {totalItems} Produk · {dateLabel}
                  </div>
                </div>
              </div>

              {!isClassic && (
                <div className="relative h-[2px] w-full bg-[#0B1B3A]">
                  <div className="absolute left-0 top-0 h-[3px] w-28 bg-[#D9AA32]" />
                </div>
              )}

              <div
                className={cn(
                  'space-y-1',
                  isClassic && 'pt-3 border-t border-white/15'
                )}
              >
                {cleanRecipient && (
                  <div
                    className={cn(
                      'text-[11px] font-bold uppercase tracking-wider',
                      isClassic ? 'text-[#D9AA32]' : 'text-[#1B5E99]'
                    )}
                  >
                    Disusun Khusus Untuk: {cleanRecipient}
                  </div>
                )}
                <h3
                  className={cn(
                    'text-xl sm:text-2xl font-extrabold tracking-tight leading-snug',
                    isClassic ? 'text-white' : 'text-[#0B1B3A]'
                  )}
                >
                  {layoutMode === 'spec_sheet'
                    ? 'KATALOG TEKNIS & SPESIFIKASI PRODUK B2B'
                    : 'KATALOG PRODUK & SOLUSI PENGADAAN B2B'}
                </h3>
                <p
                  className={cn(
                    'text-xs sm:text-sm',
                    isClassic ? 'text-slate-300' : 'text-slate-600'
                  )}
                >
                  {company.tagline || 'One Stop Business Solution Untuk Kebutuhan Perusahaan'} —{' '}
                  {company.companyName}
                </p>
              </div>
            </div>

            {/* Editorial Value Strip + Typographic Index */}
            <div className="px-6 sm:px-8 py-5 bg-white space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 bg-[#F8FAFC] border-y border-slate-200 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                {CATALOG_VALUE_PILLARS.map((pillar, index) => (
                  <div key={pillar.title} className="p-3.5 space-y-1">
                    <div className="text-xs font-bold text-[#0B1B3A] flex items-baseline gap-1.5">
                      <span className="font-mono text-[#B88918]">0{index + 1}.</span>
                      <span>{pillar.title}</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600">
                      {pillar.description}
                    </p>
                  </div>
                ))}
              </div>

              {groups.length >= 2 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1B5E99] pb-1.5 border-b border-slate-300">
                    Daftar Isi Kategori (Klik Lompat Halaman di PDF)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 mt-1">
                    {groups.map((grp, gIdx) => (
                      <div
                        key={grp.category.id}
                        className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100"
                      >
                        <span className="flex items-center gap-2 font-semibold text-[#0B1B3A] truncate">
                          <span className="font-mono font-bold text-[#B88918] shrink-0">
                            {String(grp.indexNumber).padStart(2, '0')}
                          </span>
                          <span className="truncate">{grp.category.name}</span>
                        </span>
                        <span className="text-[11px] font-mono text-[#1B5E99] font-semibold shrink-0 tabular-nums">
                          {grp.items.length} item · Hal. {gIdx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Numbered Category Sections */}
            <div className="px-6 sm:px-8 pb-6 space-y-7">
              {groups.length === 0 ? (
                <div className="text-center py-12 text-sm text-slate-500 border border-dashed border-slate-300 rounded-lg">
                  Belum ada produk tayang untuk dimasukkan ke brosur PDF. Aktifkan status tayang
                  pada item katalog terlebih dahulu.
                </div>
              ) : (
                groups.map((group) => (
                  <section key={group.category.id} className="space-y-4">
                    <div>
                      <div className="flex items-baseline justify-between gap-3 pb-1.5">
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="font-mono text-sm font-bold text-[#B88918] shrink-0">
                            {String(group.indexNumber).padStart(2, '0')}
                          </span>
                          <h4 className="text-base font-bold text-[#0B1B3A] tracking-tight truncate">
                            {group.category.name}
                          </h4>
                        </div>
                        <span className="text-xs text-slate-500 font-mono shrink-0 tabular-nums">
                          {group.items.length} Produk
                        </span>
                      </div>
                      <div className="relative h-[2px] w-full bg-[#0B1B3A]">
                        <div className="absolute left-0 top-0 h-[2.5px] w-16 bg-[#D9AA32]" />
                      </div>
                      {group.category.description && (
                        <p className="mt-1.5 text-xs text-slate-600">{group.category.description}</p>
                      )}
                    </div>

                    {layoutMode === 'spec_sheet' ? (
                      <div className="space-y-4">
                        {group.items.map((item) => {
                          const gallery = getItemGalleryImages(item);
                          const hierarchy = getCategoryPathLabels(
                            categories,
                            item.categoryId,
                            item.subCategoryId,
                            item.subSubCategoryId,
                            {
                              categoryName: item.categoryName || group.category.name,
                              subCategoryName: item.subCategoryName,
                              subSubCategoryName: item.subSubCategoryName,
                            }
                          );
                          const structured = item.descriptionHtml
                            ? richHtmlToStructuredLines(item.descriptionHtml)
                            : item.description
                                .split(/\r?\n/)
                                .map((s) => s.trim())
                                .filter(Boolean);
                          const meta = formatCatalogMetaLine(item, { includePrice: false });

                          return (
                            <div
                              key={item.id}
                              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                            >
                              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 text-[11px]">
                                <span className="text-slate-500 truncate">
                                  {hierarchy.join(' › ') || group.category.name}
                                </span>
                                {meta && (
                                  <span className="font-mono font-bold text-[#1B5E99] shrink-0">
                                    {meta}
                                  </span>
                                )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5">
                                <div className="sm:col-span-4 space-y-2.5">
                                  <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-[#F8FAFC]">
                                    <CatalogProductImage
                                      src={gallery[0] || item.imageUrl}
                                      alt={item.name}
                                      categoryName={group.category.name}
                                      aspectClassName="aspect-[4/3]"
                                    />
                                    {item.isFeatured && (
                                      <span className="absolute top-2 left-2 rounded bg-[#D9AA32] text-[#0B1B3A] text-[9px] font-extrabold px-1.5 py-0.5">
                                        UNGGULAN
                                      </span>
                                    )}
                                  </div>
                                  {gallery.length > 1 && (
                                    <div className="grid grid-cols-3 gap-1.5">
                                      {gallery.slice(1, 4).map((url, gIdx) => (
                                        <div
                                          key={`${url}_${gIdx}`}
                                          className="aspect-[4/3] rounded border border-slate-200 overflow-hidden bg-slate-50"
                                        >
                                          <img
                                            src={url}
                                            alt={`${item.name} ${gIdx + 2}`}
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-cover"
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  {item.highlights && (
                                    <div className="rounded-md bg-[#F8FAFC] border border-slate-200 px-2.5 py-2 text-[11px] text-slate-700 leading-snug">
                                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#1B5E99] mb-0.5">
                                        Keunggulan
                                      </div>
                                      {item.highlights}
                                    </div>
                                  )}
                                </div>

                                <div className="sm:col-span-8 flex flex-col justify-between gap-3">
                                  <div className="space-y-2">
                                    <div>
                                      {item.brand && (
                                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#1B5E99]">
                                          {item.brand}
                                        </div>
                                      )}
                                      <div className="text-sm font-bold text-[#0B1B3A]">
                                        {item.name}
                                      </div>
                                    </div>
                                    <ul className="space-y-1 text-xs text-slate-600 leading-relaxed">
                                      {structured.slice(0, 8).map((line, lIdx) => (
                                        <li key={lIdx}>{line}</li>
                                      ))}
                                    </ul>
                                    {item.variants && item.variants.length > 0 && (
                                      <div className="pt-1.5">
                                        <div className="text-[11px] font-bold text-[#0B1B3A] flex items-center gap-1 mb-1">
                                          <Layers className="h-3 w-3 text-[#1B5E99]" />
                                          <span>Variasi / Tipe Tersedia</span>
                                        </div>
                                        <div className="border border-slate-200 rounded-md overflow-hidden">
                                          <table className="w-full text-[11px] text-left">
                                            <thead className="bg-slate-100 text-[#0B1B3A]">
                                              <tr>
                                                <th className="px-2 py-1 font-semibold">Tipe</th>
                                                <th className="px-2 py-1 font-semibold">Varian</th>
                                                <th className="px-2 py-1 font-semibold">Kode / Catatan</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                              {item.variants.slice(0, 5).map((v) => (
                                                <tr key={v.id}>
                                                  <td className="px-2 py-1 text-slate-600">
                                                    {v.attributeType}
                                                  </td>
                                                  <td className="px-2 py-1 font-semibold text-[#0B1B3A]">
                                                    {v.name}
                                                  </td>
                                                  <td className="px-2 py-1 font-mono text-slate-500">
                                                    {v.sku || v.note || '-'}
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                  <div className="text-right text-[11px] font-bold text-[#1B5E99]">
                                    Ajukan Penawaran Produk Ini →
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {group.items.map((item) => {
                          const gallery = getItemGalleryImages(item);
                          const structured = item.descriptionHtml
                            ? richHtmlToStructuredLines(item.descriptionHtml)
                            : [item.description];
                          const varSummary = formatVariantsSummary(item.variants);
                          const kicker = [item.brand?.toUpperCase(), item.sku]
                            .filter(Boolean)
                            .join(' · ');

                          return (
                            <div
                              key={item.id}
                              className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col"
                            >
                              <div className="relative bg-[#F8FAFC] border-b border-slate-200">
                                <CatalogProductImage
                                  src={gallery[0] || item.imageUrl}
                                  alt={item.name}
                                  categoryName={group.category.name}
                                  aspectClassName="aspect-[16/10]"
                                />
                                {item.isFeatured && (
                                  <span className="absolute top-2.5 left-2.5 rounded bg-[#D9AA32] text-[#0B1B3A] text-[9px] font-extrabold px-2 py-0.5">
                                    UNGGULAN
                                  </span>
                                )}
                              </div>
                              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                                <div className="space-y-1.5">
                                  {kicker && (
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#1B5E99] truncate">
                                      {kicker}
                                    </div>
                                  )}
                                  <div className="text-sm font-bold text-[#0B1B3A] leading-snug line-clamp-2">
                                    {item.name}
                                  </div>
                                  <div className="space-y-0.5 text-xs text-slate-600 leading-relaxed">
                                    {structured.slice(0, 4).map((line, lIdx) => (
                                      <p key={lIdx} className="line-clamp-2">
                                        {line}
                                      </p>
                                    ))}
                                  </div>
                                  {varSummary && (
                                    <p className="text-[11px] text-slate-500 truncate pt-0.5">
                                      Varian: {varSummary}
                                    </p>
                                  )}
                                </div>
                                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-mono font-semibold text-slate-500">
                                    {item.unitLabel ? `Satuan: ${item.unitLabel}` : ''}
                                  </span>
                                  <span className="font-bold text-[#1B5E99]">
                                    Minta Penawaran →
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                ))
              )}

              {customItems.length > 0 && (
                <section className="space-y-2.5">
                  <div>
                    <h4 className="text-sm font-bold text-[#0B1B3A] pb-1">
                      Permintaan Barang Khusus / Di Luar Katalog
                    </h4>
                    <div className="h-[2px] w-16 bg-[#D9AA32]" />
                  </div>
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#0B1B3A] text-white">
                        <tr>
                          <th className="px-3 py-2 w-10">No</th>
                          <th className="px-3 py-2">Nama &amp; Spesifikasi Barang</th>
                          <th className="px-3 py-2 text-right w-16">Qty</th>
                          <th className="px-3 py-2 w-20">Satuan</th>
                          <th className="px-3 py-2">Catatan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {customItems.map((c, idx) => (
                          <tr key={c.id}>
                            <td className="px-3 py-2 text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-2 font-semibold text-[#0B1B3A]">{c.name}</td>
                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                              {sanitizeCatalogQty(c.qty, 1)}
                            </td>
                            <td className="px-3 py-2">{c.unitLabel || 'Unit'}</td>
                            <td className="px-3 py-2 text-slate-600">{c.notes || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>

            {/* Bottom Corporate Consultation Bar */}
            <div className="bg-[#0B1B3A] border-t-4 border-[#D9AA32] px-6 sm:px-8 py-5 text-white">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[#D9AA32] text-xs font-semibold uppercase tracking-wider">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Konsultasi &amp; Penawaran Resmi B2B</span>
                  </div>
                  <h4 className="text-base sm:text-lg font-bold">
                    Konsultasikan Kebutuhan Pengadaan Anda
                  </h4>
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-[#D9AA32]" />
                      {company.email || 'sales@domestiqhub.co.id'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-[#D9AA32]" />
                      {company.phone || '+62 21 6518 2200'}
                    </span>
                  </div>
                  <div className="flex items-start gap-1.5 text-xs text-slate-300">
                    <MapPin className="h-3.5 w-3.5 text-[#D9AA32] shrink-0 mt-0.5" />
                    <span>{company.address || 'Jakarta Utara, Indonesia'}</span>
                  </div>
                </div>

                <div className="bg-white rounded-lg p-2.5 text-center shrink-0 w-fit">
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt="QR Code Katalog Online"
                      className="h-20 w-20 object-contain mx-auto"
                    />
                  ) : (
                    <div className="h-20 w-20 flex items-center justify-center text-[#0B1B3A]">
                      <QrCode className="h-10 w-10" />
                    </div>
                  )}
                  <div className="mt-1 text-[9px] font-bold tracking-wider uppercase text-[#0B1B3A]">
                    Scan Katalog Online
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
