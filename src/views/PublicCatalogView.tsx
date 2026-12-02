import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Mail,
  MapPin,
  PackageCheck,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CatalogProductImage } from '../components/CatalogProductImage';
import { Button, Input } from '../components/ui/primitives';
import { cn } from '../lib/utils';
import {
  buildPublicCatalogUrl,
  CATALOG_VALUE_PILLARS,
  extractPublicCatalogCompanyId,
  groupCatalogByCategories,
  type PublicCatalogSnapshot,
} from '../models/catalogModel';
import type { CatalogItem } from '../models/types';
import { fetchPublicCatalogSnapshot } from '../services/supabaseService';
import { exportCatalogBrochurePdf } from '../utils/catalogPdfExport';

interface PublicCatalogViewProps {
  initialSnapshot?: PublicCatalogSnapshot | null;
  isInternalPreview?: boolean;
  onExitPreview?: () => void;
}

const PILLAR_ICONS = [PackageCheck, ShieldCheck, Truck] as const;

export function PublicCatalogView({
  initialSnapshot = null,
  isInternalPreview = false,
  onExitPreview,
}: PublicCatalogViewProps) {
  const [snapshot, setSnapshot] = useState<PublicCatalogSnapshot | null>(initialSnapshot);
  const [loading, setLoading] = useState(!initialSnapshot);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailItem, setDetailItem] = useState<CatalogItem | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  useEffect(() => {
    if (initialSnapshot) {
      setSnapshot(initialSnapshot);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const companyId =
      typeof window !== 'undefined'
        ? extractPublicCatalogCompanyId(window.location.search)
        : undefined;

    setLoading(true);
    fetchPublicCatalogSnapshot(companyId)
      .then((res) => {
        if (!cancelled) {
          setSnapshot(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialSnapshot]);

  const company = snapshot?.company || {
    id: 'company',
    companyName: 'PT Domestiq Hub Indonesia',
    tagline: 'One Stop B2B Industrial Supply Solution',
    address: 'Jl. Danau Sunter Selatan Blok O-4 No. 18, Sunter, Jakarta Utara 14350',
    phone: '+62 21 6518 2200',
    email: 'sales@domestiqhub.co.id',
    logoUrl: '/assets/aistudio/image_21c89ab0.png',
  };

  const publicUrl = useMemo(() => {
    if (typeof window === 'undefined') return '?catalog=1';
    const uuidCompany =
      snapshot?.company.id && snapshot.company.id !== 'company'
        ? snapshot.company.id
        : undefined;
    return buildPublicCatalogUrl(window.location.href, uuidCompany);
  }, [snapshot?.company.id]);

  const allPublishedGroups = useMemo(
    () =>
      groupCatalogByCategories(snapshot?.categories || [], snapshot?.items || [], {
        onlyPublished: true,
        onlyActiveCategories: true,
      }),
    [snapshot?.categories, snapshot?.items]
  );

  const visibleGroups = useMemo(
    () =>
      groupCatalogByCategories(snapshot?.categories || [], snapshot?.items || [], {
        onlyPublished: true,
        onlyActiveCategories: true,
        categoryId: selectedCategoryId,
        searchQuery,
      }),
    [searchQuery, selectedCategoryId, snapshot?.categories, snapshot?.items]
  );

  const totalVisibleItems = useMemo(
    () => visibleGroups.reduce((acc, grp) => acc + grp.items.length, 0),
    [visibleGroups]
  );

  const totalAllItems = useMemo(
    () => allPublishedGroups.reduce((acc, grp) => acc + grp.items.length, 0),
    [allPublishedGroups]
  );

  const logoSrc =
    company.logoUrl && !company.logoUrl.startsWith('/src/assets/')
      ? company.logoUrl
      : '/assets/aistudio/image_21c89ab0.png';

  const handleDownloadBrochure = async () => {
    if (allPublishedGroups.length === 0) {
      toast.error('Belum ada item katalog yang tersedia untuk diunduh.');
      return;
    }
    setExportingPdf(true);
    try {
      await exportCatalogBrochurePdf({
        company,
        groups: visibleGroups.length > 0 ? visibleGroups : allPublishedGroups,
        publicUrl,
      });
      toast.success('Brosur E-Katalog PDF PT Domestiq Hub Indonesia berhasil diunduh.');
    } catch (err) {
      toast.error(
        `Gagal mengunduh brosur PDF: ${err instanceof Error ? err.message : 'Kesalahan render'}`
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleCopyShareLink = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(publicUrl);
        setCopiedContact(true);
        toast.success('Tautan E-Katalog Publik disalin.');
        window.setTimeout(() => setCopiedContact(false), 2500);
      } else {
        toast.info(publicUrl);
      }
    } catch {
      toast.info(publicUrl);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-[#0B1B3A] flex flex-col">
      {/* Optional Slim Internal Preview Banner (never shown to anonymous visitors) */}
      {isInternalPreview && onExitPreview && (
        <div className="bg-[#0B1B3A] text-white px-4 py-2 text-xs flex items-center justify-between gap-3 border-b border-[#D9AA32]">
          <span>
            Mode Pratinjau Halaman Publik — Tampilan ini sama persis dengan yang dilihat klien tanpa login ERP.
          </span>
          <button
            type="button"
            onClick={onExitPreview}
            className="inline-flex items-center gap-1.5 rounded bg-[#D9AA32] px-3 py-1 text-xs font-bold text-[#0B1B3A] hover:bg-[#e5ba46] cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke ERP
          </button>
        </div>
      )}

      {/* 3-Zone Public Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="mx-auto max-w-7xl h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            className="flex items-center gap-3 min-w-0 shrink-0"
          >
            <img
              src={logoSrc}
              alt={company.companyName}
              referrerPolicy="no-referrer"
              className="h-9 w-auto object-contain"
            />
            <div className="hidden sm:block border-l border-slate-200 pl-3 min-w-0">
              <div className="text-sm font-bold tracking-tight text-[#0B1B3A] truncate">
                {company.companyName}
              </div>
              <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wider truncate">
                E-Katalog B2B Resmi
              </div>
            </div>
          </a>

          {/* Zone 2: Max 4 Single-Line Links */}
          <nav
            aria-label="Navigasi katalog publik"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a href="#katalog-produk" className="hover:text-[#0B1B3A] whitespace-nowrap">
              Produk
            </a>
            <a href="#kategori-list" className="hover:text-[#0B1B3A] whitespace-nowrap">
              Kategori
            </a>
            <a href="#keunggulan" className="hover:text-[#0B1B3A] whitespace-nowrap">
              Keunggulan
            </a>
            <a href="#konsultasi" className="hover:text-[#0B1B3A] whitespace-nowrap">
              Konsultasi
            </a>
          </nav>

          {/* Zone 3: Single Primary CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              disabled={exportingPdf || totalAllItems === 0}
              onClick={() => void handleDownloadBrochure()}
              className="gap-1.5"
            >
              <Download className="h-4 w-4" />
              <span>{exportingPdf ? 'Menyusun PDF...' : 'Unduh Brosur PDF'}</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Editorial Corporate Hero */}
      <section
        id="top"
        className="relative bg-[#0B1B3A] text-white border-b-4 border-[#D9AA32] overflow-hidden"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 sm:py-16">
          <div className="max-w-3xl space-y-5">
            <div className="inline-flex items-center gap-2 text-xs font-bold tracking-widest uppercase text-[#D9AA32]">
              <span>One Stop Business & Industrial Supply Solution</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.12] text-white">
              Katalog Produk & Solusi Bisnis Terlengkap
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
              Jelajahi pilihan produk industri, perlengkapan K3, elektrikal, perpipaan, perkakas MRO, hingga kebutuhan operasional korporat dari{' '}
              <strong className="text-white">{company.companyName}</strong>.
            </p>

            {/* Search & Action Row */}
            <div className="pt-2 flex flex-col sm:flex-row gap-3 max-w-2xl">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari produk, kategori, atau kode SKU..."
                  className="pl-10 h-11 bg-white text-[#0B1B3A] border-0"
                  aria-label="Cari produk di katalog publik"
                />
              </div>
              <a
                href="#katalog-produk"
                className="h-11 px-5 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-sm font-bold inline-flex items-center justify-center hover:bg-[#e5ba46] transition-colors whitespace-nowrap"
              >
                Lihat {totalAllItems} Produk
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Value Proposition Pillars Strip */}
      <section id="keunggulan" className="bg-white border-b border-slate-200">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {CATALOG_VALUE_PILLARS.map((pillar, index) => {
              const Icon = PILLAR_ICONS[index];
              return (
                <div key={pillar.title} className="flex items-start gap-3.5">
                  <div className="h-10 w-10 rounded-lg bg-[#F4F7FB] border border-slate-200 text-[#1B5E99] flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-sm font-bold text-[#0B1B3A]">{pillar.title}</h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {pillar.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Product Showcase */}
      <main id="katalog-produk" className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-10 space-y-8">
        {/* Category Filter Strip */}
        <div id="kategori-list" className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B1B3A]">
                Daftar Produk E-Katalog
              </h2>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                Menampilkan {totalVisibleItems} produk dalam {visibleGroups.length} kategori
              </p>
            </div>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-[#1B5E99] hover:underline self-start sm:self-auto cursor-pointer"
              >
                Reset Pencarian
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('ALL')}
              className={cn(
                'px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer',
                selectedCategoryId === 'ALL'
                  ? 'bg-[#0B1B3A] text-white border-[#0B1B3A]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              )}
            >
              Semua Kategori ({totalAllItems})
            </button>
            {allPublishedGroups.map((grp) => {
              const active = selectedCategoryId === grp.category.id;
              return (
                <button
                  key={grp.category.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(grp.category.id)}
                  className={cn(
                    'px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer',
                    active
                      ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  {grp.indexNumber}. {grp.category.name} ({grp.items.length})
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading / Empty / Grouped Card Sections */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <div
                key={n}
                className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse"
              />
            ))}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 p-12 text-center space-y-2">
            <h3 className="text-base font-bold text-[#0B1B3A]">
              Produk Tidak Ditemukan
            </h3>
            <p className="text-xs text-slate-500">
              Ubah kata kunci pencarian atau pilih kategori lain untuk melihat produk yang tersedia.
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {visibleGroups.map((group) => (
              <section key={group.category.id} className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
                  <div className="flex items-center gap-3">
                    <span className="h-8 w-8 rounded-lg bg-[#0B1B3A] text-[#D9AA32] text-sm font-extrabold flex items-center justify-center shrink-0">
                      {group.indexNumber}
                    </span>
                    <div>
                      <h3 className="text-lg font-bold tracking-tight text-[#0B1B3A]">
                        {group.category.name}
                      </h3>
                      {group.category.description && (
                        <p className="text-xs text-slate-500">{group.category.description}</p>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-500 shrink-0">
                    {group.items.length} Produk
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {group.items.map((item) => {
                    const metaLine = [item.sku, item.unitLabel, item.priceDisplay]
                      .map((v) => (v || '').trim())
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <article
                        key={item.id}
                        className="group bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300"
                      >
                        <div className="relative">
                          <CatalogProductImage
                            src={item.imageUrl}
                            alt={item.name}
                            categoryName={group.category.name}
                            aspectClassName="aspect-[4/3]"
                          />
                          {item.isFeatured && (
                            <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded bg-[#0B1B3A]/90 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-[#D9AA32]">
                              <Sparkles className="h-2.5 w-2.5" />
                              Unggulan
                            </span>
                          )}
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99] truncate">
                              {group.category.name}
                            </div>
                            <h4 className="text-sm font-bold text-[#0B1B3A] leading-snug line-clamp-2">
                              {item.name}
                            </h4>
                            <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                              {item.description}
                            </p>
                          </div>

                          <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-semibold text-[#0B1B3A] truncate">
                              {metaLine || item.unitLabel || 'B2B Supply'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setDetailItem(item)}
                              className="text-xs font-semibold text-[#1B5E99] hover:text-[#0B1B3A] whitespace-nowrap cursor-pointer"
                            >
                              Detail →
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Consultation & Contact Footer */}
      <footer id="konsultasi" className="bg-[#0B1B3A] text-white border-t-4 border-[#D9AA32]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="text-xs font-bold tracking-wider uppercase text-[#D9AA32]">
                Konsultasi & Penawaran B2B
              </div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                Konsultasikan Kebutuhan Pengadaan Perusahaan Anda!
              </h2>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-300 pt-1">
                <a
                  href={`mailto:${company.email || 'sales@domestiqhub.co.id'}`}
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <Mail className="h-4 w-4 text-[#D9AA32]" />
                  <span>{company.email || 'sales@domestiqhub.co.id'}</span>
                </a>
                <span className="inline-flex items-center gap-2">
                  <Phone className="h-4 w-4 text-[#D9AA32]" />
                  <span>{company.phone || '+62 21 6518 2200'}</span>
                </span>
              </div>
              <div className="flex items-start gap-2 text-xs sm:text-sm text-slate-300">
                <MapPin className="h-4 w-4 text-[#D9AA32] shrink-0 mt-0.5" />
                <span>{company.address || 'Jakarta Utara, Indonesia'}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleCopyShareLink()}
                className="bg-white/10 text-white border-white/20 hover:bg-white/20 gap-1.5"
              >
                {copiedContact ? (
                  <Check className="h-4 w-4 text-[#D9AA32]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>Salin Link Katalog</span>
              </Button>
              <Button
                type="button"
                variant="gold"
                disabled={exportingPdf || totalAllItems === 0}
                onClick={() => void handleDownloadBrochure()}
                className="gap-1.5"
              >
                <Download className="h-4 w-4" />
                <span>{exportingPdf ? 'Menyusun PDF...' : 'Unduh Brosur PDF'}</span>
              </Button>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
            <span>© {new Date().getFullYear()} {company.companyName}. Seluruh hak cipta dilindungi.</span>
            <span>E-Katalog Publik Terintegrasi</span>
          </div>
        </div>
      </footer>

      {/* Public Product Detail Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail ${detailItem.name}`}
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1B5E99]">
                {detailItem.categoryName}
              </span>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="Tutup detail produk"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12">
              <div className="sm:col-span-5 bg-slate-50 border-b sm:border-b-0 sm:border-r border-slate-200">
                <CatalogProductImage
                  src={detailItem.imageUrl}
                  alt={detailItem.name}
                  categoryName={detailItem.categoryName}
                  aspectClassName="aspect-[4/3] sm:h-full"
                />
              </div>
              <div className="sm:col-span-7 p-5 space-y-3.5">
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-[#0B1B3A] leading-snug">
                    {detailItem.name}
                  </h3>
                  {(detailItem.sku || detailItem.unitLabel || detailItem.priceDisplay) && (
                    <div className="text-xs font-mono font-semibold text-[#1B5E99]">
                      {[detailItem.sku, detailItem.unitLabel, detailItem.priceDisplay]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>

                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                  {detailItem.description}
                </p>

                {detailItem.highlights && (
                  <div className="rounded-lg bg-[#F4F7FB] border border-slate-200 px-3 py-2 text-xs font-medium text-[#0B1B3A]">
                    Keunggulan: {detailItem.highlights}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <a
                    href={`mailto:${company.email || 'sales@domestiqhub.co.id'}?subject=${encodeURIComponent(
                      `Permintaan Penawaran: ${detailItem.name}${detailItem.sku ? ` (${detailItem.sku})` : ''}`
                    )}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162d5c]"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Minta Penawaran via Email
                  </a>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDetailItem(null)}
                  >
                    Tutup
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
