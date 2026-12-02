import {
  ArrowLeft,
  Check,
  CheckCircle2,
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
  Trash2,
  Truck,
  X,
  Image as ImageIcon,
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
import { sanitizeRichHtml } from '../models/richTextSanitizer';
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

  // Cascading filters
  const [selectedL1Id, setSelectedL1Id] = useState<string>('ALL');
  const [selectedL2Id, setSelectedL2Id] = useState<string>('ALL');
  const [selectedL3Id, setSelectedL3Id] = useState<string>('ALL');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');

  const [showOnlySelected, setShowOnlySelected] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [detailItem, setDetailItem] = useState<CatalogItem | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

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

  const categories = snapshot?.categories || [];
  const items = snapshot?.items || [];
  const managedBrands = snapshot?.brands || [];
  const effectiveBrands = useMemo(
    () => getEffectiveCatalogBrands(managedBrands, items),
    [managedBrands, items]
  );

  const level1Categories = useMemo(
    () => getCategoriesByLevel(categories, 1, null, { onlyActive: true }),
    [categories]
  );

  const level2Categories = useMemo(() => {
    if (selectedL1Id === 'ALL') {
      return getCategoriesByLevel(categories, 2, null, { onlyActive: true });
    }
    return getCategoriesByLevel(categories, 2, selectedL1Id, { onlyActive: true });
  }, [categories, selectedL1Id]);

  const level3Categories = useMemo(() => {
    if (selectedL2Id === 'ALL') return [];
    return getCategoriesByLevel(categories, 3, selectedL2Id, { onlyActive: true });
  }, [categories, selectedL2Id]);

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
      groupCatalogByCategories(categories, items, {
        onlyPublished: true,
        onlyActiveCategories: true,
      }),
    [categories, items]
  );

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

  const baseFilteredGroups = useMemo(
    () =>
      groupCatalogByCategories(categories, items, {
        onlyPublished: true,
        onlyActiveCategories: true,
        categoryId: selectedL1Id,
        subCategoryId: selectedL2Id,
        subSubCategoryId: selectedL3Id,
        brand: selectedBrand,
        searchQuery,
      }),
    [categories, items, selectedL1Id, selectedL2Id, selectedL3Id, selectedBrand, searchQuery]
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
      {/* Slim Internal Preview Return Strip */}
      {isInternalPreview && onExitPreview && (
        <div className="bg-[#0B1B3A] text-white px-4 py-2 text-xs flex items-center justify-between gap-3 border-b border-[#D9AA32]">
          <span className="min-w-0 truncate sm:whitespace-normal">
            Mode Pratinjau Halaman Publik — Tampilan klien interaktif tanpa login ERP dan tanpa harga.
          </span>
          <Button
            type="button"
            variant="gold"
            size="sm"
            onClick={onExitPreview}
            className="gap-1.5 shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke ERP Manager
          </Button>
        </div>
      )}

      {/* Hero Header */}
      <header className="sticky top-0 z-30 bg-[#0B1B3A] text-white shadow-md border-b-2 border-[#D9AA32]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-white p-1.5 shadow-sm shrink-0 flex items-center justify-center">
              <img
                src={brandMarkSrc}
                alt={company.companyName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight truncate">
                {company.companyName}
              </h1>
              <p className="text-[11px] sm:text-xs text-[#D9AA32] font-medium truncate">
                {company.tagline || 'E-Katalog B2B Interaktif'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {featuredItems.length > 0 && selectedSet.size === 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSelectFeaturedStarter}
                className="hidden md:inline-flex gap-1.5 bg-white/10 text-white border-white/20 hover:bg-white/20"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#D9AA32]" />
                <span>Pilih {featuredItems.length} Unggulan</span>
              </Button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka keranjang pilihan"
              className="relative min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D9AA32] hover:bg-[#e5ba46] text-[#0B1B3A] font-bold text-xs sm:text-sm inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <ShoppingBag className="h-4 w-4" />
              <span className="hidden sm:inline">Pilihan Saya</span>
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0B1B3A] text-white text-[11px] font-extrabold tabular-nums">
                {activeSelectedIds.length}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Banner */}
      <section className="bg-gradient-to-b from-[#0B1B3A] to-[#162d5c] text-white py-12 px-4 sm:px-6 lg:px-8 text-center relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#D9AA32_1px,transparent_1px)] [background-size:16px_16px]" />
        <div className="relative max-w-3xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-2 bg-[#D9AA32]/20 border border-[#D9AA32]/40 rounded-full px-3.5 py-1 text-xs font-bold text-[#D9AA32] uppercase tracking-wider">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Katalog Resmi B2B · Tanpa Tampilan Harga</span>
          </div>
          <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
            Solusi Pengadaan Perusahaan Terpercaya
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl mx-auto leading-relaxed">
            Pilih produk yang sesuai dengan kebutuhan operasional proyek Anda, susun daftar personalisasi, lalu unduh brosur PDF resmi atau kirim permintaan penawaran langsung.
          </p>

          {/* Search & Quick Filter Bar */}
          <div className="pt-2 max-w-xl mx-auto">
            <div className="relative">
              <Search className="absolute left-4 top-3.5 h-4 w-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama barang, SKU, brand, atau variasi..."
                className="pl-11 h-11 bg-white text-slate-950 text-sm rounded-xl shadow-lg border-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-3 top-3 p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Value Pillars */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-6 relative z-20">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {CATALOG_VALUE_PILLARS.map((pillar, index) => {
            const IconComponent = PILLAR_ICONS[index] || PackageCheck;
            return (
              <div
                key={pillar.title}
                className="bg-white rounded-xl border border-slate-200/90 shadow-md p-5 flex items-start gap-3.5 transition-transform hover:-translate-y-0.5 duration-200"
              >
                <div className="h-10 w-10 rounded-xl bg-[#F4F7FB] border border-slate-200 text-[#1B5E99] flex items-center justify-center shrink-0">
                  <IconComponent className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-[#0B1B3A]">
                    {pillar.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    {pillar.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Catalog Body */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex-1 w-full space-y-8">
        {/* Cascading Filter Strips */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Level 1 */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Kategori Utama (Lv 1)
              </label>
              <NativeSelect
                value={selectedL1Id}
                onChange={(e) => {
                  setSelectedL1Id(e.target.value);
                  setSelectedL2Id('ALL');
                  setSelectedL3Id('ALL');
                }}
              >
                <option value="ALL">Semua Kategori Utama</option>
                {level1Categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>

            {/* Level 2 Sub-category */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Sub-kategori (Lv 2)
              </label>
              <NativeSelect
                value={selectedL2Id}
                onChange={(e) => {
                  setSelectedL2Id(e.target.value);
                  setSelectedL3Id('ALL');
                }}
              >
                <option value="ALL">Semua Sub-kategori</option>
                {level2Categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>

            {/* Level 3 Sub-sub-category */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Sub-sub-kategori (Lv 3)
              </label>
              <NativeSelect
                value={selectedL3Id}
                onChange={(e) => setSelectedL3Id(e.target.value)}
                disabled={selectedL2Id === 'ALL' || level3Categories.length === 0}
              >
                <option value="ALL">Semua Level 3</option>
                {level3Categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>

            {/* Brand Filter */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Brand / Merek
              </label>
              <NativeSelect
                value={selectedBrand}
                onChange={(e) => setSelectedBrand(e.target.value)}
              >
                <option value="ALL">Semua Brand</option>
                {effectiveBrands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
            <div className="text-slate-600">
              Menampilkan <span className="font-bold text-[#0B1B3A]">{totalVisibleItems}</span> produk dari {totalAllItems} item tersedia.
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowOnlySelected(false)}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer',
                  !showOnlySelected ? 'bg-[#0B1B3A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                Semua Katalog
              </button>
              <button
                type="button"
                onClick={() => setShowOnlySelected(true)}
                disabled={activeSelectedIds.length === 0}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer',
                  showOnlySelected ? 'bg-[#0B1B3A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                  activeSelectedIds.length === 0 && 'opacity-50 cursor-not-allowed'
                )}
              >
                Pilihan Saya ({activeSelectedIds.length})
              </button>
            </div>
          </div>
        </div>

        {/* Catalog Categories & Items Render */}
        {visibleGroups.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-16 text-center space-y-3 shadow-sm">
            <Layers className="h-12 w-12 mx-auto text-slate-300" />
            <h3 className="text-base font-bold text-[#0B1B3A]">
              Tidak ada produk yang cocok dengan filter / pencarian
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Coba sesuaikan kata kunci pencarian atau reset filter kategori & brand untuk melihat pilihan produk lainnya.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedL1Id('ALL');
                setSelectedL2Id('ALL');
                setSelectedL3Id('ALL');
                setSelectedBrand('ALL');
                setSearchQuery('');
                setShowOnlySelected(false);
              }}
            >
              Reset Semua Filter
            </Button>
          </div>
        ) : (
          visibleGroups.map((group) => {
            const catSelectedCount = countSelectedInCategory(selectedSet, group.items);
            const allCatSelected = group.items.length > 0 && catSelectedCount === group.items.length;

            return (
              <section key={group.category.id} className="space-y-4">
                {/* Section Header */}
                <div className="bg-[#0B1B3A] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-7 w-7 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-extrabold flex items-center justify-center shrink-0">
                      {group.indexNumber}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold tracking-tight truncate">
                        {group.category.name}
                      </h3>
                      {group.category.description && (
                        <p className="text-[11px] text-slate-300 truncate">
                          {group.category.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono text-slate-300 hidden sm:inline">
                      {group.items.length} Produk · {catSelectedCount} Dipilih
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleToggleCategory(group.items)}
                      className={cn(
                        'bg-white/10 border-white/20 text-xs text-white hover:bg-white/20',
                        allCatSelected && 'bg-[#D9AA32] text-[#0B1B3A] border-[#D9AA32]'
                      )}
                    >
                      {allCatSelected ? 'Batalkan Kategori' : 'Pilih Semua Kategori'}
                    </Button>
                  </div>
                </div>

                {/* Products Grid (3 per row on desktop) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {group.items.map((item) => {
                    const isSelected = selectedSet.has(item.id);
                    const gallery = getItemGalleryImages(item);
                    const metaLine = formatCatalogMetaLine(item, { includePrice: false });
                    const varSummary = formatVariantsSummary(item.variants);

                    return (
                      <div
                        key={item.id}
                        className={cn(
                          'group bg-white rounded-xl border transition-all duration-200 flex flex-col overflow-hidden shadow-xs hover:shadow-md',
                          isSelected ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/15' : 'border-slate-200'
                        )}
                      >
                        {/* Image Preview Box */}
                        <div
                          onClick={() => {
                            setDetailItem(item);
                            setActivePhotoIndex(0);
                          }}
                          className="relative cursor-pointer"
                        >
                          <CatalogProductImage
                            src={gallery[0] || item.imageUrl}
                            alt={item.name}
                            categoryName={group.category.name}
                            aspectClassName="aspect-[4/3]"
                          />
                          {/* Badges */}
                          <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                            {item.isFeatured && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#D9AA32] text-[#0B1B3A] text-[10px] font-bold px-2 py-0.5 shadow-xs">
                                <Sparkles className="h-3 w-3 fill-current" />
                                Unggulan
                              </span>
                            )}
                            {gallery.length > 1 && (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-900/70 backdrop-blur-xs text-white text-[10px] font-medium px-1.5 py-0.5">
                                <ImageIcon className="h-3 w-3" />
                                {gallery.length} Foto
                              </span>
                            )}
                          </div>

                          {/* Selection Checkbox Pill */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleItem(item.id);
                            }}
                            aria-label={isSelected ? `Batalkan pilihan ${item.name}` : `Pilih ${item.name}`}
                            className={cn(
                              'absolute top-2 right-2 h-7 w-7 rounded-lg flex items-center justify-center transition-all cursor-pointer shadow-sm',
                              isSelected
                                ? 'bg-[#1B5E99] text-white ring-2 ring-white'
                                : 'bg-white/90 backdrop-blur-xs text-slate-400 hover:text-slate-700'
                            )}
                          >
                            <Check className={cn('h-4 w-4', !isSelected && 'opacity-0 group-hover:opacity-100')} />
                          </button>
                        </div>

                        {/* Card Content */}
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div
                            onClick={() => {
                              setDetailItem(item);
                              setActivePhotoIndex(0);
                            }}
                            className="space-y-1.5 cursor-pointer min-w-0"
                          >
                            <div className="text-xs font-bold text-[#0B1B3A] line-clamp-2 leading-snug hover:text-[#1B5E99] transition-colors">
                              {item.name}
                            </div>

                            {item.brand && (
                              <div className="inline-block bg-slate-100 text-[#1B5E99] font-medium text-[10px] px-2 py-0.5 rounded">
                                Brand: {item.brand}
                              </div>
                            )}

                            <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                              {item.description}
                            </p>

                            {varSummary && (
                              <div className="text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-1 rounded border border-amber-200 truncate">
                                {varSummary}
                              </div>
                            )}
                          </div>

                          {/* Card Footer Meta & Action */}
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                            <div className="text-[11px] font-mono font-semibold text-[#1B5E99] truncate">
                              {metaLine}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleItem(item.id)}
                              className={cn(
                                'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0',
                                isSelected
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                  : 'bg-[#F4F7FB] text-[#1B5E99] hover:bg-[#1B5E99] hover:text-white'
                              )}
                            >
                              {isSelected ? 'Terpilih' : '+ Pilih'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </main>

      {/* =================================================================== */}
      {/* PRODUCT DETAIL MODAL (MULTI-PHOTO GALLERY + RICH HTML + VARIATIONS)  */}
      {/* =================================================================== */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[2px] p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail ${detailItem.name}`}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#1B5E99] truncate">
                  {getCategoryPathLabels(categories, detailItem).join(' › ') || detailItem.categoryName}
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#0B1B3A] truncate">
                  {detailItem.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="Tutup detail produk"
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Content Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
              {/* Left Column: Gallery */}
              <div className="md:col-span-5 space-y-3">
                {(() => {
                  const gallery = getItemGalleryImages(detailItem);
                  const activeImg = gallery[activePhotoIndex] || detailItem.imageUrl || '';

                  return (
                    <>
                      <div className="aspect-[4/3] rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                        <img
                          src={activeImg}
                          alt={detailItem.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-2"
                        />
                      </div>
                      {gallery.length > 1 && (
                        <div className="flex flex-wrap gap-2">
                          {gallery.map((gUrl, idx) => (
                            <button
                              key={`thumb_${idx}`}
                              type="button"
                              onClick={() => setActivePhotoIndex(idx)}
                              className={cn(
                                'h-14 w-14 rounded-lg border-2 overflow-hidden bg-slate-100 transition-all cursor-pointer',
                                activePhotoIndex === idx ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/20' : 'border-slate-200 opacity-70 hover:opacity-100'
                              )}
                            >
                              <img src={gUrl} alt="Thumbnail" className="h-full w-full object-contain" />
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}

                {detailItem.brand && (
                  <div className="rounded-xl bg-[#F4F7FB] border border-slate-200 p-3 text-xs space-y-1">
                    <span className="font-semibold text-[#0B1B3A]">Merek / Brand:</span>
                    <div className="font-bold text-[#1B5E99]">{detailItem.brand}</div>
                  </div>
                )}
              </div>

              {/* Right Column: Details & Sanitized Rich HTML Description */}
              <div className="md:col-span-7 space-y-4">
                {formatCatalogMetaLine(detailItem, { includePrice: false }) && (
                  <div className="text-xs font-mono font-semibold text-[#1B5E99] tracking-wider">
                    {formatCatalogMetaLine(detailItem, { includePrice: false })}
                  </div>
                )}

                {/* Description (Sanitized Rich HTML when available) */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Deskripsi & Spesifikasi
                  </h4>
                  {detailItem.descriptionHtml ? (
                    <div
                      className="text-sm text-slate-700 leading-relaxed prose prose-sm max-w-none bg-slate-50 p-4 rounded-xl border border-slate-200"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeRichHtml(detailItem.descriptionHtml),
                      }}
                    />
                  ) : (
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line bg-slate-50 p-4 rounded-xl border border-slate-200">
                      {detailItem.description}
                    </p>
                  )}
                </div>

                {/* Highlights */}
                {detailItem.highlights && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs font-medium text-amber-900 space-y-1">
                    <div className="font-bold uppercase tracking-wider text-[10px]">Sertifikasi & Mutu</div>
                    <div>{detailItem.highlights}</div>
                  </div>
                )}

                {/* Variations Showcase */}
                {Array.isArray(detailItem.variants) && detailItem.variants.length > 0 && (
                  <div className="space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3A]">
                      Pilihan Varian Produk ({detailItem.variants.length})
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {detailItem.variants.map((v) => (
                        <div
                          key={v.id}
                          className="bg-white rounded-lg border border-slate-200 px-3 py-1.5 text-xs shadow-2xs"
                        >
                          <span className="font-semibold text-[#1B5E99]">{v.attributeType}:</span>{' '}
                          <span className="text-slate-800 font-medium">{v.name}</span>
                          {v.sku && <span className="font-mono text-[10px] text-slate-400 ml-1">({v.sku})</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="bg-slate-50 border-t border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant={selectedSet.has(detailItem.id) ? 'accent' : 'gold'}
                onClick={() => handleToggleItem(detailItem.id)}
                className="gap-2"
              >
                {selectedSet.has(detailItem.id) ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Hapus dari Pilihan Saya</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>Tambahkan ke Pilihan Saya</span>
                  </>
                )}
              </Button>

              <div className="flex items-center gap-2">
                <a
                  href={`mailto:${company.email || 'sales@domestiqhub.co.id'}?subject=${encodeURIComponent(
                    `Permintaan Penawaran: ${detailItem.name}${detailItem.sku ? ` (${detailItem.sku})` : ''}`
                  )}`}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#162d5c] inline-flex items-center gap-1.5"
                >
                  <Mail className="h-4 w-4 text-[#D9AA32]" />
                  <span>Minta Penawaran</span>
                </a>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDetailItem(null)}
                >
                  Tutup
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-[#0B1B3A] text-white py-12 px-4 sm:px-6 lg:px-8 border-t border-[#D9AA32]/30 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white p-1.5 flex items-center justify-center">
                <img src={brandMarkSrc} alt={company.companyName} className="h-full w-full object-contain" />
              </div>
              <h3 className="text-base font-bold text-white">{company.companyName}</h3>
            </div>
            <p className="text-xs text-slate-300 max-w-sm">
              {company.tagline || 'One Stop B2B Industrial Supply & Procurement Solution'}
            </p>
            <div className="space-y-1.5 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#D9AA32]" />
                <span>{company.email || 'sales@domestiqhub.co.id'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-[#D9AA32]" />
                <span>{company.phone || '+62 21 6518 2200'}</span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-[#D9AA32] shrink-0 mt-0.5" />
                <span>{company.address || 'Jakarta Utara, Indonesia'}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCopyShareLink()}
              className="bg-white/10 text-white border-white/20 hover:bg-white/20 gap-1.5"
            >
              {copiedContact ? <Check className="h-4 w-4 text-[#D9AA32]" /> : <Copy className="h-4 w-4" />}
              <span>Salin Link Katalog</span>
            </Button>
            <Button
              type="button"
              variant="gold"
              disabled={exportingPdf || totalAllItems === 0}
              onClick={() => void handleDownloadPdf(activeSelectedIds.length > 0 ? 'selected' : 'all')}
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
      </footer>
    </div>
  );
}
