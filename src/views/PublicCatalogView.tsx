import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  Layers,
  Mail,
  MapPin,
  PackageCheck,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CatalogProductImage } from '../components/CatalogProductImage';
import { Button, Input, NativeSelect } from '../components/ui/primitives';
import { cn } from '../lib/utils';
import {
  buildPublicCatalogUrl,
  CATALOG_VALUE_PILLARS,
  countSelectedInCategory,
  extractPublicCatalogCompanyId,
  filterCatalogGroupsBySelectedIds,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  groupCatalogByCategories,
  toggleCatalogCategorySelection,
  toggleCatalogSelectionId,
  type PublicCatalogSnapshot,
} from '../models/catalogModel';
import { richHtmlToPlainText, sanitizeRichHtml } from '../models/richTextSanitizer';
import type { CatalogItem } from '../models/types';
import { fetchPublicCatalogSnapshot } from '../services/supabaseService';
import { exportCatalogBrochurePdf } from '../utils/catalogPdfExport';

interface PublicCatalogViewProps {
  initialSnapshot?: PublicCatalogSnapshot | null;
  isInternalPreview?: boolean;
  onExitPreview?: () => void;
}

const PILLAR_ICONS = [PackageCheck, ShieldCheck, Truck] as const;
const SELECTION_STORAGE_KEY = 'domestiq_public_catalog_selection_v1';

export function PublicCatalogView({
  initialSnapshot = null,
  isInternalPreview = false,
  onExitPreview,
}: PublicCatalogViewProps) {
  const [snapshot, setSnapshot] = useState<PublicCatalogSnapshot | null>(initialSnapshot);
  const [loading, setLoading] = useState(!initialSnapshot);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState<string>('ALL');
  const [selectedSubSubCategoryId, setSelectedSubSubCategoryId] = useState<string>('ALL');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [showOnlySelected, setShowOnlySelected] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [detailItem, setDetailItem] = useState<CatalogItem | null>(null);
  const [activeDetailPhotoIdx, setActiveDetailPhotoIdx] = useState(0);
  const [selectedDetailVariantId, setSelectedDetailVariantId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  const openDetailPopup = (item: CatalogItem) => {
    setDetailItem(item);
    setActiveDetailPhotoIdx(0);
    setSelectedDetailVariantId(item.variants?.[0]?.id ?? null);
  };

  // Client interactive selection & optional PDF cover personalization
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    try {
      const raw = window.sessionStorage.getItem(SELECTION_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      return [];
    }
  });
  const [recipientName, setRecipientName] = useState('');
  const [customNote, setCustomNote] = useState('');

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

  // Prune any stale IDs no longer in published catalog
  const validItemIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const grp of allPublishedGroups) {
      for (const item of grp.items) set.add(item.id);
    }
    return set;
  }, [allPublishedGroups]);

  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => validItemIdSet.has(id)),
    [selectedIds, validItemIdSet]
  );

  const selectedSet = useMemo(() => new Set(activeSelectedIds), [activeSelectedIds]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    try {
      window.sessionStorage.setItem(
        SELECTION_STORAGE_KEY,
        JSON.stringify(activeSelectedIds)
      );
    } catch {
      // Ignore storage failures
    }
  }, [activeSelectedIds]);

  const effectiveBrands = useMemo(
    () => getEffectiveCatalogBrands(snapshot?.brands, snapshot?.items || []),
    [snapshot?.brands, snapshot?.items]
  );

  const l2FilterOptions = useMemo(
    () =>
      selectedCategoryId !== 'ALL'
        ? getCategoriesByLevel(snapshot?.categories || [], 2, selectedCategoryId, {
            onlyActive: true,
          })
        : [],
    [selectedCategoryId, snapshot?.categories]
  );

  const l3FilterOptions = useMemo(
    () =>
      selectedSubCategoryId !== 'ALL'
        ? getCategoriesByLevel(snapshot?.categories || [], 3, selectedSubCategoryId, {
            onlyActive: true,
          })
        : [],
    [selectedSubCategoryId, snapshot?.categories]
  );

  const baseFilteredGroups = useMemo(
    () =>
      groupCatalogByCategories(snapshot?.categories || [], snapshot?.items || [], {
        onlyPublished: true,
        onlyActiveCategories: true,
        categoryId: selectedCategoryId,
        subCategoryId: selectedSubCategoryId,
        subSubCategoryId: selectedSubSubCategoryId,
        brand: selectedBrand,
        searchQuery,
      }),
    [
      searchQuery,
      selectedBrand,
      selectedCategoryId,
      selectedSubCategoryId,
      selectedSubSubCategoryId,
      snapshot?.categories,
      snapshot?.items,
    ]
  );

  const visibleGroups = useMemo(
    () =>
      showOnlySelected
        ? filterCatalogGroupsBySelectedIds(baseFilteredGroups, selectedSet)
        : baseFilteredGroups,
    [baseFilteredGroups, selectedSet, showOnlySelected]
  );

  const selectedGroups = useMemo(
    () => filterCatalogGroupsBySelectedIds(allPublishedGroups, selectedSet),
    [allPublishedGroups, selectedSet]
  );

  const selectedItemsList = useMemo(() => {
    const ordered: CatalogItem[] = [];
    for (const grp of selectedGroups) {
      for (const item of grp.items) ordered.push(item);
    }
    return ordered;
  }, [selectedGroups]);

  const featuredItems = useMemo(() => {
    const list: CatalogItem[] = [];
    for (const grp of allPublishedGroups) {
      for (const item of grp.items) {
        if (item.isFeatured) list.push(item);
      }
    }
    return list;
  }, [allPublishedGroups]);

  const totalVisibleItems = useMemo(
    () => visibleGroups.reduce((acc, grp) => acc + grp.items.length, 0),
    [visibleGroups]
  );

  const totalAllItems = useMemo(
    () => allPublishedGroups.reduce((acc, grp) => acc + grp.items.length, 0),
    [allPublishedGroups]
  );

  const brandMarkSrc =
    company.logoUrl &&
    !company.logoUrl.startsWith('/src/assets/') &&
    !company.logoUrl.includes('image_21c89ab0')
      ? company.logoUrl
      : '/assets/aistudio/image_adf18c6a.png';

  const handleToggleItem = (itemId: string) => {
    setSelectedIds((prev) => toggleCatalogSelectionId(prev, itemId));
  };

  const handleToggleCategory = (categoryItems: CatalogItem[]) => {
    setSelectedIds((prev) => toggleCatalogCategorySelection(prev, categoryItems));
  };

  const handleSelectFeaturedStarter = () => {
    if (featuredItems.length === 0) return;
    setSelectedIds((prev) => {
      const merged = new Set(prev);
      for (const item of featuredItems) merged.add(item.id);
      return Array.from(merged);
    });
    toast.success(`${featuredItems.length} produk unggulan ditambahkan ke daftar pilihan Anda.`);
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
    setShowOnlySelected(false);
    toast.info('Daftar pilihan produk dikosongkan.');
  };

  const handleDownloadPdf = async (mode: 'selected' | 'all') => {
    const targetGroups = mode === 'selected' ? selectedGroups : allPublishedGroups;
    if (targetGroups.length === 0) {
      toast.error(
        mode === 'selected'
          ? 'Pilih minimal 1 produk terlebih dahulu untuk membuat PDF pilihan Anda.'
          : 'Belum ada item katalog yang tersedia untuk diunduh.'
      );
      return;
    }

    const cleanClient = recipientName.trim();
    const safeSlug = cleanClient
      ? cleanClient.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '')
      : company.companyName.replace(/[^a-zA-Z0-9]+/g, '-');
    const fileName =
      mode === 'selected'
        ? `Katalog-Pilihan-${safeSlug || 'Domestiq-Hub'}.pdf`
        : `Katalog-Produk-${company.companyName.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`;

    setExportingPdf(true);
    try {
      await exportCatalogBrochurePdf({
        company,
        groups: targetGroups,
        publicUrl,
        fileName,
        hidePrices: true,
        recipientName: mode === 'selected' ? cleanClient : undefined,
        customNote: mode === 'selected' ? customNote.trim() : undefined,
        brochureTitle:
          mode === 'selected'
            ? 'KATALOG PRODUK PILIHAN KHUSUS'
            : 'KATALOG PRODUK & SOLUSI BISNIS TERLENGKAP',
      });
      toast.success(
        mode === 'selected'
          ? `PDF pilihan (${selectedItemsList.length} produk, tanpa harga) berhasil diunduh.`
          : 'Brosur lengkap E-Katalog PDF berhasil diunduh.'
      );
    } catch (err) {
      toast.error(
        `Gagal menyusun brosur PDF: ${err instanceof Error ? err.message : 'Kesalahan render'}`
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

  const selectionInquiryMailto = useMemo(() => {
    const email = company.email || 'sales@domestiqhub.co.id';
    const subject = recipientName.trim()
      ? `Permintaan Penawaran Katalog - ${recipientName.trim()}`
      : `Permintaan Penawaran Produk E-Katalog (${selectedItemsList.length} Item)`;
    const lines = [
      `Halo Tim Sales ${company.companyName},`,
      '',
      recipientName.trim()
        ? `Kami dari ${recipientName.trim()} bermaksud meminta penawaran resmi untuk item berikut:`
        : 'Mohon informasi ketersediaan dan penawaran resmi untuk daftar item berikut:',
      '',
      ...selectedItemsList.map((item, idx) => {
        const meta = formatCatalogMetaLine(item, { includePrice: false });
        return `${idx + 1}. ${item.name}${meta ? ` (${meta})` : ''}`;
      }),
      '',
      customNote.trim() ? `Catatan kebutuhan: ${customNote.trim()}` : '',
      'Terima kasih.',
    ]
      .filter((l, idx, arr) => !(l === '' && arr[idx - 1] === ''))
      .join('\n');
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines)}`;
  }, [company.companyName, company.email, customNote, recipientName, selectedItemsList]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F4F7FB] text-[#0B1B3A] flex flex-col">
      {/* Slim Internal Preview Return Strip (only visible inside ERP preview mode) */}
      {isInternalPreview && onExitPreview && (
        <div className="bg-[#0B1B3A] text-white px-4 py-2 text-xs flex items-center justify-between gap-3 border-b border-[#D9AA32]">
          <span className="min-w-0 truncate sm:whitespace-normal">
            Mode Pratinjau Halaman Publik — Tampilan klien interaktif tanpa login ERP dan tanpa harga.
          </span>
          <button
            type="button"
            onClick={onExitPreview}
            className="inline-flex items-center gap-1.5 rounded bg-[#D9AA32] px-3 py-1 text-xs font-bold text-[#0B1B3A] hover:bg-[#e5ba46] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke ERP
          </button>
        </div>
      )}

      {/* 3-Zone Top Bar Contract (non-sticky so mobile sticky dock stays well under 15% cap) */}
      <header className="h-16 bg-white border-b border-slate-200">
        <div className="mx-auto max-w-7xl h-full px-4 sm:px-6 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Single-line brand lockup with emblem + clean wordmark */}
          <a
            href="#top"
            className="inline-flex items-center gap-2 min-w-0 shrink whitespace-nowrap"
          >
            <img
              src={brandMarkSrc}
              alt={company.companyName}
              referrerPolicy="no-referrer"
              className="h-6 sm:h-7 w-auto object-contain shrink-0"
            />
            <span className="text-sm sm:text-base font-bold tracking-tight text-[#0B1B3A] truncate">
              {company.companyName}
            </span>
          </a>

          {/* Zone 2: 4 Clean Single-Line Text Nav Links */}
          <nav
            aria-label="Navigasi katalog publik"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a href="#katalog-produk" className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0">
              Produk
            </a>
            <a href="#kategori-list" className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0">
              Kategori
            </a>
            <a href="#keunggulan" className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0">
              Keunggulan
            </a>
            <a href="#konsultasi" className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0">
              Konsultasi
            </a>
          </nav>

          {/* Zone 3: Single Primary Interactive CTA */}
          <div className="flex items-center shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() => setDrawerOpen(true)}
              className="gap-2 whitespace-nowrap shrink-0 tabular-nums"
              aria-label={`Buka daftar pilihan produk (${activeSelectedIds.length} item)`}
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Pilihan Saya ({activeSelectedIds.length})</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Interactive Split Corporate Hero */}
      <section
        id="top"
        className="bg-[#0B1B3A] text-white border-b-4 border-[#D9AA32]"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 sm:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left Value & Search Column */}
            <div className="lg:col-span-7 space-y-5">
              <div className="text-xs font-semibold tracking-wider text-[#D9AA32]">
                E-Katalog B2B Resmi · One Stop Business &amp; Industrial Supply
              </div>
              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.12] text-white max-w-2xl">
                Pilih Produk Kebutuhan Anda &amp; Export Brosur PDF
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
                Telusuri katalog lengkap <strong className="text-white">{company.companyName}</strong>, tandai item pilihan sesuai kebutuhan proyek Anda, lalu unduh sebagai dokumen PDF khusus yang rapi.
              </p>

              {/* Search & Direct Scroll Bar */}
              <div className="pt-1 flex flex-col sm:flex-row gap-3 max-w-xl">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama produk, kategori, atau kode SKU..."
                    className="pl-10 h-11 bg-white text-[#0B1B3A] border-0"
                    aria-label="Cari produk di katalog publik"
                  />
                </div>
                <a
                  href="#katalog-produk"
                  className="h-11 px-5 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-sm font-bold inline-flex items-center justify-center hover:bg-[#e5ba46] transition-colors whitespace-nowrap shrink-0"
                >
                  Jelajahi {totalAllItems} Produk
                </a>
              </div>
            </div>

            {/* Right Interactive Guide & Selection Summary Card */}
            <div className="lg:col-span-5">
              <div className="rounded-xl bg-[#13284F] border border-white/15 p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      Susun Brosur Pilihan Sendiri
                    </h2>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Cukup 3 langkah mudah tanpa login
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-[#D9AA32] tabular-nums whitespace-nowrap">
                    {activeSelectedIds.length} Item Dipilih
                  </span>
                </div>

                <ol className="space-y-3 text-xs">
                  <li className="flex items-start gap-3">
                    <span className="h-6 w-6 rounded-md bg-[#1B5E99] text-white font-bold flex items-center justify-center shrink-0 tabular-nums">
                      1
                    </span>
                    <div>
                      <div className="font-semibold text-white">Telusuri Kategori atau Cari Barang</div>
                      <div className="text-slate-300 mt-0.5">
                        Tersedia {totalAllItems} produk terkurasi dalam {allPublishedGroups.length} kategori industri.
                      </div>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="h-6 w-6 rounded-md bg-[#1B5E99] text-white font-bold flex items-center justify-center shrink-0 tabular-nums">
                      2
                    </span>
                    <div>
                      <div className="font-semibold text-white">Klik Pilih pada Item Sesuka Anda</div>
                      <div className="text-slate-300 mt-0.5">
                        Pilih satuan maupun seluruh produk dalam kategori sekaligus.
                      </div>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="h-6 w-6 rounded-md bg-[#D9AA32] text-[#0B1B3A] font-bold flex items-center justify-center shrink-0 tabular-nums">
                      3
                    </span>
                    <div>
                      <div className="font-semibold text-white">Unduh PDF Pilihan Klien</div>
                      <div className="text-slate-300 mt-0.5">
                        Hasil PDF otomatis rapi lengkap dengan foto, deskripsi, dan QR Code katalog.
                      </div>
                    </div>
                  </li>
                </ol>

                <div className="pt-2 flex flex-wrap gap-2">
                  {activeSelectedIds.length > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDownloadPdf('selected')}
                        disabled={exportingPdf}
                        className="flex-1 min-h-[40px] px-4 py-2 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-bold hover:bg-[#e5ba46] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{exportingPdf ? 'Menyusun...' : `Export PDF (${activeSelectedIds.length})`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawerOpen(true)}
                        className="min-h-[40px] px-4 py-2 rounded-lg bg-white/10 text-white text-xs font-semibold hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Kelola Daftar
                      </button>
                    </>
                  ) : (
                    <>
                      {featuredItems.length > 0 && (
                        <button
                          type="button"
                          onClick={handleSelectFeaturedStarter}
                          className="flex-1 min-h-[40px] px-4 py-2 rounded-lg bg-white/15 text-white text-xs font-semibold hover:bg-white/25 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[#D9AA32]" />
                          <span>Pilih {featuredItems.length} Produk Unggulan</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDownloadPdf('all')}
                        disabled={exportingPdf || totalAllItems === 0}
                        className="min-h-[40px] px-4 py-2 rounded-lg border border-white/25 text-white text-xs font-semibold hover:bg-white/10 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        <span>Semua PDF</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Value Proposition Pillars Strip */}
      <section id="keunggulan" className="bg-white border-b border-slate-200">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-7">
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

      {/* Interactive Product Catalog Showcase */}
      <main id="katalog-produk" className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-9 space-y-8">
        {/* Category & Selection Filter Bar */}
        <div id="kategori-list" className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B1B3A]">
                Daftar Produk E-Katalog
              </h2>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                Menampilkan {totalVisibleItems} produk dalam {visibleGroups.length} kategori · Klik Pilih Item untuk memasukkan produk ke brosur PDF Anda
              </p>
            </div>

            {/* Interactive View Switcher, Brand Filter & Reset */}
            <div className="flex flex-wrap items-center gap-2">
              {effectiveBrands.length > 0 && (
                <div className="w-40 sm:w-44">
                  <NativeSelect
                    value={selectedBrand}
                    onChange={(e) => setSelectedBrand(e.target.value)}
                    aria-label="Filter Brand produk"
                    className="bg-white text-xs h-9"
                  >
                    <option value="ALL">Semua Brand ({effectiveBrands.length})</option>
                    {effectiveBrands.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}

              <div
                className="inline-flex items-center p-1 bg-slate-200/75 rounded-lg"
                role="group"
                aria-label="Filter tampilan item pilihan"
              >
                <button
                  type="button"
                  onClick={() => setShowOnlySelected(false)}
                  className={cn(
                    'px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    !showOnlySelected
                      ? 'bg-white text-[#0B1B3A] shadow-xs'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Semua Produk
                </button>
                <button
                  type="button"
                  onClick={() => setShowOnlySelected(true)}
                  className={cn(
                    'px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums',
                    showOnlySelected
                      ? 'bg-[#1B5E99] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Terpilih ({activeSelectedIds.length})
                </button>
              </div>

              {activeSelectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Reset Pilihan
                </button>
              )}

              {(searchQuery || selectedBrand !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedBrand('ALL');
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold text-[#1B5E99] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Reset Filter
                </button>
              )}
            </div>
          </div>

          {/* Horizontal Category L1 Filter Buttons */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId('ALL');
                  setSelectedSubCategoryId('ALL');
                  setSelectedSubSubCategoryId('ALL');
                }}
                className={cn(
                  'px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer tabular-nums',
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
                    onClick={() => {
                      setSelectedCategoryId(grp.category.id);
                      setSelectedSubCategoryId('ALL');
                      setSelectedSubSubCategoryId('ALL');
                    }}
                    className={cn(
                      'px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer tabular-nums',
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

            {/* Cascading L2 Sub-Kategori Strip */}
            {l2FilterOptions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pl-1">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap mr-1">
                  Sub-Kategori:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSubCategoryId('ALL');
                    setSelectedSubSubCategoryId('ALL');
                  }}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer',
                    selectedSubCategoryId === 'ALL'
                      ? 'bg-[#0B1B3A] text-white border-[#0B1B3A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  Semua Sub
                </button>
                {l2FilterOptions.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setSelectedSubCategoryId(sub.id);
                      setSelectedSubSubCategoryId('ALL');
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer',
                      selectedSubCategoryId === sub.id
                        ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            )}

            {/* Cascading L3 Sub-Sub-Kategori Strip */}
            {l3FilterOptions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pl-1">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap mr-1">
                  Sub-Sub:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSubSubCategoryId('ALL')}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 border cursor-pointer',
                    selectedSubSubCategoryId === 'ALL'
                      ? 'bg-[#0B1B3A] text-white border-[#0B1B3A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  Semua
                </button>
                {l3FilterOptions.map((subSub) => (
                  <button
                    key={subSub.id}
                    type="button"
                    onClick={() => setSelectedSubSubCategoryId(subSub.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 border cursor-pointer',
                      selectedSubSubCategoryId === subSub.id
                        ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {subSub.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Loading / Empty / Interactive Grouped Product Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <div
                key={n}
                className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse"
              />
            ))}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 p-12 text-center space-y-3">
            <h3 className="text-base font-bold text-[#0B1B3A]">
              {showOnlySelected
                ? 'Belum Ada Produk yang Dipilih'
                : 'Produk Tidak Ditemukan'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {showOnlySelected
                ? 'Kembali ke tampilan semua produk lalu klik tombol Pilih Item pada barang yang ingin Anda sertakan di brosur PDF.'
                : 'Ubah kata kunci pencarian atau pilih kategori lain untuk melihat produk yang tersedia.'}
            </p>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowOnlySelected(false);
                  setSearchQuery('');
                  setSelectedCategoryId('ALL');
                  setSelectedSubCategoryId('ALL');
                  setSelectedSubSubCategoryId('ALL');
                  setSelectedBrand('ALL');
                }}
              >
                Tampilkan Semua Produk
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-10">
            {visibleGroups.map((group) => {
              const catSelectedCount = countSelectedInCategory(selectedSet, group.items);
              const allCategorySelected =
                group.items.length > 0 && catSelectedCount === group.items.length;

              return (
                <section key={group.category.id} className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-[#0B1B3A] text-[#D9AA32] text-sm font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                        {group.indexNumber}
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-lg font-bold tracking-tight text-[#0B1B3A] truncate">
                          {group.category.name}
                        </h3>
                        {group.category.description && (
                          <p className="text-xs text-slate-500 truncate">
                            {group.category.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        {catSelectedCount > 0
                          ? `${catSelectedCount}/${group.items.length} dipilih`
                          : `${group.items.length} produk`}
                      </span>
                      {!showOnlySelected && group.items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleToggleCategory(group.items)}
                          className={cn(
                            'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap',
                            allCategorySelected
                              ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                              : 'bg-white text-[#0B1B3A] border-slate-200 hover:bg-slate-50'
                          )}
                        >
                          {allCategorySelected ? '✓ Semua Dipilih' : 'Pilih Semua Kategori'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                    {group.items.map((item) => {
                      const isSelected = selectedSet.has(item.id);
                      const metaLine = formatCatalogMetaLine(item, { includePrice: false });
                      const gallery = getItemGalleryImages(item);
                      const hierarchyPath = getCategoryPathLabels(
                        snapshot?.categories || [],
                        item.categoryId,
                        item.subCategoryId,
                        item.subSubCategoryId,
                        {
                          categoryName: group.category.name,
                          subCategoryName: item.subCategoryName,
                          subSubCategoryName: item.subSubCategoryName,
                        }
                      );
                      const plainDesc =
                        (item.descriptionHtml ? richHtmlToPlainText(item.descriptionHtml) : '') ||
                        item.description;
                      const varSummary = formatVariantsSummary(item.variants);

                      return (
                        <article
                          key={item.id}
                          className={cn(
                            'group bg-white rounded-xl border overflow-hidden flex flex-col transition-all duration-150 hover:-translate-y-0.5',
                            isSelected
                              ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/20'
                              : 'border-slate-200 hover:border-slate-300'
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => openDetailPopup(item)}
                            aria-label={`Lihat detail ${item.name}`}
                            className="text-left flex-1 flex flex-col cursor-pointer"
                          >
                            <div className="relative w-full bg-[#F8FAFC]">
                              <CatalogProductImage
                                src={gallery[0] || item.imageUrl}
                                alt={item.name}
                                categoryName={group.category.name}
                                aspectClassName="aspect-[4/3]"
                              />
                              {gallery.length > 1 && (
                                <span className="absolute bottom-2 right-2 rounded bg-[#0B1B3A]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                                  +{gallery.length - 1} Foto
                                </span>
                              )}
                              {isSelected && (
                                <span
                                  aria-label="Produk terpilih"
                                  className="absolute top-2.5 right-2.5 h-7 w-7 rounded-full bg-[#1B5E99] text-white flex items-center justify-center shadow-sm"
                                >
                                  <Check className="h-4 w-4" />
                                </span>
                              )}
                            </div>

                            <div className="p-4 pb-3 flex-1 flex flex-col justify-between gap-2 w-full">
                              <div className="space-y-1.5">
                                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99] truncate">
                                  <span className="truncate">
                                    {hierarchyPath.join(' › ') || group.category.name}
                                    {item.brand ? ` · ${item.brand}` : ''}
                                  </span>
                                  {item.isFeatured && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300">·</span>
                                      <span className="text-[#B88918] shrink-0">Unggulan</span>
                                    </>
                                  )}
                                </div>
                                <h4 className="text-[15px] font-bold text-[#0B1B3A] group-hover:text-[#1B5E99] leading-snug line-clamp-2">
                                  {item.name}
                                </h4>
                                <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                                  {plainDesc}
                                </p>
                                {varSummary && (
                                  <p className="text-[11px] font-medium text-[#1B5E99] truncate">
                                    Varian: {varSummary}
                                  </p>
                                )}
                              </div>
                            </div>
                          </button>

                          <div className="px-4 pb-4 pt-3 border-t border-slate-100 space-y-2.5">
                            <div className="text-[11px] font-mono text-slate-500 truncate tabular-nums">
                              {metaLine || 'Standar Supply B2B'}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleItem(item.id)}
                                aria-pressed={isSelected}
                                className={cn(
                                  'flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap',
                                  isSelected
                                    ? 'bg-[#1B5E99] text-white border-[#1B5E99] hover:bg-[#154C7E]'
                                    : 'bg-[#F4F7FB] text-[#0B1B3A] border-slate-200 hover:bg-slate-100'
                                )}
                              >
                                {isSelected ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Dipilih</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>Pilih Item</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openDetailPopup(item)}
                                aria-label={`Detail ${item.name}`}
                                className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 hover:text-[#0B1B3A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Detail
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>

      {/* Consultation & Contact Footer */}
      <footer
        id="konsultasi"
        className={cn(
          'bg-[#0B1B3A] text-white border-t-4 border-[#D9AA32]',
          activeSelectedIds.length > 0 && 'pb-20'
        )}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="text-xs font-bold tracking-wider uppercase text-[#D9AA32]">
                Konsultasi &amp; Penawaran B2B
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
                onClick={() =>
                  void handleDownloadPdf(activeSelectedIds.length > 0 ? 'selected' : 'all')
                }
                className="gap-1.5"
              >
                <Download className="h-4 w-4" />
                <span>
                  {exportingPdf
                    ? 'Menyusun PDF...'
                    : activeSelectedIds.length > 0
                      ? `Unduh PDF Pilihan (${activeSelectedIds.length})`
                      : 'Unduh Semua ke PDF'}
                </span>
              </Button>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
            <span>© {new Date().getFullYear()} {company.companyName}. Seluruh hak cipta dilindungi.</span>
            <span>E-Katalog Publik Terintegrasi</span>
          </div>
        </div>
      </footer>

      {/* Compact Sticky Selection Dock (<= 56px tall, shown only when >= 1 item selected & drawer closed) */}
      {activeSelectedIds.length > 0 && !drawerOpen && (
        <div
          role="region"
          aria-label="Ringkasan item terpilih"
          className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:min-w-[460px] z-40"
        >
          <div className="bg-[#0B1B3A] text-white border border-[#D9AA32]/70 rounded-xl shadow-xl px-3.5 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-8 w-8 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                {activeSelectedIds.length}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white whitespace-nowrap">
                  <span className="sm:hidden">{activeSelectedIds.length} Dipilih</span>
                  <span className="hidden sm:inline">{activeSelectedIds.length} Produk Dipilih</span>
                </div>
                <div className="text-[11px] text-slate-300 truncate hidden sm:block">
                  Siap diexport ke PDF tanpa harga
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Lihat Daftar
              </button>
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPdf('selected')}
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#D9AA32] hover:bg-[#e5ba46] text-xs font-bold text-[#0B1B3A] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exportingPdf ? 'Menyusun...' : 'Export PDF'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Interactive Selection Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0B1B3A]/60 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Daftar Pilihan Brosur E-Katalog"
        >
          <div className="bg-white w-full max-w-lg h-full flex flex-col shadow-2xl border-l border-slate-200">
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#0B1B3A] truncate">
                  Daftar Pilihan Brosur Anda
                </h2>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {selectedItemsList.length} produk terpilih dalam {selectedGroups.length} kategori · Tanpa tampilan harga
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup daftar pilihan"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Optional PDF Personalization */}
              <div className="rounded-xl bg-[#F4F7FB] border border-slate-200 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1B3A]">
                  <Layers className="h-4 w-4 text-[#1B5E99]" />
                  <span>Personalisasi Sampul PDF (Opsional)</span>
                </div>
                <div className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="client-recipient-input"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Nama Perusahaan / Proyek Anda
                    </label>
                    <Input
                      id="client-recipient-input"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="Contoh: PT Konstruksi Nusantara · Proyek Gudang"
                      className="bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="client-note-input"
                      className="block text-[11px] font-semibold text-slate-600 mb-1"
                    >
                      Catatan Kebutuhan Tambahan
                    </label>
                    <Input
                      id="client-note-input"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="Contoh: Kebutuhan pengadaan Q1 2027 · Pengiriman Cikarang"
                      className="bg-white text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Selected Items List */}
              {selectedItemsList.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
                  <div className="mx-auto h-11 w-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#0B1B3A]">
                      Daftar Pilihan Masih Kosong
                    </h3>
                    <p className="text-xs text-slate-500">
                      Pilih produk yang diinginkan di halaman katalog untuk membuat brosur PDF khusus berisi item pilihan Anda saja.
                    </p>
                  </div>
                  {featuredItems.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSelectFeaturedStarter}
                      className="gap-1.5"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#D9AA32]" />
                      Pilih {featuredItems.length} Produk Unggulan
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Item Dipilih ({selectedItemsList.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Kosongkan Semua
                    </button>
                  </div>

                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                    {selectedItemsList.map((item) => {
                      const meta = formatCatalogMetaLine(item, { includePrice: false });
                      return (
                        <li key={item.id} className="p-3 flex items-center gap-3">
                          <div className="w-16 shrink-0 rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                            <CatalogProductImage
                              src={item.imageUrl}
                              alt={item.name}
                              categoryName={item.categoryName}
                              aspectClassName="aspect-[4/3]"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#1B5E99] truncate">
                              {item.categoryName}
                            </div>
                            <div className="text-xs font-bold text-[#0B1B3A] line-clamp-1">
                              {item.name}
                            </div>
                            {meta && (
                              <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                                {meta}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleItem(item.id)}
                            aria-label={`Hapus ${item.name} dari pilihan`}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {/* Drawer Actions Footer */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 space-y-2.5">
              <Button
                type="button"
                variant="gold"
                disabled={exportingPdf || selectedItemsList.length === 0}
                onClick={() => void handleDownloadPdf('selected')}
                className="w-full gap-2"
              >
                <Download className="h-4 w-4" />
                <span>
                  {exportingPdf
                    ? 'Menyusun Brosur PDF...'
                    : `Export Pilihan ke PDF (${selectedItemsList.length} Item)`}
                </span>
              </Button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectedItemsList.length > 0 ? (
                  <a
                    href={selectionInquiryMailto}
                    className="min-h-[38px] px-3 py-2 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#162d5c] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>Minta Penawaran Email</span>
                  </a>
                ) : (
                  <span />
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exportingPdf || totalAllItems === 0}
                  onClick={() => void handleDownloadPdf('all')}
                  className={cn('gap-1.5 bg-white', selectedItemsList.length === 0 && 'sm:col-span-2')}
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>Export Semua Produk ({totalAllItems})</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Public Product Detail Modal (Interactive Multi-Photo, Hierarchy, Brand, Rich HTML, Interactive Variants, Strictly No Prices) */}
      {detailItem && (() => {
        const gallery = getItemGalleryImages(detailItem);
        const safeIdx = activeDetailPhotoIdx < gallery.length ? activeDetailPhotoIdx : 0;
        const activePhotoSrc = gallery[safeIdx] || detailItem.imageUrl;
        const hierarchyPath = getCategoryPathLabels(
          snapshot?.categories || [],
          detailItem.categoryId,
          detailItem.subCategoryId,
          detailItem.subSubCategoryId,
          {
            categoryName: detailItem.categoryName,
            subCategoryName: detailItem.subCategoryName,
            subSubCategoryName: detailItem.subSubCategoryName,
          }
        );
        const sanitizedHtml = detailItem.descriptionHtml
          ? sanitizeRichHtml(detailItem.descriptionHtml)
          : '';
        const activeVariant =
          (detailItem.variants || []).find((v) => v.id === selectedDetailVariantId) || null;
        const metaLine = formatCatalogMetaLine(detailItem, { includePrice: false });
        const inquirySubject = `Permintaan Penawaran: ${detailItem.name}${
          activeVariant ? ` — ${activeVariant.attributeType}: ${activeVariant.name}` : ''
        }${activeVariant?.sku || detailItem.sku ? ` (${activeVariant?.sku || detailItem.sku})` : ''}`;
        const inquiryBody = [
          `Halo Tim Sales ${company.companyName},`,
          '',
          `Saya tertarik untuk meminta penawaran resmi produk berikut:`,
          `- Produk: ${detailItem.name}`,
          activeVariant
            ? `- Variasi Dipilih: ${activeVariant.attributeType}: ${activeVariant.name}${
                activeVariant.sku ? ` (${activeVariant.sku})` : ''
              }`
            : '',
          detailItem.sku ? `- SKU Utama: ${detailItem.sku}` : '',
          detailItem.unitLabel ? `- Satuan: ${detailItem.unitLabel}` : '',
          '',
          'Mohon informasikan ketersediaan stok dan estimasi pengiriman. Terima kasih.',
        ]
          .filter(Boolean)
          .join('\n');

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[1px] p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Detail ${detailItem.name}`}
            onClick={() => setDetailItem(null)}
          >
            <div
              className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#1B5E99] truncate">
                    {hierarchyPath.join(' › ') || detailItem.categoryName}
                  </span>
                  {detailItem.brand && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1B3A]">
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <Tag className="h-3 w-3 text-[#1B5E99]" />
                      {detailItem.brand}
                    </span>
                  )}
                  {detailItem.isFeatured && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#B88918]">
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      Produk Unggulan
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDetailItem(null)}
                  aria-label="Tutup detail produk"
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-12">
                <div className="sm:col-span-5 bg-slate-50 border-b sm:border-b-0 sm:border-r border-slate-200 p-3 space-y-2.5">
                  <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-white">
                    <CatalogProductImage
                      src={activePhotoSrc}
                      alt={detailItem.name}
                      categoryName={detailItem.categoryName}
                      aspectClassName="aspect-[4/3]"
                    />
                    {gallery.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDetailPhotoIdx(
                              (idx) => (idx - 1 + gallery.length) % gallery.length
                            )
                          }
                          aria-label="Foto sebelumnya"
                          className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-[#0B1B3A]/75 text-white flex items-center justify-center hover:bg-[#0B1B3A] cursor-pointer"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDetailPhotoIdx((idx) => (idx + 1) % gallery.length)
                          }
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
                          onClick={() => setActiveDetailPhotoIdx(idx)}
                          aria-label={`Lihat foto ${idx + 1}`}
                          className={cn(
                            'h-12 w-16 rounded-md overflow-hidden border shrink-0 cursor-pointer transition-all',
                            idx === safeIdx
                              ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/30'
                              : 'border-slate-200 opacity-75 hover:opacity-100'
                          )}
                        >
                          <img
                            src={url}
                            alt={`${detailItem.name} ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-7 p-5 space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-[#0B1B3A] leading-snug">
                      {detailItem.name}
                    </h3>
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
                      {detailItem.description}
                    </p>
                  )}

                  {detailItem.variants && detailItem.variants.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#0B1B3A]">
                        Pilihan Variasi / Tipe (Klik untuk memilih)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {detailItem.variants.map((v) => {
                          const isVarActive = activeVariant?.id === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() =>
                                setSelectedDetailVariantId((cur) => (cur === v.id ? null : v.id))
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
                                <span className="font-mono text-[10px] text-slate-500">
                                  ({v.sku})
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {activeVariant && (
                        <div className="text-[11px] font-medium text-[#1B5E99]">
                          Variasi terpilih: {activeVariant.attributeType} — {activeVariant.name}
                          {activeVariant.sku ? ` · SKU ${activeVariant.sku}` : ''}
                        </div>
                      )}
                    </div>
                  )}

                  {detailItem.highlights && (
                    <div className="rounded-lg bg-[#F4F7FB] border border-slate-200 px-3 py-2 text-xs font-medium text-[#0B1B3A]">
                      Keunggulan: {detailItem.highlights}
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={selectedSet.has(detailItem.id) ? 'accent' : 'gold'}
                      size="sm"
                      onClick={() => handleToggleItem(detailItem.id)}
                      className="gap-1.5"
                    >
                      {selectedSet.has(detailItem.id) ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Sudah Dipilih (Hapus)</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          <span>Tambahkan ke Pilihan</span>
                        </>
                      )}
                    </Button>
                    <a
                      href={`mailto:${company.email || 'sales@domestiqhub.co.id'}?subject=${encodeURIComponent(
                        inquirySubject
                      )}&body=${encodeURIComponent(inquiryBody)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1B3A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162d5c]"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>Minta Penawaran</span>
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
        );
      })()}
    </div>
  );
}
