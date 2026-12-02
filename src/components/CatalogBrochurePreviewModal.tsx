import { CheckCircle2, Download, Mail, MapPin, Phone, QrCode, X } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import {
  CATALOG_VALUE_PILLARS,
  formatCatalogMetaLine,
  formatVariantsSummary,
  type CatalogCategoryGroup,
  type PublicCompanyProfile,
} from '../models/catalogModel';
import { richHtmlToPlainText } from '../models/richTextSanitizer';
import { CatalogProductImage } from './CatalogProductImage';
import { Button } from './ui/primitives';

interface CatalogBrochurePreviewModalProps {
  open: boolean;
  onClose: () => void;
  company: PublicCompanyProfile;
  groups: CatalogCategoryGroup[];
  publicUrl: string;
  exporting: boolean;
  onExportPdf: () => void;
}

export function CatalogBrochurePreviewModal({
  open,
  onClose,
  company,
  groups,
  publicUrl,
  exporting,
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
  const logoSrc =
    company.logoUrl && !company.logoUrl.startsWith('/src/assets/')
      ? company.logoUrl
      : '/assets/aistudio/image_21c89ab0.png';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[2px] p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau Brosur Katalog PT Domestiq Hub Indonesia"
    >
      <div className="bg-slate-100 rounded-xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Action Bar */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0B1B3A]">
              Pratinjau Desain Brosur PDF — {company.companyName}
            </h2>
            <p className="text-xs text-slate-500">
              {groups.length} Kategori · {totalItems} Produk Tayang · Format A4 Siap Cetak & Kirim Klien
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              onClick={onExportPdf}
              disabled={exporting || totalItems === 0}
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
            {/* Masthead Header */}
            <div className="bg-[#F4F7FB] border-b-2 border-[#D9AA32] px-6 py-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="bg-white rounded-lg border border-slate-200 px-3.5 py-2 inline-flex items-center">
                  <img
                    src={logoSrc}
                    alt={company.companyName}
                    referrerPolicy="no-referrer"
                    className="h-9 w-auto object-contain"
                  />
                </div>
                <div className="text-right">
                  <div className="inline-block bg-[#0B1B3A] text-[#D9AA32] text-[11px] font-bold tracking-wider uppercase px-3 py-1 rounded">
                    E-Katalog Resmi
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-slate-500">
                    {groups.length} Kategori · {totalItems} Produk Pilihan
                  </div>
                </div>
              </div>

              <div className="text-center space-y-2">
                <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1B3A]">
                  KATALOG PRODUK & SOLUSI BISNIS TERLENGKAP
                </h3>
                <div className="mx-auto max-w-3xl bg-[#0B1B3A] text-white text-[11px] sm:text-xs font-semibold tracking-wider uppercase py-2 px-4 rounded-md border border-[#1B5E99]/40">
                  One Stop Business Solution Untuk Kebutuhan Perusahaan · {company.companyName}
                </div>
              </div>
            </div>

            {/* 3 Value Pillars */}
            <div className="px-6 py-4 bg-white border-b border-slate-200">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {CATALOG_VALUE_PILLARS.map((pillar, index) => (
                  <div
                    key={pillar.title}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 flex items-start gap-2.5"
                  >
                    <div className="h-6 w-6 rounded-full bg-[#1B5E99] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {index + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0B1B3A] flex items-center gap-1">
                        <span>{pillar.title}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                        {pillar.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Numbered Category Sections */}
            <div className="p-6 space-y-6">
              {groups.length === 0 ? (
                <div className="text-center py-12 text-sm text-slate-500 border border-dashed border-slate-300 rounded-lg">
                  Belum ada produk tayang untuk dimasukkan ke brosur PDF. Aktifkan status tayang pada item katalog terlebih dahulu.
                </div>
              ) : (
                groups.map((group) => (
                  <section key={group.category.id} className="space-y-3">
                    <div className="bg-[#0B1B3A] text-white rounded-lg px-3.5 py-2 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="h-6 w-6 rounded bg-[#D9AA32] text-[#0B1B3A] text-xs font-extrabold flex items-center justify-center shrink-0">
                          {group.indexNumber}
                        </span>
                        <h4 className="text-sm font-bold tracking-tight truncate">
                          {group.category.name}
                        </h4>
                      </div>
                      <span className="text-[11px] text-slate-300 font-mono shrink-0">
                        {group.items.length} Produk
                      </span>
                    </div>

                    {group.category.description && (
                      <p className="text-xs text-slate-600 px-1">
                        {group.category.description}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {group.items.map((item) => {
                        const meta = formatCatalogMetaLine(item, { includePrice: false });
                        const plainDesc =
                          (item.descriptionHtml ? richHtmlToPlainText(item.descriptionHtml) : '') ||
                          item.description;
                        const varSummary = formatVariantsSummary(item.variants);
                        return (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-200 bg-white overflow-hidden flex flex-col"
                          >
                            <CatalogProductImage
                              src={item.imageUrl}
                              alt={item.name}
                              categoryName={group.category.name}
                              aspectClassName="aspect-[4/3]"
                            />
                            <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                {item.brand && (
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#1B5E99] mb-0.5 truncate">
                                    {item.brand}
                                  </div>
                                )}
                                <div className="text-xs font-bold text-[#0B1B3A] line-clamp-2">
                                  {item.name}
                                </div>
                                <p className="mt-1 text-[11px] text-slate-600 line-clamp-3 leading-relaxed">
                                  {plainDesc}
                                </p>
                                {varSummary && (
                                  <p className="mt-1 text-[10px] text-slate-500 truncate">
                                    Varian: {varSummary}
                                  </p>
                                )}
                              </div>
                              {meta && (
                                <div className="pt-1.5 border-t border-slate-100 text-[10px] font-mono font-semibold text-[#1B5E99] truncate">
                                  {meta}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>

            {/* Bottom Corporate Consultation Bar */}
            <div className="bg-[#0B1B3A] border-t-2 border-[#D9AA32] px-6 py-5 text-white">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[#D9AA32] text-xs font-semibold uppercase tracking-wider">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Siap Melayani Pengadaan Perusahaan</span>
                  </div>
                  <h4 className="text-base sm:text-lg font-bold">
                    Konsultasikan Kebutuhan Pengadaan Anda Sekarang!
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
