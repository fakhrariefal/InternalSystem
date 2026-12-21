import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileDown,
  Mail,
  MapPin,
  PackageCheck,
  PackagePlus,
  Phone,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CatalogBrochurePreviewModal } from '../components/CatalogBrochurePreviewModal';
import { CatalogProductImage } from '../components/CatalogProductImage';
import {
  CatalogBulkRfqDrawer,
  type QuoteSubmissionRecord,
} from '../components/catalog/CatalogBulkRfqDrawer';
import { CatalogProductDetailModal } from '../components/catalog/CatalogProductDetailModal';
import { CatalogQtyStepper } from '../components/catalog/CatalogQtyStepper';
import {
  CatalogSelectionDrawer,
  type SelectedCatalogRow,
} from '../components/catalog/CatalogSelectionDrawer';
import { Button, Input, NativeSelect } from '../components/ui/primitives';
import { cn } from '../lib/utils';
import {
  buildBulkRfqCompactEmailMessage,
  buildBulkRfqEmailMessage,
  buildBulkRfqEmailSubject,
  buildBulkRfqMailtoUrl,
  buildPublicCatalogUrl,
  CATALOG_VALUE_PILLARS,
  countSelectedInCategory,
  extractPublicCatalogCompanyId,
  filterCatalogGroupsBySelectedIds,
  getCategoriesByLevel,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  getTotalSelectionUnits,
  groupCatalogByCategories,
  sanitizeCatalogQty,
  setCatalogSelectionEntryQty,
  toggleCatalogCategorySelectionEntries,
  toggleCatalogSelectionEntry,
  upsertCatalogSelectionEntry,
  validateBulkRfqForm,
  type BulkRfqFieldKey,
  type CatalogSelectionEntry,
  type CustomRfqItem,
  type PublicCatalogSnapshot,
} from '../models/catalogModel';
import type { PdfHeaderStyle } from '../models/pdfHelpers';
import type { CatalogItem, CrmLeadItem } from '../models/types';
import {
  fetchPublicCatalogSnapshot,
  submitPublicCatalogRfqLead,
} from '../services/supabaseService';
import {
  exportCatalogBrochurePdf,
  type CatalogPdfLayoutMode,
} from '../utils/catalogPdfExport';

interface PublicCatalogViewProps {
  initialSnapshot?: PublicCatalogSnapshot | null;
  isInternalPreview?: boolean;
  onExitPreview?: () => void;
  onRfqCaptured?: (record: QuoteSubmissionRecord, leadCode?: string) => void;
}

const PILLAR_ICONS = [PackageCheck, ShieldCheck, Truck] as const;
const SELECTION_STORAGE_KEY_V1 = 'domestiq_public_catalog_selection_v1';
const SELECTION_STORAGE_KEY_V2 = 'domestiq_public_catalog_selection_v2';
const CUSTOM_ITEMS_STORAGE_KEY = 'domestiq_public_catalog_custom_v1';

export function PublicCatalogView({
  initialSnapshot = null,
  isInternalPreview = false,
  onExitPreview,
  onRfqCaptured,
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

  // Selection drawer & RFQ Request modal state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rfqModalOpen, setRfqModalOpen] = useState(false);
  const [openCustomInRfq, setOpenCustomInRfq] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfPreviewMode, setPdfPreviewMode] = useState<'selected' | 'all' | null>(null);
  const [pdfLayoutMode, setPdfLayoutMode] = useState<CatalogPdfLayoutMode>('grid');
  const [pdfHeaderStyle, setPdfHeaderStyle] = useState<PdfHeaderStyle>('clean');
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

  // Client interactive selection entries (Item ID + Qty + Optional Variant)
  const [selectionEntries, setSelectionEntries] = useState<CatalogSelectionEntry[]>(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    try {
      const rawV2 = window.sessionStorage.getItem(SELECTION_STORAGE_KEY_V2);
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        if (Array.isArray(parsed)) {
          return parsed
            .filter(
              (entry): entry is CatalogSelectionEntry =>
                Boolean(entry && typeof entry.itemId === 'string')
            )
            .map((entry) => ({
              itemId: entry.itemId,
              qty: sanitizeCatalogQty(entry.qty, 1),
              ...(typeof entry.variantLabel === 'string' && entry.variantLabel.trim()
                ? { variantLabel: entry.variantLabel.trim() }
                : {}),
            }));
        }
      }
      const rawV1 = window.sessionStorage.getItem(SELECTION_STORAGE_KEY_V1);
      if (rawV1) {
        const parsed = JSON.parse(rawV1);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((id): id is string => typeof id === 'string')
            .map((itemId) => ({ itemId, qty: 1 }));
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  // Custom non-catalog RFQ items ("segala jenis barang")
  const [customItems, setCustomItems] = useState<CustomRfqItem[]>(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return [];
    try {
      const raw = window.sessionStorage.getItem(CUSTOM_ITEMS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed
            .filter(
              (it): it is CustomRfqItem =>
                Boolean(it && typeof it.id === 'string' && typeof it.name === 'string')
            )
            .map((it) => ({
              id: it.id,
              name: it.name,
              qty: sanitizeCatalogQty(it.qty, 1),
              unitLabel: typeof it.unitLabel === 'string' ? it.unitLabel : 'UNIT',
              ...(typeof it.notes === 'string' && it.notes.trim() ? { notes: it.notes.trim() } : {}),
            }))
        : [];
    } catch {
      return [];
    }
  });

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

  // Prune stale IDs no longer in published catalog
  const validItemIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const grp of allPublishedGroups) {
      for (const item of grp.items) set.add(item.id);
    }
    return set;
  }, [allPublishedGroups]);

  const activeEntries = useMemo(
    () => selectionEntries.filter((entry) => validItemIdSet.has(entry.itemId)),
    [selectionEntries, validItemIdSet]
  );

  const selectionMap = useMemo(
    () => new Map(activeEntries.map((entry) => [entry.itemId, entry])),
    [activeEntries]
  );

  const selectedSet = useMemo(
    () => new Set(activeEntries.map((entry) => entry.itemId)),
    [activeEntries]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    try {
      window.sessionStorage.setItem(SELECTION_STORAGE_KEY_V2, JSON.stringify(activeEntries));
    } catch {
      // Ignore storage restrictions
    }
  }, [activeEntries]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    try {
      window.sessionStorage.setItem(CUSTOM_ITEMS_STORAGE_KEY, JSON.stringify(customItems));
    } catch {
      // Ignore storage restrictions
    }
  }, [customItems]);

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

  const selectedRows = useMemo<SelectedCatalogRow[]>(() => {
    const ordered: SelectedCatalogRow[] = [];
    for (const grp of selectedGroups) {
      for (const item of grp.items) {
        const entry = selectionMap.get(item.id) || { itemId: item.id, qty: 1 };
        ordered.push({ item, entry });
      }
    }
    return ordered;
  }, [selectedGroups, selectionMap]);

  const totalSelectedCount = selectedRows.length + customItems.length;
  const totalSelectedUnits = useMemo(
    () =>
      getTotalSelectionUnits(
        selectedRows.map((r) => r.entry),
        customItems
      ),
    [selectedRows, customItems]
  );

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
    setSelectionEntries((prev) => toggleCatalogSelectionEntry(prev, itemId, { defaultQty: 1 }));
  };

  const handleChangeEntryQty = (itemId: string, qty: number) => {
    setSelectionEntries((prev) => setCatalogSelectionEntryQty(prev, itemId, qty));
  };

  const handleAddOrUpdateFromModal = (itemId: string, qty: number, variantLabel?: string) => {
    const already = selectedSet.has(itemId);
    setSelectionEntries((prev) =>
      upsertCatalogSelectionEntry(prev, itemId, { qty, variantLabel })
    );
    toast.success(
      already
        ? `Jumlah diperbarui menjadi ${qty} unit.`
        : `Ditambahkan (${qty} unit) ke daftar penawaran.`
    );
  };

  const handleRemoveEntry = (itemId: string) => {
    setSelectionEntries((prev) => prev.filter((e) => e.itemId !== itemId));
  };

  const handleToggleCategory = (categoryItems: CatalogItem[]) => {
    setSelectionEntries((prev) => toggleCatalogCategorySelectionEntries(prev, categoryItems));
  };

  const handleSelectFeaturedStarter = () => {
    if (featuredItems.length === 0) return;
    setSelectionEntries((prev) => {
      let next = prev;
      for (const item of featuredItems) {
        if (!next.some((e) => e.itemId === item.id)) {
          next = upsertCatalogSelectionEntry(next, item.id, { qty: 1 });
        }
      }
      return next;
    });
    toast.success(`${featuredItems.length} produk unggulan ditambahkan ke pilihan.`);
  };

  const handleAddCustomItem = (item: Omit<CustomRfqItem, 'id'>) => {
    const newItem: CustomRfqItem = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...item,
    };
    setCustomItems((prev) => [...prev, newItem]);
    toast.success(`"${item.name}" (${item.qty} ${item.unitLabel}) ditambahkan ke permintaan.`);
  };

  const handleChangeCustomQty = (customId: string, qty: number) => {
    const nextQty = sanitizeCatalogQty(qty, 1);
    setCustomItems((prev) =>
      prev.map((c) => (c.id === customId ? { ...c, qty: nextQty } : c))
    );
  };

  const handleRemoveCustomItem = (customId: string) => {
    setCustomItems((prev) => prev.filter((c) => c.id !== customId));
  };

  const handleClearSelection = () => {
    setSelectionEntries([]);
    setCustomItems([]);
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

  const openRfqModal = (options: {
    ensureItemId?: string;
    qty?: number;
    variantLabel?: string;
    openCustom?: boolean;
  } = {}) => {
    if (options.ensureItemId) {
      setSelectionEntries((prev) =>
        upsertCatalogSelectionEntry(prev, options.ensureItemId!, {
          qty: options.qty ?? selectionMap.get(options.ensureItemId!)?.qty ?? 1,
          variantLabel: options.variantLabel,
        })
      );
    }
    setQuoteTouched({});
    setQuoteSubmitAttempted(false);
    setQuoteFormError(null);
    setSubmittedQuote(null);
    setOpenCustomInRfq(Boolean(options.openCustom));
    setDrawerOpen(false);
    setRfqModalOpen(true);
  };

  const handleMarkFieldTouched = (field: BulkRfqFieldKey) => {
    const currentValue =
      field === 'name'
        ? quoteName
        : field === 'companyName'
          ? quoteCompany
          : field === 'whatsapp'
            ? quoteWhatsapp
            : quoteEmail;
    if (!currentValue.trim()) return;
    setQuoteTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const handleChangeRfqField = (field: BulkRfqFieldKey | 'notes', value: string) => {
    if (field === 'name') {
      setQuoteName(value);
      if (!quoteTouched.name) handleMarkFieldTouched('name');
    } else if (field === 'companyName') {
      setQuoteCompany(value);
      if (!quoteTouched.companyName) handleMarkFieldTouched('companyName');
    } else if (field === 'whatsapp') {
      setQuoteWhatsapp(value);
      if (!quoteTouched.whatsapp) handleMarkFieldTouched('whatsapp');
    } else if (field === 'email') {
      setQuoteEmail(value);
      if (!quoteTouched.email) handleMarkFieldTouched('email');
    } else {
      setQuoteNotes(value);
    }
    if (quoteFormError) setQuoteFormError(null);
  };

  const handleSubmitQuoteRequest = (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteSubmitAttempted(true);
    setQuoteTouched({ name: true, companyName: true, whatsapp: true, email: true });

    const cleanName = quoteName.trim();
    const cleanCompany = quoteCompany.trim();
    const cleanWhatsapp = quoteWhatsapp.trim();
    const cleanEmail = quoteEmail.trim();
    const cleanNotes = quoteNotes.trim();

    if (selectedRows.length === 0 && customItems.length === 0) {
      setQuoteFormError('Pilih minimal 1 produk atau tambahkan barang custom sebelum mengirim.');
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
        document.getElementById('rfq-name-input')?.focus();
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
      items: selectedRows.map(({ item, entry }) => ({
        id: item.id,
        name: item.name,
        brand: item.brand,
        sku: item.sku,
        unitLabel: item.unitLabel,
        qty: entry.qty,
        variantLabel: entry.variantLabel,
      })),
      customItems: [...customItems],
    };
    setSubmittedQuote(record);

    const crmItems: CrmLeadItem[] = [
      ...selectedRows.map(({ item, entry }) => ({
        id: item.id,
        productId: item.sourceProductId,
        sku: item.sku,
        name: item.name,
        brand: item.brand,
        unitLabel: item.unitLabel,
        qty: entry.qty,
        variantLabel: entry.variantLabel,
      })),
      ...customItems.map((c) => ({
        id: c.id,
        name: c.name,
        unitLabel: c.unitLabel,
        qty: c.qty,
        isCustom: true,
      })),
    ];

    void submitPublicCatalogRfqLead(
      {
        companyId:
          snapshot?.company.id && snapshot.company.id !== 'company'
            ? snapshot.company.id
            : undefined,
        refCode: record.refCode,
        companyName: cleanCompany,
        contactName: cleanName,
        phone: cleanWhatsapp,
        email: cleanEmail,
        notes: cleanNotes,
        items: crmItems,
      },
      { previewOnly: isInternalPreview }
    ).then((res) => {
      onRfqCaptured?.(record, res.leadCode);
    });

    toast.success(
      `Permintaan penawaran (${record.items.length + record.customItems.length} barang) berhasil disiapkan & diteruskan ke Inbox CRM.`
    );
  };

  const handleDownloadPdf = async (mode: 'selected' | 'all') => {
    const targetGroups = mode === 'selected' ? selectedGroups : allPublishedGroups;
    const targetCustomItems = mode === 'selected' ? customItems : [];
    if (targetGroups.length === 0 && targetCustomItems.length === 0) {
      toast.error(
        mode === 'selected'
          ? 'Pilih minimal 1 produk katalog atau tambahkan barang custom terlebih dahulu.'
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
        categories: snapshot?.categories || [],
        customItems: targetCustomItems,
        refCode: mode === 'selected' ? submittedQuote?.refCode : undefined,
        publicUrl,
        fileName,
        hidePrices: true,
        recipientName: mode === 'selected' ? cleanClient : undefined,
        customNote: mode === 'selected' ? quoteNotes.trim() : undefined,
        brochureTitle:
          mode === 'selected'
            ? 'KATALOG PRODUK PILIHAN & PERMINTAAN PENAWARAN'
            : 'KATALOG PRODUK & SOLUSI PENGADAAN B2B',
        layoutMode: pdfLayoutMode,
        headerStyle: pdfHeaderStyle,
      });
      toast.success(
        mode === 'selected'
          ? `PDF pilihan (${selectedRows.length + targetCustomItems.length} item) berhasil diunduh.`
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
    const emailItems = selectedRows.map(({ item, entry }) => ({
      name: item.name,
      brand: item.brand,
      sku: item.sku,
      unitLabel: item.unitLabel,
      qty: entry.qty,
      variantLabel: entry.variantLabel,
    }));
    const subject = buildBulkRfqEmailSubject({
      refCode: submittedQuote?.refCode,
      senderCompany: quoteCompany,
      senderName: quoteName,
      totalCount: totalSelectedCount,
    });
    const emailParams = {
      refCode: submittedQuote?.refCode,
      submittedAt: submittedQuote?.submittedAt,
      recipientCompany: company.companyName,
      catalogUrl: publicUrl,
      sender: {
        name: quoteName,
        companyName: quoteCompany,
        whatsapp: quoteWhatsapp,
        email: quoteEmail,
        notes: quoteNotes,
      },
      items: emailItems,
      customItems,
    };
    const body =
      emailItems.length + customItems.length > 4
        ? buildBulkRfqCompactEmailMessage(emailParams)
        : buildBulkRfqEmailMessage(emailParams);
    return buildBulkRfqMailtoUrl({
      toEmail: company.email || 'sales@domestiqhub.co.id',
      subject,
      body,
    });
  }, [
    company.companyName,
    company.email,
    customItems,
    publicUrl,
    quoteCompany,
    quoteEmail,
    quoteName,
    quoteNotes,
    quoteWhatsapp,
    selectedRows,
    submittedQuote?.refCode,
    submittedQuote?.submittedAt,
    totalSelectedCount,
  ]);

  const detailEntry = detailItem ? selectionMap.get(detailItem.id) : undefined;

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
          {/* Zone 1: Single-line Brand Lockup */}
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
              href="#cara-pesan"
              className="hover:text-[#0B1B3A] hover:underline whitespace-nowrap shrink-0"
            >
              Cara Pesan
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
              aria-label={`Buka daftar pilihan produk (${totalSelectedCount} item)`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Pilihan Saya ({totalSelectedCount})</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Storefront Hero: All-Kinds B2B Quotation Positioning + Direct Search & Custom RFQ */}
      <section
        id="top"
        className="bg-[#0B1B3A] text-white border-b-2 border-[#D9AA32]"
      >
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 py-4 sm:py-6 space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl min-w-0">
              <h1 className="text-lg sm:text-2xl lg:text-[28px] font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
                Satu Pintu Penawaran untuk Segala Kebutuhan Pengadaan
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Dari {totalAllItems} produk industri siap pasok hingga barang khusus di luar daftar—pilih item, tulis Qty, dan kirim satu permintaan penawaran resmi.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:w-[560px] shrink-0">
              <div className="relative flex-1 min-w-0">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari produk, brand, atau SKU..."
                  className="pl-9 pr-8 h-10 min-h-[40px] md:min-h-[40px] bg-white text-[#0B1B3A] border-0 text-xs sm:text-sm"
                  aria-label="Cari produk di katalog publik"
                />
                {searchQuery.trim() !== '' && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openRfqModal({ openCustom: true })}
                  className="flex-1 sm:flex-none h-10 px-3.5 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#e5ba46] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <PackagePlus className="h-3.5 w-3.5 shrink-0" />
                  <span>Request Barang Khusus</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleDownloadPdf(selectedRows.length > 0 ? 'selected' : 'all')
                  }
                  disabled={exportingPdf || totalAllItems === 0}
                  className="h-10 px-3 rounded-lg bg-white/12 border border-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <FileDown className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">{exportingPdf ? 'Menyusun...' : 'PDF'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Unboxed Editorial 3-Step Strip */}
          <div
            id="cara-pesan"
            className="pt-2.5 border-t border-white/12 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-[11px] sm:text-xs text-slate-300"
          >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span>
                <strong className="text-[#D9AA32] font-semibold">01. Pilih Barang</strong> — Centang dari kategori atau cari SKU
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-white/25">
                ·
              </span>
              <span>
                <strong className="text-[#D9AA32] font-semibold">02. Tulis Qty &amp; Custom</strong> — Atur jumlah tiap barang atau tambah item di luar katalog
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-white/25">
                ·
              </span>
              <span>
                <strong className="text-[#D9AA32] font-semibold">03. Kirim 1 RFQ</strong> — Terkirim rapi via Form, WhatsApp &amp; Email
              </span>
            </div>
            {featuredItems.length > 0 && totalSelectedCount === 0 && (
              <button
                type="button"
                onClick={handleSelectFeaturedStarter}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#D9AA32] hover:underline cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Pilih {featuredItems.length} Produk Unggulan</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Catalog Workspace */}
      <main
        id="katalog-produk"
        className="flex-1 mx-auto w-full max-w-[1440px] px-2.5 sm:px-6 py-3 sm:py-5 space-y-3 sm:space-y-4"
      >
        {/* Sticky Desktop Filter Toolbar (Unsticky on mobile to preserve <=15% sticky height cap) */}
        <div
          id="kategori-list"
          data-testid="catalog-filter-toolbar"
          className="bg-white border border-slate-200 rounded-xl p-2 sm:p-3 space-y-2 md:sticky md:top-2 md:z-30 shadow-xs"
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

          {/* Sub-Category, Sub-Sub, Brand, Selection Switch, & Result Count */}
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
                  Dipilih ({selectedRows.length})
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
          <div className="rounded-xl bg-white border border-slate-200 p-8 sm:p-10 text-center space-y-3">
            <h2 className="text-base font-bold text-[#0B1B3A]">
              {showOnlySelected
                ? 'Belum Ada Produk Katalog yang Dipilih'
                : 'Barang Belum Ditemukan di Katalog?'}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {showOnlySelected
                ? 'Centang kotak pilih pada kartu produk untuk memasukkannya ke satu permintaan penawaran.'
                : 'Anda tetap bisa meminta penawaran untuk barang khusus atau spesifikasi di luar katalog dalam satu form cepat.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
                Tampilkan Semua Produk
              </Button>
              {!showOnlySelected && (
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  onClick={() => openRfqModal({ openCustom: true })}
                  className="gap-1.5"
                >
                  <PackagePlus className="h-3.5 w-3.5" />
                  <span>Request Barang Khusus</span>
                </Button>
              )}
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
                  {/* Editorial Category Header */}
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/90">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h2 className="text-sm sm:text-base font-bold text-[#0B1B3A] truncate">
                        {group.indexNumber}. {group.category.name}
                      </h2>
                      <span className="text-xs text-slate-500 tabular-nums shrink-0">
                        ·{' '}
                        {catSelectedCount > 0
                          ? `${catSelectedCount}/${group.items.length} dipilih`
                          : `${group.items.length} produk`}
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

                  {/* Dense Storefront Grid: Mobile 3 cols, Tablet 4 cols, Desktop 5-6 cols */}
                  <div
                    data-testid="public-catalog-grid"
                    className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-2.5 lg:gap-3"
                  >
                    {group.items.map((item) => {
                      const entry = selectionMap.get(item.id);
                      const isSelected = Boolean(entry);
                      const gallery = getItemGalleryImages(item);
                      const metaParts = [
                        item.brand || group.category.name,
                        item.unitLabel,
                        item.variants && item.variants.length > 1
                          ? `${item.variants.length} varian`
                          : '',
                      ].filter(Boolean);

                      return (
                        <article
                          key={item.id}
                          className={cn(
                            'group relative bg-white rounded-lg border overflow-hidden flex flex-col transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm',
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
                            onClick={() => setDetailItem(item)}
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

                            {/* Clean Unboxed Card Copy: Product Name (2 lines max) + Brand · UOM */}
                            <div className="p-1.5 sm:p-2.5 flex-1 flex flex-col justify-between gap-0.5 sm:gap-1 w-full">
                              <h3 className="text-[11px] sm:text-xs font-semibold text-[#0B1B3A] group-hover:text-[#1B5E99] leading-tight sm:leading-snug line-clamp-2">
                                {item.name}
                              </h3>
                              <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                                {metaParts.join(' · ')}
                              </div>
                            </div>
                          </button>

                          {/* Inline Compact Qty Stepper Strip when Selected */}
                          {isSelected && entry && (
                            <div
                              className="px-1.5 sm:px-2.5 pb-1.5 sm:pb-2 pt-1 border-t border-[#1B5E99]/15 bg-[#EFF5FB]/60 flex items-center justify-center sm:justify-between gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="hidden sm:inline text-[10px] font-semibold text-[#154C7E]">
                                Qty
                              </span>
                              <CatalogQtyStepper
                                qty={entry.qty}
                                unitLabel={item.unitLabel}
                                itemName={item.name}
                                onChangeQty={(nextQty) => handleChangeEntryQty(item.id, nextQty)}
                                compact
                              />
                            </div>
                          )}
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
          totalSelectedCount > 0 && 'pb-20'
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
                  void handleDownloadPdf(selectedRows.length > 0 ? 'selected' : 'all')
                }
                className="gap-1.5"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {exportingPdf
                    ? 'Menyusun PDF...'
                    : selectedRows.length > 0
                      ? `Unduh PDF (${selectedRows.length})`
                      : 'Unduh Semua PDF'}
                </span>
              </Button>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              © {new Date().getFullYear()} {company.companyName}. Seluruh hak cipta dilindungi.
            </span>
            <span>E-Katalog Publik Terintegrasi</span>
          </div>
        </div>
      </footer>

      {/* Floating Multi-Select Bar (Compact <= 56px, shows count + total Qty) */}
      {totalSelectedCount > 0 && !drawerOpen && !rfqModalOpen && (
        <div
          data-testid="public-catalog-floating-bar"
          role="region"
          aria-label="Bar produk terpilih untuk minta penawaran"
          className="fixed bottom-3 inset-x-2.5 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:min-w-[520px] sm:max-w-[94vw] z-40"
        >
          <div className="bg-[#0B1B3A] text-white border border-[#D9AA32]/75 rounded-xl shadow-2xl px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink">
              <span className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg bg-[#D9AA32] text-[#0B1B3A] text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                {totalSelectedCount}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white whitespace-nowrap tabular-nums">
                  <span className="sm:hidden">
                    {totalSelectedCount} Item · {totalSelectedUnits} Qty
                  </span>
                  <span className="hidden sm:inline">
                    {totalSelectedCount} Produk Dipilih · Total {totalSelectedUnits} Unit
                  </span>
                </div>
                <div className="text-[11px] text-slate-300 hidden sm:block truncate">
                  Atur Qty langsung atau kirim semua dalam 1 permintaan penawaran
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

      {/* Modular Modals & Drawers */}
      <CatalogBulkRfqDrawer
        open={rfqModalOpen}
        openCustomComposerInitially={openCustomInRfq}
        recipientCompanyName={company.companyName}
        recipientPhone={company.phone}
        recipientEmail={company.email}
        catalogUrl={publicUrl}
        selectedRows={selectedRows}
        customItems={customItems}
        quoteName={quoteName}
        quoteCompany={quoteCompany}
        quoteWhatsapp={quoteWhatsapp}
        quoteEmail={quoteEmail}
        quoteNotes={quoteNotes}
        quoteTouched={quoteTouched}
        quoteSubmitAttempted={quoteSubmitAttempted}
        quoteErrors={quoteErrors}
        quoteFormError={quoteFormError}
        submittedQuote={submittedQuote}
        exportingPdf={exportingPdf}
        selectionInquiryMailto={selectionInquiryMailto}
        onClose={() => setRfqModalOpen(false)}
        onChangeField={handleChangeRfqField}
        onBlurField={handleMarkFieldTouched}
        onChangeItemQty={handleChangeEntryQty}
        onRemoveItem={handleRemoveEntry}
        onAddCustomItem={handleAddCustomItem}
        onChangeCustomQty={handleChangeCustomQty}
        onRemoveCustomItem={handleRemoveCustomItem}
        onClearAll={handleClearSelection}
        onSubmit={handleSubmitQuoteRequest}
        onDownloadSelectedPdf={() => void handleDownloadPdf('selected')}
      />

      <CatalogSelectionDrawer
        open={drawerOpen}
        selectedRows={selectedRows}
        customItems={customItems}
        selectedCategoryCount={selectedGroups.length}
        featuredCount={featuredItems.length}
        totalAllItems={totalAllItems}
        exportingPdf={exportingPdf}
        onClose={() => setDrawerOpen(false)}
        onSelectFeaturedStarter={handleSelectFeaturedStarter}
        onClearSelection={handleClearSelection}
        onChangeQty={handleChangeEntryQty}
        onRemoveItem={handleRemoveEntry}
        onChangeCustomQty={handleChangeCustomQty}
        onRemoveCustomItem={handleRemoveCustomItem}
        onOpenRfqModal={(focusCustom) => openRfqModal({ openCustom: focusCustom })}
        onDownloadPdf={(mode) => void handleDownloadPdf(mode)}
        onPreviewPdf={(mode) => {
          setDrawerOpen(false);
          setPdfPreviewMode(mode);
        }}
        pdfLayoutMode={pdfLayoutMode}
        onChangePdfLayoutMode={setPdfLayoutMode}
        pdfHeaderStyle={pdfHeaderStyle}
        onChangePdfHeaderStyle={setPdfHeaderStyle}
      />

      <CatalogBrochurePreviewModal
        open={pdfPreviewMode !== null}
        onClose={() => setPdfPreviewMode(null)}
        company={company}
        groups={pdfPreviewMode === 'selected' ? selectedGroups : allPublishedGroups}
        categories={snapshot?.categories || []}
        customItems={pdfPreviewMode === 'selected' ? customItems : []}
        recipientName={
          pdfPreviewMode === 'selected' ? quoteCompany.trim() || quoteName.trim() : undefined
        }
        publicUrl={publicUrl}
        exporting={exportingPdf}
        layoutMode={pdfLayoutMode}
        onChangeLayoutMode={setPdfLayoutMode}
        headerStyle={pdfHeaderStyle}
        onChangeHeaderStyle={setPdfHeaderStyle}
        onExportPdf={() => void handleDownloadPdf(pdfPreviewMode || 'all')}
      />

      <CatalogProductDetailModal
        item={detailItem}
        categories={snapshot?.categories || []}
        isInSelection={Boolean(detailEntry)}
        selectedQty={detailEntry?.qty ?? 1}
        selectedVariantLabel={detailEntry?.variantLabel}
        onClose={() => setDetailItem(null)}
        onAddOrUpdateSelection={handleAddOrUpdateFromModal}
        onRemoveFromSelection={handleRemoveEntry}
        onRequestQuoteNow={(itemId, qty, variantLabel) =>
          openRfqModal({ ensureItemId: itemId, qty, variantLabel })
        }
      />
    </div>
  );
}
