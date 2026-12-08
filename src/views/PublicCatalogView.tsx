import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  Mail,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CatalogProductImage } from '../components/CatalogProductImage';
import { Button, Input, NativeSelect, Textarea } from '../components/ui/primitives';
import { cn } from '../lib/utils';
import {
  buildBulkRfqWhatsappMessage,
  buildBulkRfqWhatsappUrl,
  buildPublicCatalogUrl,
  CATALOG_VALUE_PILLARS,
  countSelectedInCategory,
  extractPublicCatalogCompanyId,
  filterCatalogGroupsBySelectedIds,
  formatCatalogMetaLine,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  groupCatalogByCategories,
  toggleCatalogCategorySelection,
  toggleCatalogSelectionId,
  validateBulkRfqForm,
  type BulkRfqFieldKey,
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

interface QuoteSubmissionRecord {
  refCode: string;
  name: string;
  companyName: string;
  whatsapp: string;
  email: string;
  notes: string;
  submittedAt: string;
  items: Array<{
    id: string;
    name: string;
    brand?: string;
    sku?: string;
    unitLabel?: string;
  }>;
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

  // Detail modal state
  const [detailItem, setDetailItem] = useState<CatalogItem | null>(null);
  const [activeDetailPhotoIdx, setActiveDetailPhotoIdx] = useState(0);
  const [selectedDetailVariantId, setSelectedDetailVariantId] = useState<string | null>(null);

  // Selection drawer & RFQ Request modal state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rfqModalOpen, setRfqModalOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  // Unified Request Quote Form State (5 minimal fields + real-time validation)
  const [quoteName, setQuoteName] = useState('');
  const [quoteCompany, setQuoteCompany] = useState('');
  const [quoteWhatsapp, setQuoteWhatsapp] = useState('');
  const [quoteEmail, setQuoteEmail] = useState('');
  const [quoteNotes, setQuoteNotes] = useState('');
  const [quoteTouched, setQuoteTouched] = useState<Partial<Record<BulkRfqFieldKey, boolean>>>({});
  const [quoteSubmitAttempted, setQuoteSubmitAttempted] = useState(false);
  const [quoteFormError, setQuoteFormError] = useState<string | null>(null);
  const [submittedQuote, setSubmittedQuote] = useState<QuoteSubmissionRecord | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Client interactive selection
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

  useEffect(() => {
    if (!rfqModalOpen || submittedQuote) return;
    const raf = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [rfqModalOpen, submittedQuote]);

  useEffect(() => {
    if (!rfqModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRfqModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rfqModalOpen]);

  const openDetailPopup = (item: CatalogItem) => {
    setDetailItem(item);
    setActiveDetailPhotoIdx(0);
    setSelectedDetailVariantId(item.variants?.[0]?.id ?? null);
  };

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

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategoryId !== 'ALL' ||
    selectedSubCategoryId !== 'ALL' ||
    selectedSubSubCategoryId !== 'ALL' ||
    selectedBrand !== 'ALL' ||
    showOnlySelected;

  const handleResetFilters = () => {
    setShowOnlySelected(false);
    setSearchQuery('');
    setSelectedCategoryId('ALL');
    setSelectedSubCategoryId('ALL');
    setSelectedSubSubCategoryId('ALL');
    setSelectedBrand('ALL');
  };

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
    toast.success(`${featuredItems.length} produk unggulan ditambahkan ke pilihan.`);
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
    setShowOnlySelected(false);
    toast.info('Semua pilihan produk dihapus.');
  };

  const quoteErrors = useMemo(
    () =>
      validateBulkRfqForm({
        name: quoteName,
        companyName: quoteCompany,
        whatsapp: quoteWhatsapp,
        email: quoteEmail,
        notes: quoteNotes,
      }),
    [quoteCompany, quoteEmail, quoteName, quoteNotes, quoteWhatsapp]
  );

  const openRfqModal = (ensureItemId?: string) => {
    if (ensureItemId && !selectedSet.has(ensureItemId)) {
      setSelectedIds((prev) => toggleCatalogSelectionId(prev, ensureItemId));
    }
    setQuoteTouched({});
    setQuoteSubmitAttempted(false);
    setQuoteFormError(null);
    setSubmittedQuote(null);
    setDrawerOpen(false);
    setRfqModalOpen(true);
  };

  const handleMarkFieldTouched = (field: BulkRfqFieldKey) => {
    setQuoteTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const buildQuotePlainText = (rec: QuoteSubmissionRecord) =>
    buildBulkRfqWhatsappMessage({
      refCode: rec.refCode,
      recipientCompany: company.companyName,
      sender: {
        name: rec.name,
        companyName: rec.companyName,
        whatsapp: rec.whatsapp,
        email: rec.email,
        notes: rec.notes,
      },
      items: rec.items,
    });

  const handleSubmitQuoteRequest = (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteSubmitAttempted(true);
    setQuoteTouched({ name: true, companyName: true, whatsapp: true, email: true });

    const cleanName = quoteName.trim();
    const cleanCompany = quoteCompany.trim();
    const cleanWhatsapp = quoteWhatsapp.trim();
    const cleanEmail = quoteEmail.trim();
    const cleanNotes = quoteNotes.trim();

    if (selectedItemsList.length === 0) {
      setQuoteFormError('Pilih minimal 1 produk sebelum mengirim permintaan penawaran.');
      return;
    }

    const errors = validateBulkRfqForm({
      name: cleanName,
      companyName: cleanCompany,
      whatsapp: cleanWhatsapp,
      email: cleanEmail,
      notes: cleanNotes,
    });

    if (Object.keys(errors).length > 0) {
      setQuoteFormError('Mohon lengkapi seluruh kolom wajib dengan format yang benar.');
      if (errors.name) {
        nameInputRef.current?.focus();
      } else if (errors.companyName) {
        document.getElementById('rfq-company-input')?.focus();
      } else if (errors.whatsapp) {
        document.getElementById('rfq-whatsapp-input')?.focus();
      } else if (errors.email) {
        document.getElementById('rfq-email-input')?.focus();
      }
      return;
    }

    setQuoteFormError(null);
    const now = new Date();
    const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
    const seq = String(Math.floor(100 + (now.getTime() % 900)));
    const record: QuoteSubmissionRecord = {
      refCode: `RFQ-${datePart}-${seq}`,
      name: cleanName,
      companyName: cleanCompany,
      whatsapp: cleanWhatsapp,
      email: cleanEmail,
      notes: cleanNotes,
      submittedAt: now.toLocaleString('id-ID'),
      items: selectedItemsList.map((it) => ({
        id: it.id,
        name: it.name,
        brand: it.brand,
        sku: it.sku,
        unitLabel: it.unitLabel,
      })),
    };
    setSubmittedQuote(record);
    toast.success(
      `Permintaan penawaran (${record.items.length} produk) berhasil disiapkan.`
    );
  };

  const handleDownloadPdf = async (mode: 'selected' | 'all') => {
    const targetGroups = mode === 'selected' ? selectedGroups : allPublishedGroups;
    if (targetGroups.length === 0) {
      toast.error(
        mode === 'selected'
          ? 'Pilih minimal 1 produk terlebih dahulu.'
          : 'Belum ada item katalog yang tersedia untuk diunduh.'
      );
      return;
    }

    const cleanClient = quoteCompany.trim() || quoteName.trim();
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
        customNote: mode === 'selected' ? quoteNotes.trim() : undefined,
        brochureTitle:
          mode === 'selected'
            ? 'KATALOG PRODUK PILIHAN KHUSUS'
            : 'KATALOG PRODUK & SOLUSI BISNIS TERLENGKAP',
      });
      toast.success(
        mode === 'selected'
          ? `PDF pilihan (${selectedItemsList.length} produk) berhasil diunduh.`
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
    const label = quoteCompany.trim() || quoteName.trim();
    const subject = label
      ? `Permintaan Penawaran Katalog - ${label}`
      : `Permintaan Penawaran Produk E-Katalog (${selectedItemsList.length} Item)`;
    const contactParts = [quoteWhatsapp.trim(), quoteEmail.trim()].filter(Boolean).join(' / ');
    const lines = [
      `Halo Tim Sales ${company.companyName},`,
      '',
      quoteName.trim()
        ? `Perkenalkan saya ${quoteName.trim()}${quoteCompany.trim() ? ` dari ${quoteCompany.trim()}` : ''}${contactParts ? ` (${contactParts})` : ''}.`
        : 'Mohon informasi ketersediaan dan penawaran resmi untuk daftar item berikut:',
      '',
      ...selectedItemsList.map((item, idx) => {
        const meta = formatCatalogMetaLine(item, { includePrice: false });
        const brandStr = item.brand ? `${item.brand} · ` : '';
        return `${idx + 1}. ${item.name} (${brandStr}${meta || 'B2B Supply'})`;
      }),
      '',
      quoteNotes.trim() ? `Catatan kebutuhan: ${quoteNotes.trim()}` : '',
      'Terima kasih.',
    ]
      .filter((l, idx, arr) => !(l === '' && arr[idx - 1] === ''))
      .join('\n');
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines)}`;
  }, [
    company.companyName,
    company.email,
    quoteCompany,
    quoteEmail,
    quoteName,
    quoteNotes,
    quoteWhatsapp,
    selectedItemsList,
  ]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F4F7FB] text-[#0B1B3A] flex flex-col">
      {/* Slim Internal Preview Return Strip */}
      {isInternalPreview && onExitPreview && (
        <div className="bg-[#0B1B3A] text-white px-4 py-1.5 text-xs flex items-center justify-between gap-3 border-b border-[#D9AA32]">
          <span className="min-w-0 truncate sm:whitespace-normal">
            Mode Pratinjau E-Katalog Publik — Tampilan klien tanpa login ERP dan tanpa harga.
          </span>
          <button
            type="button"
            onClick={onExitPreview}
            className="inline-flex items-center gap-1.5 rounded bg-[#D9AA32] px-2.5 py-1 text-xs font-bold text-[#0B1B3A] hover:bg-[#e5ba46] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke ERP
          </button>
        </div>
      )}

      {/* 3-Zone Top Bar Contract */}
      <header className="h-14 bg-white border-b border-slate-200">
        <div className="mx-auto max-w-[1440px] h-full px-3 sm:px-6 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Brand Lockup */}
          <a
            href="#top"
            className="inline-flex items-center gap-2 min-w-0 shrink whitespace-nowrap"
          >
            <img
              src={brandMarkSrc}
              alt={company.companyName}
              referrerPolicy="no-referrer"
              className="h-6 w-auto object-contain shrink-0"
            />
            <span className="text-sm sm:text-base font-bold tracking-tight text-[#0B1B3A] truncate">
              {company.companyName}
            </span>
          </a>

          {/* Zone 2: Concise Single-Line Nav Links */}
          <nav
            aria-label="Navigasi katalog publik"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#katalog-produk"
              className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0"
            >
              Katalog
            </a>
            <a
              href="#keunggulan"
              className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0"
            >
              Keunggulan
            </a>
            <a
              href="#konsultasi"
              className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0"
            >
              Kontak B2B
            </a>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() => setDrawerOpen(true)}
              className="gap-1.5 whitespace-nowrap shrink-0 tabular-nums h-9"
              aria-label={`Buka daftar pilihan produk (${activeSelectedIds.length} item)`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Pilihan Saya ({activeSelectedIds.length})</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Slim Compact Storefront Search Banner (Keeps product grid above the fold) */}
      <section
        id="top"
        className="bg-[#0B1B3A] text-white border-b-2 border-[#D9AA32]"
      >
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 py-2.5 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3.5">
          <div className="space-y-0.5 min-w-0">
            <h1 className="text-base sm:text-2xl font-bold tracking-tight text-white">
              Katalog Produk Industrial &amp; Supply B2B
            </h1>
            <p className="text-[11px] sm:text-sm text-slate-300 line-clamp-1 sm:line-clamp-none">
              Centang beberapa produk sekaligus dari {totalAllItems} item tersedia, lalu kirim 1 permintaan penawaran resmi.
            </p>
          </div>

          <div className="flex flex-row items-center gap-1.5 sm:gap-2 lg:w-[500px] shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-slate-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari produk, brand, atau SKU..."
                className="pl-8 sm:pl-9 pr-7 h-9 min-h-[36px] md:min-h-[38px] bg-white text-[#0B1B3A] border-0 text-xs sm:text-sm"
                aria-label="Cari produk di katalog publik"
              />
              {searchQuery.trim() !== '' && (
                <button
                  type="button"
                  aria-label="Hapus pencarian"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {featuredItems.length > 0 && activeSelectedIds.length === 0 ? (
              <button
                type="button"
                onClick={handleSelectFeaturedStarter}
                className="h-[36px] sm:h-[38px] px-2.5 sm:px-3.5 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#e5ba46] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="sm:hidden">Unggulan</span>
                <span className="hidden sm:inline">Pilih {featuredItems.length} Unggulan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleDownloadPdf(activeSelectedIds.length > 0 ? 'selected' : 'all')}
                disabled={exportingPdf || totalAllItems === 0}
                className="h-[36px] sm:h-[38px] px-2.5 sm:px-3.5 rounded-lg bg-white/12 border border-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span className="sm:hidden">{exportingPdf ? '...' : 'PDF'}</span>
                <span className="hidden sm:inline">{exportingPdf ? 'Menyusun...' : 'Unduh PDF'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Compact Sticky Filter Toolbar + Dense Product Storefront */}
      <main
        id="katalog-produk"
        className="flex-1 mx-auto w-full max-w-[1440px] px-2.5 sm:px-6 py-2.5 sm:py-5 space-y-3 sm:space-y-4"
      >
        {/* Space-Efficient Navigation & Cascading Filter Bar */}
        <div
          id="kategori-list"
          data-testid="catalog-filter-toolbar"
          className="bg-white border border-slate-200 rounded-xl p-2 sm:p-3 space-y-2"
        >
          {/* Compact Category Level 1 Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId('ALL');
                setSelectedSubCategoryId('ALL');
                setSelectedSubSubCategoryId('ALL');
              }}
              className={cn(
                'px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer tabular-nums',
                selectedCategoryId === 'ALL'
                  ? 'bg-[#0B1B3A] text-white border-[#0B1B3A]'
                  : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:bg-slate-100'
              )}
            >
              Semua ({totalAllItems})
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
                    'px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer tabular-nums',
                    active
                      ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  {grp.category.name} ({grp.items.length})
                </button>
              );
            })}
          </div>

          {/* Tight Single Row: Sub-Category Dropdown, Sub-Sub Dropdown, Brand Dropdown, Selection Switch, & Result Count */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pt-1.5 sm:pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
              {l2FilterOptions.length > 0 && (
                <div className="flex-1 min-w-[125px] sm:flex-none sm:w-44">
                  <NativeSelect
                    value={selectedSubCategoryId}
                    onChange={(e) => {
                      setSelectedSubCategoryId(e.target.value);
                      setSelectedSubSubCategoryId('ALL');
                    }}
                    aria-label="Filter Sub-Kategori"
                    className="bg-[#F8FAFC] text-xs h-8 min-h-[32px] md:min-h-[32px] py-1"
                  >
                    <option value="ALL">Semua Sub-Kategori</option>
                    {l2FilterOptions.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}

              {l3FilterOptions.length > 0 && (
                <div className="flex-1 min-w-[125px] sm:flex-none sm:w-44">
                  <NativeSelect
                    value={selectedSubSubCategoryId}
                    onChange={(e) => setSelectedSubSubCategoryId(e.target.value)}
                    aria-label="Filter Sub-Sub-Kategori"
                    className="bg-[#F8FAFC] text-xs h-8 min-h-[32px] md:min-h-[32px] py-1"
                  >
                    <option value="ALL">Semua Sub-Sub</option>
                    {l3FilterOptions.map((subSub) => (
                      <option key={subSub.id} value={subSub.id}>
                        {subSub.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}

              {effectiveBrands.length > 0 && (
                <div className="flex-1 min-w-[120px] sm:flex-none sm:w-44">
                  <NativeSelect
                    value={selectedBrand}
                    onChange={(e) => setSelectedBrand(e.target.value)}
                    aria-label="Filter Brand produk"
                    className="bg-[#F8FAFC] text-xs h-8 min-h-[32px] md:min-h-[32px] py-1"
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
                className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg"
                role="group"
                aria-label="Filter tampilan item pilihan"
              >
                <button
                  type="button"
                  onClick={() => setShowOnlySelected(false)}
                  className={cn(
                    'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    !showOnlySelected
                      ? 'bg-white text-[#0B1B3A] shadow-2xs'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => setShowOnlySelected(true)}
                  className={cn(
                    'px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums',
                    showOnlySelected
                      ? 'bg-[#1B5E99] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  Dipilih ({activeSelectedIds.length})
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2.5 text-xs text-slate-500 shrink-0 tabular-nums">
              <span>
                {totalVisibleItems} produk · {visibleGroups.length} kategori
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 font-semibold text-[#1B5E99] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Dense Product Catalog Grid */}
        {loading ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-2.5 lg:gap-3">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[3/4] rounded-lg bg-white border border-slate-200 animate-pulse"
              />
            ))}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="rounded-xl bg-white border border-slate-200 p-10 text-center space-y-3">
            <h2 className="text-base font-bold text-[#0B1B3A]">
              {showOnlySelected
                ? 'Belum Ada Produk yang Dipilih'
                : 'Produk Tidak Ditemukan'}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {showOnlySelected
                ? 'Centang kotak pilih di sudut produk untuk memasukkannya ke dalam satu permintaan penawaran.'
                : 'Ubah kata kunci pencarian, brand, atau kategori untuk menampilkan katalog yang tersedia.'}
            </p>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
              >
                Tampilkan Semua Produk
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-6" data-testid="catalog-dense-groups">
            {visibleGroups.map((group) => {
              const catSelectedCount = countSelectedInCategory(selectedSet, group.items);
              const allCategorySelected =
                group.items.length > 0 && catSelectedCount === group.items.length;

              return (
                <section key={group.category.id} className="space-y-2.5">
                  {/* Compact Category Header */}
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/90">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h2 className="text-sm sm:text-base font-bold text-[#0B1B3A] truncate">
                        {group.indexNumber}. {group.category.name}
                      </h2>
                      <span className="text-xs text-slate-500 tabular-nums shrink-0">
                        · {catSelectedCount > 0 ? `${catSelectedCount}/${group.items.length} dipilih` : `${group.items.length} produk`}
                      </span>
                    </div>

                    {!showOnlySelected && group.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleToggleCategory(group.items)}
                        className={cn(
                          'px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0',
                          allCategorySelected
                            ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                            : 'bg-white text-[#0B1B3A] border-slate-200 hover:bg-slate-50'
                        )}
                      >
                        {allCategorySelected ? '✓ Terpilih Semua' : 'Pilih Semua'}
                      </button>
                    )}
                  </div>

                  {/* Dense Multi-Column Grid: Mobile >= 3 cols, Tablet 4 cols, Desktop 5-6 cols */}
                  <div
                    data-testid="public-catalog-grid"
                    className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-2.5 lg:gap-3"
                  >
                    {group.items.map((item) => {
                      const isSelected = selectedSet.has(item.id);
                      const gallery = getItemGalleryImages(item);

                      return (
                        <article
                          key={item.id}
                          className={cn(
                            'group relative bg-white rounded-lg border overflow-hidden flex flex-col transition-all duration-150 hover:-translate-y-0.5',
                            isSelected
                              ? 'border-[#1B5E99] ring-1 ring-[#1B5E99]/40 bg-[#F7FAFF]'
                              : 'border-slate-200/90 hover:border-[#1B5E99]/60'
                          )}
                        >
                          {/* Top-Left Accessible Multi-Select Checkbox */}
                          <label
                            className="absolute top-1.5 left-1.5 z-10 inline-flex items-center justify-center p-1 -m-0.5 cursor-pointer"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleItem(item.id)}
                              aria-label={`Pilih ${item.name}`}
                              className="sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={cn(
                                'h-5 w-5 rounded border flex items-center justify-center transition-colors shadow-2xs',
                                isSelected
                                  ? 'bg-[#1B5E99] border-[#1B5E99] text-white'
                                  : 'bg-white/95 border-slate-300 text-transparent hover:border-[#1B5E99]'
                              )}
                            >
                              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                            </span>
                          </label>

                          {/* Click Card Body to Open Detail Modal */}
                          <button
                            type="button"
                            onClick={() => openDetailPopup(item)}
                            aria-label={`Lihat detail ${item.name}`}
                            className="text-left flex-1 flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99]"
                          >
                            <div className="relative w-full border-b border-slate-100 bg-[#F8FAFC]">
                              <CatalogProductImage
                                src={gallery[0] || item.imageUrl}
                                alt={item.name}
                                categoryName={group.category.name}
                                aspectClassName="aspect-square"
                                compact
                              />
                              {gallery.length > 1 && (
                                <span className="absolute bottom-1 right-1 rounded bg-[#0B1B3A]/80 px-1 py-0.5 text-[9px] font-semibold text-white tabular-nums">
                                  +{gallery.length - 1}
                                </span>
                              )}
                            </div>

                            {/* Compact Info: Product Name (max 2 lines) + Brand */}
                            <div className="p-1.5 sm:p-2.5 flex-1 flex flex-col justify-between gap-0.5 sm:gap-1 w-full">
                              <h3 className="text-[11px] sm:text-xs font-semibold text-[#0B1B3A] group-hover:text-[#1B5E99] leading-tight sm:leading-snug line-clamp-2">
                                {item.name}
                              </h3>
                              <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                                {item.brand || group.category.name}
                              </div>
                            </div>
                          </button>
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

      {/* Value Proposition Strip */}
      <section id="keunggulan" className="bg-white border-t border-slate-200 mt-4">
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 py-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {CATALOG_VALUE_PILLARS.map((pillar, index) => {
              const Icon = PILLAR_ICONS[index];
              return (
                <div key={pillar.title} className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-lg bg-[#F4F7FB] border border-slate-200 text-[#1B5E99] flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="space-y-0.5">
                    <h2 className="text-xs sm:text-sm font-bold text-[#0B1B3A]">{pillar.title}</h2>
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

      {/* Consultation & Contact Footer */}
      <footer
        id="konsultasi"
        className={cn(
          'bg-[#0B1B3A] text-white border-t-4 border-[#D9AA32]',
          activeSelectedIds.length > 0 && 'pb-20'
        )}
      >
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 py-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="text-xs font-bold tracking-wider uppercase text-[#D9AA32]">
                Konsultasi &amp; Penawaran B2B
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                Konsultasikan Kebutuhan Pengadaan Perusahaan Anda
              </h2>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-300 pt-0.5">
                <a
                  href={`mailto:${company.email || 'sales@domestiqhub.co.id'}`}
                  className="inline-flex items-center gap-1.5 hover:text-white"
                >
                  <Mail className="h-3.5 w-3.5 text-[#D9AA32]" />
                  <span>{company.email || 'sales@domestiqhub.co.id'}</span>
                </a>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-[#D9AA32]" />
                  <span>{company.phone || '+62 21 6518 2200'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[#D9AA32] shrink-0" />
                  <span>{company.address || 'Jakarta Utara, Indonesia'}</span>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyShareLink()}
                className="bg-white/10 text-white border-white/20 hover:bg-white/20 gap-1.5"
              >
                {copiedContact ? (
                  <Check className="h-3.5 w-3.5 text-[#D9AA32]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>Salin Link Katalog</span>
              </Button>
              <Button
                type="button"
                variant="gold"
                size="sm"
                disabled={exportingPdf || totalAllItems === 0}
                onClick={() =>
                  void handleDownloadPdf(activeSelectedIds.length > 0 ? 'selected' : 'all')
                }
                className="gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {exportingPdf
                    ? 'Menyusun PDF...'
                    : activeSelectedIds.length > 0
                      ? `Unduh PDF (${activeSelectedIds.length})`
                      : 'Unduh Semua PDF'}
                </span>
              </Button>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
            <span>© {new Date().getFullYear()} {company.companyName}. Seluruh hak cipta dilindungi.</span>
            <span>E-Katalog Publik Terintegrasi</span>
          </div>
        </div>
      </footer>

      {/* Floating Multi-Select Bar (Compact <= 56px, appears when >= 1 item selected) */}
      {activeSelectedIds.length > 0 && !drawerOpen && !rfqModalOpen && (
        <div
          data-testid="public-catalog-floating-bar"
          role="region"
          aria-label="Bar produk terpilih untuk minta penawaran"
          className="fixed bottom-3 inset-x-2.5 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:min-w-[490px] sm:max-w-[94vw] z-40"
        >
          <div className="bg-[#0B1B3A] text-white border border-[#D9AA32]/75 rounded-xl shadow-2xl px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink">
              <span className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                {activeSelectedIds.length}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white whitespace-nowrap tabular-nums">
                  <span className="sm:hidden">{activeSelectedIds.length} Dipilih</span>
                  <span className="hidden sm:inline">{activeSelectedIds.length} Produk Dipilih</span>
                </div>
                <div className="text-[11px] text-slate-300 hidden sm:block truncate">
                  Semua item digabung dalam 1 permintaan penawaran
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={handleClearSelection}
                aria-label="Hapus Pilihan"
                className="min-h-[34px] px-2 sm:px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/25 text-xs font-medium text-slate-200 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">Hapus</span>
                <span className="hidden sm:inline">Hapus Pilihan</span>
              </button>
              <button
                type="button"
                onClick={() => openRfqModal()}
                className="min-h-[34px] px-3 sm:px-3.5 py-1.5 rounded-lg bg-[#D9AA32] hover:bg-[#e5ba46] text-xs font-bold text-[#0B1B3A] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>Minta Penawaran</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fast Bulk Request Quote Drawer (Bottom Sheet on Mobile, Side Drawer on Desktop) */}
      {rfqModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-[#0B1B3A]/70 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Form Permintaan Penawaran"
          data-testid="rfq-request-modal"
          onClick={() => setRfqModalOpen(false)}
        >
          <div
            className="bg-white w-full h-[94dvh] rounded-t-2xl sm:h-full sm:max-w-[540px] sm:rounded-none sm:rounded-l-2xl border-t sm:border-t-0 sm:border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
              <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            {/* Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0 bg-white">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-[#0B1B3A] leading-tight tabular-nums">
                  {submittedQuote
                    ? `Permintaan Penawaran Siap (${submittedQuote.items.length} produk)`
                    : `Minta Penawaran (${selectedItemsList.length} produk)`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Semua produk yang dipilih akan dikirim dalam 1 permintaan
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRfqModalOpen(false)}
                aria-label="Tutup form permintaan penawaran"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {submittedQuote ? (
              (() => {
                const whatsappMessage = buildQuotePlainText(submittedQuote);
                const whatsappUrl = buildBulkRfqWhatsappUrl(company.phone, whatsappMessage);
                return (
                  <div className="flex-1 flex flex-col overflow-hidden">
                    <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                      {/* Success Confirmation Banner */}
                      <div
                        data-testid="rfq-success-state"
                        className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2"
                      >
                        <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                          <span>Permintaan Penawaran Siap Dikirim</span>
                        </div>
                        <p className="text-xs text-emerald-900 leading-relaxed">
                          Referensi <span className="font-mono font-bold">{submittedQuote.refCode}</span> untuk{' '}
                          <strong>{submittedQuote.items.length} produk</strong> sudah dirangkum. Lanjutkan lewat WhatsApp agar tim sales langsung memproses harga terbaik untuk{' '}
                          <strong>{submittedQuote.companyName}</strong>.
                        </p>
                      </div>

                      {/* Sender Summary */}
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 text-xs">
                        <div className="font-bold text-[#0B1B3A]">Data Pengirim</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-slate-600">
                          <div>
                            <span className="text-slate-400">Nama: </span>
                            <span className="font-semibold text-[#0B1B3A]">{submittedQuote.name}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Perusahaan: </span>
                            <span className="font-semibold text-[#0B1B3A]">{submittedQuote.companyName}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">WhatsApp: </span>
                            <span className="font-mono font-medium text-[#0B1B3A]">{submittedQuote.whatsapp}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Email: </span>
                            <span className="font-medium text-[#0B1B3A]">{submittedQuote.email}</span>
                          </div>
                        </div>
                        {submittedQuote.notes && (
                          <div className="pt-1.5 mt-1.5 border-t border-slate-100 text-slate-600">
                            <span className="text-slate-400">Catatan: </span>
                            <span className="text-[#0B1B3A]">{submittedQuote.notes}</span>
                          </div>
                        )}
                      </div>

                      {/* Submitted Products List */}
                      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#0B1B3A]">
                            Daftar Produk ({submittedQuote.items.length} item)
                          </span>
                        </div>
                        <ol className="max-h-48 overflow-y-auto space-y-1.5 list-decimal pl-4 text-slate-700">
                          {submittedQuote.items.map((it) => (
                            <li key={it.id}>
                              <span className="font-semibold text-[#0B1B3A]">{it.name}</span>
                              {it.brand ? ` · ${it.brand}` : ''}
                            </li>
                          ))}
                        </ol>
                      </div>
                    </div>

                    {/* Sticky Success Actions */}
                    <div className="p-4 sm:px-5 border-t border-slate-200 bg-slate-50 space-y-2.5 shrink-0">
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="rfq-continue-whatsapp"
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" />
                        <span>Lanjut via WhatsApp</span>
                      </a>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={async () => {
                              if (navigator.clipboard?.writeText) {
                                await navigator.clipboard.writeText(whatsappMessage);
                                toast.success('Pesan penawaran disalin ke clipboard.');
                              }
                            }}
                            className="bg-white gap-1"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>Salin Pesan</span>
                          </Button>
                          <a
                            href={selectionInquiryMailto}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0B1B3A] hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Email</span>
                          </a>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={exportingPdf}
                            onClick={() => void handleDownloadPdf('selected')}
                            className="bg-white gap-1"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </Button>
                        </div>

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setRfqModalOpen(false)}
                        >
                          Kembali ke Katalog
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <form
                onSubmit={handleSubmitQuoteRequest}
                noValidate
                className="flex-1 flex flex-col overflow-hidden"
              >
                {/* Pinned Scrollable Summary of Selected Products (Always Visible) */}
                <div
                  data-testid="rfq-selected-products-summary"
                  className="px-4 sm:px-5 py-2.5 bg-[#F8FAFC] border-b border-slate-200 space-y-2 shrink-0"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#0B1B3A] tabular-nums">
                      Total {selectedItemsList.length} produk dipilih
                    </span>
                    {selectedItemsList.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearSelection}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Hapus Semua
                      </button>
                    )}
                  </div>

                  {selectedItemsList.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-500">
                      Belum ada produk dipilih. Tutup form ini dan centang produk yang ingin ditanyakan.
                    </div>
                  ) : (
                    <ul className="max-h-[140px] sm:max-h-[176px] overflow-y-auto divide-y divide-slate-100 bg-white rounded-lg border border-slate-200">
                      {selectedItemsList.map((item) => {
                        const gallery = getItemGalleryImages(item);
                        return (
                          <li
                            key={item.id}
                            className="px-2.5 py-1.5 flex items-center gap-2.5 text-xs"
                          >
                            <div className="w-9 h-9 shrink-0 rounded-md overflow-hidden border border-slate-200 bg-slate-50">
                              <CatalogProductImage
                                src={gallery[0] || item.imageUrl}
                                alt={item.name}
                                categoryName={item.categoryName}
                                aspectClassName="aspect-square"
                                compact
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-[#0B1B3A] truncate">
                                {item.name}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {item.brand || item.categoryName}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleToggleItem(item.id)}
                              aria-label={`Hapus ${item.name} dari penawaran`}
                              className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Minimal 5-Field Sender Form */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
                  {quoteFormError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
                    >
                      {quoteFormError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="rfq-name-input"
                        className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                      >
                        Nama <span className="text-rose-600">*</span>
                      </label>
                      <Input
                        ref={nameInputRef}
                        id="rfq-name-input"
                        value={quoteName}
                        autoComplete="name"
                        onChange={(e) => {
                          setQuoteName(e.target.value);
                          if (!quoteTouched.name) handleMarkFieldTouched('name');
                          if (quoteFormError) setQuoteFormError(null);
                        }}
                        onBlur={() => handleMarkFieldTouched('name')}
                        placeholder="Contoh: Budi Santoso"
                        aria-invalid={Boolean(
                          (quoteTouched.name || quoteSubmitAttempted) && quoteErrors.name
                        )}
                        className={cn(
                          'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                          (quoteTouched.name || quoteSubmitAttempted) &&
                            quoteErrors.name &&
                            'border-rose-400 focus-visible:ring-rose-400'
                        )}
                      />
                      {(quoteTouched.name || quoteSubmitAttempted) && quoteErrors.name && (
                        <p className="mt-1 text-[11px] font-medium text-rose-600">
                          {quoteErrors.name}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="rfq-company-input"
                        className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                      >
                        Nama Perusahaan <span className="text-rose-600">*</span>
                      </label>
                      <Input
                        id="rfq-company-input"
                        value={quoteCompany}
                        autoComplete="organization"
                        onChange={(e) => {
                          setQuoteCompany(e.target.value);
                          if (!quoteTouched.companyName) handleMarkFieldTouched('companyName');
                          if (quoteFormError) setQuoteFormError(null);
                        }}
                        onBlur={() => handleMarkFieldTouched('companyName')}
                        placeholder="Contoh: PT Konstruksi Nusantara"
                        aria-invalid={Boolean(
                          (quoteTouched.companyName || quoteSubmitAttempted) &&
                            quoteErrors.companyName
                        )}
                        className={cn(
                          'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                          (quoteTouched.companyName || quoteSubmitAttempted) &&
                            quoteErrors.companyName &&
                            'border-rose-400 focus-visible:ring-rose-400'
                        )}
                      />
                      {(quoteTouched.companyName || quoteSubmitAttempted) &&
                        quoteErrors.companyName && (
                          <p className="mt-1 text-[11px] font-medium text-rose-600">
                            {quoteErrors.companyName}
                          </p>
                        )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="rfq-whatsapp-input"
                        className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                      >
                        Nomor WhatsApp <span className="text-rose-600">*</span>
                      </label>
                      <Input
                        id="rfq-whatsapp-input"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        value={quoteWhatsapp}
                        onChange={(e) => {
                          setQuoteWhatsapp(e.target.value);
                          if (!quoteTouched.whatsapp) handleMarkFieldTouched('whatsapp');
                          if (quoteFormError) setQuoteFormError(null);
                        }}
                        onBlur={() => handleMarkFieldTouched('whatsapp')}
                        placeholder="Contoh: 0812-3456-7890"
                        aria-invalid={Boolean(
                          (quoteTouched.whatsapp || quoteSubmitAttempted) &&
                            quoteErrors.whatsapp
                        )}
                        className={cn(
                          'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                          (quoteTouched.whatsapp || quoteSubmitAttempted) &&
                            quoteErrors.whatsapp &&
                            'border-rose-400 focus-visible:ring-rose-400'
                        )}
                      />
                      {(quoteTouched.whatsapp || quoteSubmitAttempted) &&
                        quoteErrors.whatsapp && (
                          <p className="mt-1 text-[11px] font-medium text-rose-600">
                            {quoteErrors.whatsapp}
                          </p>
                        )}
                    </div>

                    <div>
                      <label
                        htmlFor="rfq-email-input"
                        className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                      >
                        Email <span className="text-rose-600">*</span>
                      </label>
                      <Input
                        id="rfq-email-input"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        value={quoteEmail}
                        onChange={(e) => {
                          setQuoteEmail(e.target.value);
                          if (!quoteTouched.email) handleMarkFieldTouched('email');
                          if (quoteFormError) setQuoteFormError(null);
                        }}
                        onBlur={() => handleMarkFieldTouched('email')}
                        placeholder="Contoh: procurement@perusahaan.co.id"
                        aria-invalid={Boolean(
                          (quoteTouched.email || quoteSubmitAttempted) && quoteErrors.email
                        )}
                        className={cn(
                          'h-9 min-h-[38px] md:min-h-[38px] text-xs sm:text-sm',
                          (quoteTouched.email || quoteSubmitAttempted) &&
                            quoteErrors.email &&
                            'border-rose-400 focus-visible:ring-rose-400'
                        )}
                      />
                      {(quoteTouched.email || quoteSubmitAttempted) && quoteErrors.email && (
                        <p className="mt-1 text-[11px] font-medium text-rose-600">
                          {quoteErrors.email}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="rfq-notes-input"
                      className="block text-xs font-semibold text-[#0B1B3A] mb-1"
                    >
                      Catatan <span className="font-normal text-slate-400">(opsional)</span>
                    </label>
                    <Textarea
                      id="rfq-notes-input"
                      rows={2}
                      value={quoteNotes}
                      onChange={(e) => setQuoteNotes(e.target.value)}
                      placeholder="Contoh: Estimasi qty 50 set per item, butuh penawaran minggu ini & dikirim ke Cikarang."
                      className="min-h-[64px] text-xs sm:text-sm"
                    />
                  </div>
                </div>

                {/* Sticky Action Buttons */}
                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRfqModalOpen(false)}
                    className="w-full sm:w-auto min-h-[40px] sm:min-h-[38px] bg-white"
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    variant="gold"
                    size="sm"
                    disabled={selectedItemsList.length === 0}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] gap-1.5 font-bold"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Kirim Permintaan Penawaran</span>
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Slide-Over Selection Drawer (Quick Manage + PDF Export) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0B1B3A]/60 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Daftar Pilihan Produk E-Katalog"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="bg-white w-full max-w-md h-full flex flex-col shadow-2xl border-l border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#0B1B3A] truncate">
                  Pilihan Produk Anda ({selectedItemsList.length})
                </h2>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {selectedItemsList.length} produk dalam {selectedGroups.length} kategori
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

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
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
                      Centang beberapa produk di katalog untuk langsung meminta penawaran atau mengunduh brosur PDF pilihan.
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
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600">
                      {selectedItemsList.length} Item Terpilih
                    </span>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Hapus Pilihan
                    </button>
                  </div>

                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                    {selectedItemsList.map((item) => {
                      const meta = formatCatalogMetaLine(item, { includePrice: false });
                      return (
                        <li key={item.id} className="p-2.5 flex items-center gap-3">
                          <div className="w-12 shrink-0 rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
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
                              {[item.brand, meta].filter(Boolean).join(' · ') || item.categoryName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleItem(item.id)}
                            aria-label={`Hapus ${item.name} dari pilihan`}
                            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2">
              <Button
                type="button"
                variant="gold"
                disabled={selectedItemsList.length === 0}
                onClick={() => openRfqModal()}
                className="w-full gap-1.5"
              >
                <Send className="h-4 w-4" />
                <span>Minta Penawaran ({selectedItemsList.length})</span>
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exportingPdf || selectedItemsList.length === 0}
                  onClick={() => void handleDownloadPdf('selected')}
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
                  onClick={() => void handleDownloadPdf('all')}
                  className="bg-white gap-1.5"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>Semua PDF</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Popup Modal (Left Gallery, Right Info + Add to Selection) */}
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
        const isInSelection = selectedSet.has(detailItem.id);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[1px] p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Detail ${detailItem.name}`}
            data-testid="product-detail-modal"
            onClick={() => setDetailItem(null)}
          >
            <div
              className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
                  <span className="font-bold text-[#1B5E99] truncate">
                    {hierarchyPath.join(' › ') || detailItem.categoryName}
                  </span>
                  {detailItem.brand && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0B1B3A]">
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <Tag className="h-3 w-3 text-[#1B5E99]" />
                      {detailItem.brand}
                    </span>
                  )}
                  {detailItem.isFeatured && (
                    <span className="inline-flex items-center gap-1 font-bold text-[#B88918]">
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
                {/* Left Gallery */}
                <div className="sm:col-span-5 bg-slate-50 border-b sm:border-b-0 sm:border-r border-slate-200 p-4 space-y-2.5">
                  <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-white">
                    <CatalogProductImage
                      src={activePhotoSrc}
                      alt={detailItem.name}
                      categoryName={detailItem.categoryName}
                      aspectClassName="aspect-square"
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
                            'h-12 w-12 rounded-md overflow-hidden border shrink-0 cursor-pointer transition-all',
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

                {/* Right Product Details & Selection Actions */}
                <div className="sm:col-span-7 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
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
                          Pilihan Variasi / Tipe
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
                            Terpilih: {activeVariant.attributeType} — {activeVariant.name}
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
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={isInSelection ? 'accent' : 'gold'}
                      size="sm"
                      onClick={() => handleToggleItem(detailItem.id)}
                      className="gap-1.5"
                    >
                      {isInSelection ? (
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
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => {
                        const itemId = detailItem.id;
                        setDetailItem(null);
                        openRfqModal(itemId);
                      }}
                      className="gap-1.5"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Minta Penawaran</span>
                    </Button>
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
