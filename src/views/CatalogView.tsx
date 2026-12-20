import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CatalogBrochurePreviewModal } from '../components/CatalogBrochurePreviewModal';
import { CatalogProductImage } from '../components/CatalogProductImage';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  NativeSelect,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { cn } from '../lib/utils';
import {
  buildPublicCatalogUrl,
  buildPublicCompanyProfile,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getAvailableMasterProductsForCatalog,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  groupCatalogByCategories,
  isCatalogItemOutOfSyncWithProduct,
} from '../models/catalogModel';
import type { PdfHeaderStyle } from '../models/pdfHelpers';
import { hasPermission } from '../models/rbac';
import { richHtmlToPlainText, sanitizeRichHtml } from '../models/richTextSanitizer';
import type { CatalogItem, Product } from '../models/types';
import {
  exportCatalogBrochurePdf,
  type CatalogPdfLayoutMode,
} from '../utils/catalogPdfExport';

interface CatalogViewProps {
  erp: ErpController;
  onOpenPublicPreview: () => void;
  onOpenMasterData?: () => void;
}

export function CatalogView({
  erp,
  onOpenPublicPreview,
  onOpenMasterData,
}: CatalogViewProps) {
  const { state, currentUser, authMode, activeCompanyId } = {
    ...erp,
    activeCompanyId: erp.currentUser?.companyId || erp.state.settings.id || '',
  };
  const canWrite = hasPermission(currentUser?.role, 'catalog:write');

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [selectedBrandFilter, setSelectedBrandFilter] = useState<string>('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [brochurePreviewOpen, setBrochurePreviewOpen] = useState(false);
  const [pdfLayoutMode, setPdfLayoutMode] = useState<CatalogPdfLayoutMode>('grid');
  const [pdfHeaderStyle, setPdfHeaderStyle] = useState<PdfHeaderStyle>('clean');
  const [syncingAll, setSyncingAll] = useState(false);

  // Master Data Product Picker modal state
  const [pickerModalOpen, setPickerModalOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerCategoryId, setPickerCategoryId] = useState<string>('ALL');
  const [pickerOnlyAvailable, setPickerOnlyAvailable] = useState(true);
  const [pickerSelectedIds, setPickerSelectedIds] = useState<string[]>([]);
  const [pickerPublishImmediately, setPickerPublishImmediately] = useState(true);
  const [pickerMarkFeatured, setPickerMarkFeatured] = useState(false);
  const [addingFromMaster, setAddingFromMaster] = useState(false);

  // Read-only Detail Preview Modal
  const [previewItem, setPreviewItem] = useState<CatalogItem | null>(null);
  const [previewPhotoIdx, setPreviewPhotoIdx] = useState(0);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const l1Categories = useMemo(
    () => getCategoriesByLevel(state.catalogCategories, 1),
    [state.catalogCategories]
  );

  const effectiveBrands = useMemo(
    () =>
      getEffectiveCatalogBrands(
        state.settings.catalogBrands,
        state.catalogItems,
        state.products
      ),
    [state.catalogItems, state.products, state.settings.catalogBrands]
  );

  const masterProductEntries = useMemo(
    () => getAvailableMasterProductsForCatalog(state.products, state.catalogItems),
    [state.catalogItems, state.products]
  );

  const availableToAddCount = useMemo(
    () => masterProductEntries.filter((e) => !e.linkedCatalogItem).length,
    [masterProductEntries]
  );

  const productByCatalogItemId = useMemo(() => {
    const map = new Map<string, Product>();
    for (const item of state.catalogItems) {
      const prod =
        (item.sourceProductId
          ? state.products.find((p) => p.id === item.sourceProductId)
          : undefined) ||
        ((item.sku || '').trim()
          ? state.products.find(
              (p) => (p.sku || '').trim().toLowerCase() === (item.sku || '').trim().toLowerCase()
            )
          : undefined);
      if (prod) map.set(item.id, prod);
    }
    return map;
  }, [state.catalogItems, state.products]);

  const outOfSyncItemIds = useMemo(() => {
    const ids: string[] = [];
    for (const item of state.catalogItems) {
      const linked = productByCatalogItemId.get(item.id);
      if (linked && isCatalogItemOutOfSyncWithProduct(item, linked, state.catalogCategories)) {
        ids.push(item.id);
      }
    }
    return ids;
  }, [productByCatalogItemId, state.catalogCategories, state.catalogItems]);

  const outOfSyncSet = useMemo(() => new Set(outOfSyncItemIds), [outOfSyncItemIds]);

  const publicUrl = useMemo(() => {
    if (typeof window === 'undefined') return '?catalog=1';
    return buildPublicCatalogUrl(
      window.location.href,
      authMode === 'supabase' ? activeCompanyId : undefined
    );
  }, [activeCompanyId, authMode]);

  const companyProfile = useMemo(
    () => buildPublicCompanyProfile(state.settings),
    [state.settings]
  );

  const publishedGroups = useMemo(
    () =>
      groupCatalogByCategories(state.catalogCategories, state.catalogItems, {
        onlyPublished: true,
        onlyActiveCategories: true,
      }),
    [state.catalogCategories, state.catalogItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const bFilter = selectedBrandFilter.trim().toLowerCase();
    return [...state.catalogItems]
      .filter((item) => {
        if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) {
          return false;
        }
        if (selectedBrandFilter !== 'ALL' && (item.brand || '').trim().toLowerCase() !== bFilter) {
          return false;
        }
        if (visibilityFilter === 'PUBLISHED' && !item.published) return false;
        if (visibilityFilter === 'DRAFT' && item.published) return false;
        if (q) {
          const plainDesc =
            (item.descriptionHtml ? richHtmlToPlainText(item.descriptionHtml) : '') ||
            item.description;
          const variantsHay = (item.variants || [])
            .map((v) => `${v.attributeType} ${v.name} ${v.sku || ''}`)
            .join(' ');
          const hay =
            `${item.name} ${item.sku || ''} ${item.brand || ''} ${plainDesc} ${item.highlights || ''} ${item.categoryName} ${item.subCategoryName || ''} ${item.subSubCategoryName || ''} ${variantsHay}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
      });
  }, [searchQuery, selectedBrandFilter, selectedCategoryId, state.catalogItems, visibilityFilter]);

  const filteredPickerEntries = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return masterProductEntries.filter(({ product, linkedCatalogItem }) => {
      if (pickerOnlyAvailable && linkedCatalogItem) return false;
      if (pickerCategoryId !== 'ALL' && product.catalogCategoryId !== pickerCategoryId) {
        return false;
      }
      if (q) {
        const hay = `${product.name} ${product.sku} ${product.brand || ''} ${product.categoryName || ''} ${product.subCategoryName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [masterProductEntries, pickerCategoryId, pickerOnlyAvailable, pickerSearch]);

  const selectableFilteredIds = useMemo(
    () =>
      filteredPickerEntries
        .filter((e) => !e.linkedCatalogItem)
        .map((e) => e.product.id),
    [filteredPickerEntries]
  );

  const publishedCount = useMemo(
    () => state.catalogItems.filter((i) => i.published).length,
    [state.catalogItems]
  );

  const handleCopyPublicLink = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(publicUrl);
        setCopiedLink(true);
        toast.success('Link E-Katalog publik berhasil disalin ke clipboard.');
        window.setTimeout(() => setCopiedLink(false), 2500);
      } else {
        toast.info(`Salin tautan publik: ${publicUrl}`);
      }
    } catch {
      toast.info(`Salin tautan publik: ${publicUrl}`);
    }
  };

  const handleExportPdf = async (scope: 'all' | 'filtered' = 'all') => {
    const exportGroups =
      scope === 'filtered' && selectedCategoryId !== 'ALL'
        ? groupCatalogByCategories(state.catalogCategories, state.catalogItems, {
            onlyPublished: true,
            onlyActiveCategories: true,
            categoryId: selectedCategoryId,
            brand: selectedBrandFilter,
          })
        : publishedGroups;

    if (exportGroups.length === 0) {
      toast.error('Belum ada produk berstatus Tayang Publik untuk diekspor ke PDF.');
      return;
    }

    setExportingPdf(true);
    try {
      await exportCatalogBrochurePdf({
        company: companyProfile,
        groups: exportGroups,
        categories: state.catalogCategories,
        publicUrl,
        hidePrices: true,
        layoutMode: pdfLayoutMode,
        headerStyle: pdfHeaderStyle,
      });
      toast.success('Brosur E-Katalog PDF PT Domestiq Hub Indonesia berhasil diunduh.');
    } catch (err) {
      toast.error(
        `Gagal mengekspor PDF brosur: ${err instanceof Error ? err.message : 'Kesalahan render'}`
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const openPickerModal = () => {
    setPickerSearch('');
    setPickerCategoryId('ALL');
    setPickerOnlyAvailable(availableToAddCount > 0);
    setPickerSelectedIds([]);
    setPickerPublishImmediately(true);
    setPickerMarkFeatured(false);
    setPickerModalOpen(true);
  };

  const handleTogglePickerId = (productId: string) => {
    setPickerSelectedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const handleSelectAllFiltered = () => {
    if (selectableFilteredIds.length === 0) return;
    setPickerSelectedIds((prev) => Array.from(new Set([...prev, ...selectableFilteredIds])));
  };

  const handleSubmitPicker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pickerSelectedIds.length === 0) {
      toast.error('Pilih minimal 1 produk dari Master Data terlebih dahulu.');
      return;
    }
    setAddingFromMaster(true);
    try {
      const addedCount = await erp.addMasterProductsToCatalog(pickerSelectedIds, {
        published: pickerPublishImmediately,
        isFeatured: pickerMarkFeatured,
      });
      if (addedCount > 0) {
        setPickerModalOpen(false);
        setPickerSelectedIds([]);
      }
    } finally {
      setAddingFromMaster(false);
    }
  };

  const handleSyncAllFromMaster = async () => {
    setSyncingAll(true);
    try {
      await erp.syncCatalogItemsFromMasterData();
    } finally {
      setSyncingAll(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const ok = await erp.deleteCatalogItem(deleteTarget.id);
      if (ok) {
        setDeleteTarget(null);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1B5E99] dark:text-sky-400">
                <BookOpen className="h-3.5 w-3.5" />
                <span>E-Katalog Korporat · {companyProfile.companyName}</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-[#0B1B3A] dark:text-slate-100">
                Kurasi Produk E-Katalog &amp; Brosur PDF
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                Tersinkronisasi langsung dengan Master Data ({state.products.filter((p) => p.active).length} produk aktif) ·{' '}
                {state.catalogItems.length} Produk di E-Katalog ({publishedCount} Tayang Publik &amp; PDF)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                value={pdfLayoutMode}
                onChange={(e) => setPdfLayoutMode(e.target.value as CatalogPdfLayoutMode)}
                aria-label="Pilih mode tata letak PDF brosur"
                className="w-auto min-w-[145px] h-9 min-h-[36px] md:min-h-[36px] text-xs font-semibold bg-white dark:bg-[#111827]"
              >
                <option value="grid">Mode: Brosur Grid</option>
                <option value="spec_sheet">Mode: Spec Sheet Teknis</option>
              </NativeSelect>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBrochurePreviewOpen(true)}
                className="gap-1.5"
              >
                <FileText className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                Pratinjau Brosur
              </Button>
              <Button
                type="button"
                variant="gold"
                size="sm"
                disabled={exportingPdf || publishedCount === 0}
                onClick={() => void handleExportPdf('all')}
                className="gap-1.5"
              >
                <Download className="h-4 w-4" />
                {exportingPdf ? 'Menyusun PDF...' : 'Export PDF Brosur'}
              </Button>
              {onOpenMasterData && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenMasterData}
                  className="gap-1.5"
                >
                  <ArrowUpRight className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  Kelola di Master Data
                </Button>
              )}
              {canWrite && (
                <Button
                  type="button"
                  size="sm"
                  onClick={openPickerModal}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  Pilih Produk dari Master Data
                </Button>
              )}
            </div>
          </div>

          {/* Public Shareable Link Bar */}
          <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-[#F4F7FB] dark:bg-white/[0.04] px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#0B1B3A] text-[#D9AA32] flex items-center justify-center shrink-0">
                <Link2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                  Link Katalog Publik (Akses Klien Tanpa Login ERP &amp; Tanpa Harga)
                </div>
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                  {publicUrl}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyPublicLink()}
                className="gap-1.5 bg-white dark:bg-[#111827]"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedLink ? 'Tersalin' : 'Salin Link Publik'}
              </Button>
              <Button
                type="button"
                variant="accent"
                size="sm"
                onClick={onOpenPublicPreview}
                className="gap-1.5"
              >
                <Eye className="h-3.5 w-3.5" />
                Lihat Halaman Publik
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Master Data Out-of-Sync Banner */}
      {canWrite && outOfSyncItemIds.length > 0 && (
        <div className="rounded-xl border border-[#1B5E99]/30 dark:border-sky-400/35 bg-[#EFF5FB] dark:bg-sky-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100">
              {outOfSyncItemIds.length} produk E-Katalog memiliki pembaruan terbaru dari Master Data
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Perubahan foto, kategori L1–L3, deskripsi, atau variasi di Master Data siap disinkronkan.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={syncingAll}
            onClick={() => void handleSyncAllFromMaster()}
            className="gap-1.5 shrink-0"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', syncingAll && 'animate-spin')} />
            {syncingAll ? 'Menyinkronkan...' : 'Sinkronkan Semua'}
          </Button>
        </div>
      )}

      {/* Filter & Category Tabs */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama barang, brand, kategori, SKU, variasi, atau deskripsi..."
              className="pl-9 bg-white dark:bg-[#111827]"
              aria-label="Cari produk E-Katalog"
            />
          </div>
          {effectiveBrands.length > 0 && (
            <div className="w-full sm:w-48">
              <NativeSelect
                value={selectedBrandFilter}
                onChange={(e) => setSelectedBrandFilter(e.target.value)}
                aria-label="Filter Brand"
                className="bg-white dark:bg-[#111827]"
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
          <div className="w-full sm:w-48">
            <NativeSelect
              value={visibilityFilter}
              onChange={(e) =>
                setVisibilityFilter(e.target.value as 'ALL' | 'PUBLISHED' | 'DRAFT')
              }
              aria-label="Filter status tayang"
              className="bg-white dark:bg-[#111827]"
            >
              <option value="ALL">Semua Status ({state.catalogItems.length})</option>
              <option value="PUBLISHED">Tayang Publik ({publishedCount})</option>
              <option value="DRAFT">
                Draft Internal ({state.catalogItems.length - publishedCount})
              </option>
            </NativeSelect>
          </div>
        </div>

        {/* Category Strip (L1 Categories) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategoryId('ALL')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors cursor-pointer',
              selectedCategoryId === 'ALL'
                ? 'bg-[#0B1B3A] dark:bg-sky-500 text-white border-[#0B1B3A] dark:border-sky-500'
                : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-white/[0.05]'
            )}
          >
            Semua Kategori ({state.catalogItems.length})
          </button>
          {l1Categories.map((cat) => {
            const count = state.catalogItems.filter((i) => i.categoryId === cat.id).length;
            const activeTab = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer',
                  activeTab
                    ? 'bg-[#1B5E99] text-white border-[#1B5E99]'
                    : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-white/[0.05]',
                  !cat.active && 'opacity-65'
                )}
              >
                {cat.name} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Product Cards Grid */}
      {filteredItems.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <div className="mx-auto h-12 w-12 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400 flex items-center justify-center">
              <BookOpen className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0B1B3A] dark:text-slate-100">
                Belum Ada Produk pada E-Katalog
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Produk E-Katalog diambil langsung dari Master Data sehingga tidak perlu input ulang. Pilih produk yang sudah Anda input di Master Data untuk ditayangkan.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canWrite && (
                <Button type="button" size="sm" onClick={openPickerModal} className="gap-1.5">
                  <Plus className="h-4 w-4" />
                  Pilih Produk dari Master Data
                </Button>
              )}
              {onOpenMasterData && (
                <Button type="button" variant="outline" size="sm" onClick={onOpenMasterData} className="gap-1.5">
                  <ArrowUpRight className="h-4 w-4" />
                  Input Produk di Master Data
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div
          data-testid="internal-catalog-grid"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3.5"
        >
          {filteredItems.map((item) => {
            const hierarchyPath = getCategoryPathLabels(
              state.catalogCategories,
              item.categoryId,
              item.subCategoryId,
              item.subSubCategoryId,
              {
                categoryName: item.categoryName,
                subCategoryName: item.subCategoryName,
                subSubCategoryName: item.subSubCategoryName,
              }
            );
            const gallery = getItemGalleryImages(item);
            const plainDesc =
              (item.descriptionHtml ? richHtmlToPlainText(item.descriptionHtml) : '') ||
              item.description;
            const varSummary = formatVariantsSummary(item.variants);
            const metaLine = formatCatalogMetaLine(item, { includePrice: false });
            const isOutOfSync = outOfSyncSet.has(item.id);

            return (
              <article
                key={item.id}
                className="group bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-white/[0.08] overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-300"
              >
                <button
                  type="button"
                  onClick={() => {
                    setPreviewItem(item);
                    setPreviewPhotoIdx(0);
                  }}
                  aria-label={`Lihat pratinjau ${item.name}`}
                  className="text-left flex-1 flex flex-col cursor-pointer"
                >
                  <div className="relative w-full border-b border-slate-100 dark:border-white/[0.06] bg-[#F8FAFC] dark:bg-white/[0.03]">
                    <CatalogProductImage
                      src={gallery[0] || item.imageUrl}
                      alt={item.name}
                      categoryName={item.categoryName}
                      aspectClassName="aspect-square"
                      compact
                    />
                    {item.isFeatured && (
                      <span className="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 inline-flex items-center gap-0.5 rounded bg-[#0B1B3A]/90 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold tracking-wider uppercase text-[#D9AA32]">
                        <Sparkles className="h-2.5 w-2.5" />
                        <span>Unggulan</span>
                      </span>
                    )}
                    {gallery.length > 1 && (
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-[#0B1B3A]/85 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-semibold text-white tabular-nums">
                        +{gallery.length - 1}
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-1.5 w-full">
                    <div className="space-y-1">
                      <div className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99] dark:text-sky-400 truncate">
                        {hierarchyPath.join(' › ') || item.categoryName}
                        {item.brand ? ` · ${item.brand}` : ''}
                      </div>
                      <h3 className="text-xs sm:text-sm font-bold text-[#0B1B3A] dark:text-slate-100 group-hover:text-[#1B5E99] leading-snug line-clamp-2">
                        {item.name}
                      </h3>
                      <p className="hidden sm:line-clamp-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {plainDesc}
                      </p>
                      {varSummary && (
                        <p className="hidden sm:line-clamp-1 text-[11px] font-medium text-[#1B5E99] dark:text-sky-400">
                          Varian: {varSummary}
                        </p>
                      )}
                      {item.highlights && (
                        <p className="hidden sm:line-clamp-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {item.highlights}
                        </p>
                      )}
                    </div>
                  </div>
                </button>

                <div className="px-2.5 sm:px-3.5 pb-2.5 sm:pb-3 pt-2 border-t border-slate-100 dark:border-white/[0.06] space-y-1.5 sm:space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="text-[10px] sm:text-[11px] font-mono font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                      {metaLine || 'Standar Supply B2B'}
                    </div>
                    {isOutOfSync && canWrite && (
                      <button
                        type="button"
                        onClick={() => void erp.syncCatalogItemsFromMasterData([item.id])}
                        className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer shrink-0"
                        title="Sinkronkan ulang dari Master Data"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Sync</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1">
                    {canWrite ? (
                      <button
                        type="button"
                        onClick={() => void erp.toggleCatalogItemPublished(item.id, !item.published)}
                        className={cn(
                          'inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer min-w-0',
                          item.published ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                        )}
                        title={
                          item.published
                            ? 'Klik untuk sembunyikan sebagai Draft'
                            : 'Klik untuk tayangkan di Publik & PDF'
                        }
                      >
                        {item.published ? (
                          <Eye className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="sm:hidden truncate">
                          {item.published ? 'Tayang' : 'Draft'}
                        </span>
                        <span className="hidden sm:inline truncate">
                          {item.published ? 'Tayang Publik' : 'Draft Internal'}
                        </span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {item.published ? 'Tayang' : 'Draft'}
                      </span>
                    )}

                    <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => void erp.toggleCatalogItemFeatured(item.id, !item.isFeatured)}
                          aria-label={
                            item.isFeatured
                              ? `Hapus unggulan ${item.name}`
                              : `Tandai unggulan ${item.name}`
                          }
                          title={item.isFeatured ? 'Hapus dari Unggulan' : 'Tandai Unggulan'}
                          className={cn(
                            'inline-flex items-center justify-center p-1 sm:p-1.5 rounded cursor-pointer',
                            item.isFeatured
                              ? 'text-[#B88918] dark:text-amber-300 bg-[#FFFBEB] dark:bg-amber-500/15'
                              : 'text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-[#B88918] dark:hover:text-amber-300'
                          )}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewItem(item);
                          setPreviewPhotoIdx(0);
                        }}
                        className="hidden sm:inline-flex items-center px-2 py-1 rounded text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-[#0B1B3A] dark:hover:text-white cursor-pointer"
                        aria-label={`Detail ${item.name}`}
                      >
                        Detail
                      </button>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ id: item.id, label: item.name })}
                          className="inline-flex items-center justify-center p-1 sm:p-1.5 rounded text-slate-400 dark:text-slate-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                          aria-label={`Hapus ${item.name} dari E-Katalog`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MASTER DATA PRODUCT PICKER MODAL                                      */}
      {/* ===================================================================== */}
      {pickerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/65 backdrop-blur-[1px] p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Pilih Produk dari Master Data"
        >
          <div className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-white/[0.08] shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#0B1B3A] dark:text-slate-100">
                  Pilih Produk dari Master Data
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Foto, hierarki kategori L1–L3, brand, deskripsi, dan variasi otomatis diambil dari Master Data (tanpa menampilkan harga).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerModalOpen(false)}
                aria-label="Tutup pemilih produk"
                className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitPicker} className="flex-1 flex flex-col min-h-0">
              {/* Filter Bar */}
              <div className="px-5 py-3 bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] space-y-2.5 shrink-0">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Cari SKU, nama barang, brand, atau kategori..."
                      className="pl-8 bg-white dark:bg-[#111827] text-xs h-9"
                      aria-label="Cari produk Master Data"
                    />
                  </div>
                  <div className="sm:w-52">
                    <NativeSelect
                      value={pickerCategoryId}
                      onChange={(e) => setPickerCategoryId(e.target.value)}
                      className="bg-white dark:bg-[#111827] text-xs h-9"
                      aria-label="Filter kategori Master Data"
                    >
                      <option value="ALL">Semua Kategori ({l1Categories.length})</option>
                      {l1Categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pickerOnlyAvailable}
                      onChange={(e) => setPickerOnlyAvailable(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 dark:border-white/[0.14] text-[#1B5E99] dark:text-sky-400"
                    />
                    <span>Hanya tampilkan yang belum ada di E-Katalog ({availableToAddCount})</span>
                  </label>
                  <div className="flex items-center gap-3">
                    {selectableFilteredIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        className="font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        Pilih Semua Tersedia ({selectableFilteredIds.length})
                      </button>
                    )}
                    {pickerSelectedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPickerSelectedIds([])}
                        className="font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        Reset ({pickerSelectedIds.length})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Scrollable Master Product List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {masterProductEntries.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                      Belum ada produk aktif di Master Data.
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      Silakan input produk terlebih dahulu melalui menu Master Data, lalu kembali ke sini untuk menayangkannya ke E-Katalog.
                    </p>
                    {onOpenMasterData && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setPickerModalOpen(false);
                          onOpenMasterData();
                        }}
                      >
                        Buka Master Data untuk Input Produk
                      </Button>
                    )}
                  </div>
                ) : filteredPickerEntries.length === 0 ? (
                  <div className="py-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                    <p>
                      {pickerOnlyAvailable && availableToAddCount === 0
                        ? 'Seluruh produk aktif di Master Data sudah masuk ke E-Katalog.'
                        : 'Tidak ada produk Master Data yang cocok dengan filter pencarian.'}
                    </p>
                    {pickerOnlyAvailable && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPickerOnlyAvailable(false)}
                      >
                        Tampilkan Semua Produk Master Data
                      </Button>
                    )}
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-white/[0.08] border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-hidden">
                    {filteredPickerEntries.map(({ product, linkedCatalogItem }) => {
                      const isAdded = Boolean(linkedCatalogItem);
                      const isChecked = pickerSelectedIds.includes(product.id);
                      const hierarchyPath = getCategoryPathLabels(
                        state.catalogCategories,
                        product.catalogCategoryId,
                        product.subCategoryId,
                        product.subSubCategoryId,
                        {
                          categoryName: product.categoryName,
                          subCategoryName: product.subCategoryName,
                          subSubCategoryName: product.subSubCategoryName,
                        }
                      );
                      const gallery = getItemGalleryImages({
                        imageUrl: product.imageUrl,
                        galleryImages: product.galleryImages,
                      });
                      const varCount = product.variants?.length || 0;

                      return (
                        <li
                          key={product.id}
                          className={cn(
                            'p-3 flex items-center gap-3 transition-colors',
                            isAdded
                              ? 'bg-slate-50 dark:bg-white/[0.03] opacity-75'
                              : isChecked
                                ? 'bg-[#EFF5FB] dark:bg-sky-500/10'
                                : 'bg-white dark:bg-[#111827] hover:bg-slate-50/70 dark:hover:bg-white/[0.04]'
                          )}
                        >
                          <input
                            id={`pick-prod-${product.id}`}
                            type="checkbox"
                            disabled={isAdded}
                            checked={isChecked}
                            onChange={() => handleTogglePickerId(product.id)}
                            aria-label={`Pilih ${product.name}`}
                            className="h-4 w-4 rounded border-slate-300 dark:border-white/[0.14] text-[#1B5E99] dark:text-sky-400 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                          />
                          <div className="w-16 shrink-0 rounded-lg overflow-hidden border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03]">
                            <CatalogProductImage
                              src={gallery[0] || product.imageUrl}
                              alt={product.name}
                              categoryName={hierarchyPath[0] || product.categoryName}
                              aspectClassName="aspect-[4/3]"
                            />
                          </div>
                          <label
                            htmlFor={`pick-prod-${product.id}`}
                            className={cn(
                              'flex-1 min-w-0',
                              !isAdded && 'cursor-pointer'
                            )}
                          >
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99] dark:text-sky-400 truncate">
                              {hierarchyPath.join(' › ') || product.categoryName || 'Umum'}
                              {product.brand ? ` · ${product.brand}` : ''}
                            </div>
                            <div className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100 truncate mt-0.5">
                              {product.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {product.sku} · {product.uomCode}
                              {gallery.length > 0 ? ` · ${gallery.length} foto` : ''}
                              {varCount > 0 ? ` · ${varCount} varian` : ''}
                            </div>
                          </label>
                          {isAdded && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/25 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                              <Check className="h-3 w-3" />
                              Sudah di E-Katalog
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Footer Options & Actions */}
              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pickerPublishImmediately}
                      onChange={(e) => setPickerPublishImmediately(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 dark:border-white/[0.14] text-[#1B5E99] dark:text-sky-400"
                    />
                    <span>Langsung Tayangkan Publik &amp; PDF</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pickerMarkFeatured}
                      onChange={(e) => setPickerMarkFeatured(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 dark:border-white/[0.14] text-[#D9AA32]"
                    />
                    <span>Tandai Produk Unggulan</span>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPickerModalOpen(false)}
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    disabled={addingFromMaster || pickerSelectedIds.length === 0}
                  >
                    {addingFromMaster
                      ? 'Menambahkan...'
                      : `Tambahkan (${pickerSelectedIds.length}) ke E-Katalog`}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* READ-ONLY DETAIL PREVIEW MODAL (NO PRICES, MASTER SHORTCUT)           */}
      {/* ===================================================================== */}
      {previewItem && (() => {
        const gallery = getItemGalleryImages(previewItem);
        const safeIdx = previewPhotoIdx < gallery.length ? previewPhotoIdx : 0;
        const activePhotoSrc = gallery[safeIdx] || previewItem.imageUrl;
        const hierarchyPath = getCategoryPathLabels(
          state.catalogCategories,
          previewItem.categoryId,
          previewItem.subCategoryId,
          previewItem.subSubCategoryId,
          {
            categoryName: previewItem.categoryName,
            subCategoryName: previewItem.subCategoryName,
            subSubCategoryName: previewItem.subSubCategoryName,
          }
        );
        const sanitizedHtml = previewItem.descriptionHtml
          ? sanitizeRichHtml(previewItem.descriptionHtml)
          : '';
        const linkedMasterProduct = productByCatalogItemId.get(previewItem.id);
        const metaLine = formatCatalogMetaLine(previewItem, { includePrice: false });

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[1px] p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Pratinjau ${previewItem.name}`}
            onClick={() => setPreviewItem(null)}
          >
            <div
              className="bg-white dark:bg-[#111827] rounded-xl border border-slate-200 dark:border-white/[0.08] shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#1B5E99] dark:text-sky-400 truncate">
                    {hierarchyPath.join(' › ') || previewItem.categoryName}
                  </span>
                  {previewItem.brand && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <Tag className="h-3 w-3 text-[#1B5E99] dark:text-sky-400" />
                      {previewItem.brand}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  aria-label="Tutup detail produk"
                  className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-12">
                <div className="sm:col-span-5 bg-slate-50 dark:bg-white/[0.03] border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-white/[0.08] p-3 space-y-2.5">
                  <div className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827]">
                    <CatalogProductImage
                      src={activePhotoSrc}
                      alt={previewItem.name}
                      categoryName={previewItem.categoryName}
                      aspectClassName="aspect-[4/3]"
                    />
                    {gallery.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPhotoIdx((idx) => (idx - 1 + gallery.length) % gallery.length)
                          }
                          aria-label="Foto sebelumnya"
                          className="absolute left-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-[#0B1B3A]/75 text-white flex items-center justify-center hover:bg-[#0B1B3A] cursor-pointer"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoIdx((idx) => (idx + 1) % gallery.length)}
                          aria-label="Foto berikutnya"
                          className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-[#0B1B3A]/75 text-white flex items-center justify-center hover:bg-[#0B1B3A] cursor-pointer"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                        <span className="absolute bottom-2 right-2 rounded bg-[#0B1B3A]/80 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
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
                          onClick={() => setPreviewPhotoIdx(idx)}
                          aria-label={`Pilih foto ${idx + 1}`}
                          className={cn(
                            'h-12 w-16 rounded-md overflow-hidden border shrink-0 cursor-pointer transition-all',
                            idx === safeIdx
                              ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/30'
                              : 'border-slate-200 dark:border-white/[0.08] opacity-75 hover:opacity-100'
                          )}
                        >
                          <img
                            src={url}
                            alt={`${previewItem.name} ${idx + 1}`}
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
                    <h3 className="text-lg font-bold text-[#0B1B3A] dark:text-slate-100 leading-snug">
                      {previewItem.name}
                    </h3>
                    {metaLine && (
                      <div className="text-xs font-mono font-semibold text-[#1B5E99] dark:text-sky-400 tabular-nums">
                        {metaLine}
                      </div>
                    )}
                  </div>

                  {sanitizedHtml ? (
                    <div
                      className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-1.5 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-[#0B1B3A] [&_h4]:text-sm [&_h4]:font-bold [&_h4]:text-[#1B5E99] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5"
                      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
                    />
                  ) : (
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line">
                      {previewItem.description}
                    </p>
                  )}

                  {previewItem.variants && previewItem.variants.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                        <span>Pilihan Variasi / Tipe</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {previewItem.variants.map((v) => (
                          <span
                            key={v.id}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300"
                          >
                            <span className="font-semibold text-[#1B5E99] dark:text-sky-400">{v.attributeType}:</span>
                            <span className="font-medium text-[#0B1B3A] dark:text-slate-100">{v.name}</span>
                            {v.sku && (
                              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">({v.sku})</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {previewItem.highlights && (
                    <div className="rounded-lg bg-[#F4F7FB] dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] px-3 py-2 text-xs font-medium text-[#0B1B3A] dark:text-slate-100">
                      Keunggulan: {previewItem.highlights}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {linkedMasterProduct
                        ? `Sumber Master Data: ${linkedMasterProduct.sku}`
                        : 'Item E-Katalog'}
                    </div>
                    <div className="flex items-center gap-2">
                      {onOpenMasterData && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setPreviewItem(null);
                            onOpenMasterData();
                          }}
                          className="gap-1.5"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                          Edit di Master Data
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPreviewItem(null)}
                      >
                        Tutup
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ===================================================================== */}
      {/* DELETE CONFIRM MODAL                                                  */}
      {/* ===================================================================== */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B1B3A]/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Hapus dari E-Katalog"
        >
          <Card className="w-full max-w-md shadow-2xl">
            <CardHeader>
              <CardTitle>Keluarkan dari E-Katalog?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Produk <strong className="text-[#0B1B3A] dark:text-slate-100">{deleteTarget.label}</strong> akan dikeluarkan dari daftar E-Katalog &amp; brosur PDF, namun datanya tetap tersimpan aman di Master Data.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleting}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => void handleConfirmDelete()}
                  disabled={deleting}
                >
                  {deleting ? 'Mengeluarkan...' : 'Ya, Keluarkan'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Brochure Preview Modal */}
      <CatalogBrochurePreviewModal
        open={brochurePreviewOpen}
        onClose={() => setBrochurePreviewOpen(false)}
        company={companyProfile}
        groups={publishedGroups}
        categories={state.catalogCategories}
        publicUrl={publicUrl}
        exporting={exportingPdf}
        layoutMode={pdfLayoutMode}
        onChangeLayoutMode={setPdfLayoutMode}
        headerStyle={pdfHeaderStyle}
        onChangeHeaderStyle={setPdfHeaderStyle}
        onExportPdf={() => void handleExportPdf('all')}
      />
    </div>
  );
}
