import {
  BookOpen,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderPlus,
  ImagePlus,
  Link2,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CatalogBrochurePreviewModal } from '../components/CatalogBrochurePreviewModal';
import { CatalogProductImage } from '../components/CatalogProductImage';
import { RichTextDescriptionEditor } from '../components/RichTextDescriptionEditor';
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
  formatVariantsSummary,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  groupCatalogByCategories,
  sortCatalogCategories,
} from '../models/catalogModel';
import { hasPermission } from '../models/rbac';
import { richHtmlToPlainText } from '../models/richTextSanitizer';
import type { CatalogCategory, CatalogItem, CatalogVariation } from '../models/types';
import { exportCatalogBrochurePdf } from '../utils/catalogPdfExport';
import { compressCatalogPhotoWithStats, formatFileSizeLabel } from '../utils/mediaUtils';

interface CatalogViewProps {
  erp: ErpController;
  onOpenPublicPreview: () => void;
}

interface GalleryDraftEntry {
  id: string;
  url: string;
  file?: File;
  compressionBadge?: string;
}

interface ItemFormState {
  id?: string;
  isNew: boolean;
  categoryId: string;
  subCategoryId: string;
  subSubCategoryId: string;
  brand: string;
  sourceProductId: string;
  name: string;
  sku: string;
  description: string;
  descriptionHtml: string;
  highlights: string;
  unitLabel: string;
  priceDisplay: string;
  galleryEntries: GalleryDraftEntry[];
  variants: CatalogVariation[];
  isFeatured: boolean;
  published: boolean;
  sortOrder: number;
}

interface CategoryFormState {
  id: string;
  isNew: boolean;
  level: 1 | 2 | 3;
  parentL1Id: string;
  parentL2Id: string;
  name: string;
  description: string;
  sortOrder: number;
  active: boolean;
}

const EMPTY_CATEGORY_FORM: CategoryFormState = {
  id: '',
  isNew: true,
  level: 1,
  parentL1Id: '',
  parentL2Id: '',
  name: '',
  description: '',
  sortOrder: 1,
  active: true,
};

export function CatalogView({ erp, onOpenPublicPreview }: CatalogViewProps) {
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

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [compressingPhotos, setCompressingPhotos] = useState(false);
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);
  const [manualImageUrlInput, setManualImageUrlInput] = useState('');
  const [quickCreateTarget, setQuickCreateTarget] = useState<'L1' | 'L2' | 'L3' | 'BRAND' | null>(null);
  const [quickCreateName, setQuickCreateName] = useState('');
  const [quickCreateSaving, setQuickCreateSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Category manager modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryFormState>(EMPTY_CATEGORY_FORM);

  // Safe React delete confirmation modal state (avoids window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'item'; id: string; label: string }
    | { kind: 'category'; id: string; label: string }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const sortedCategories = useMemo(
    () => sortCatalogCategories(state.catalogCategories),
    [state.catalogCategories]
  );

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

  const activeProductsForImport = useMemo(
    () =>
      state.products
        .filter((p) => p.active)
        .sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [state.products]
  );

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
          const plainDesc = (item.descriptionHtml ? richHtmlToPlainText(item.descriptionHtml) : '') || item.description;
          const variantsHay = (item.variants || [])
            .map((v) => `${v.attributeType} ${v.name} ${v.sku || ''}`)
            .join(' ');
          const hay = `${item.name} ${item.sku || ''} ${item.brand || ''} ${plainDesc} ${item.highlights || ''} ${item.categoryName} ${item.subCategoryName || ''} ${item.subSubCategoryName || ''} ${variantsHay}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
      });
  }, [searchQuery, selectedBrandFilter, selectedCategoryId, state.catalogItems, visibilityFilter]);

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
        publicUrl,
        hidePrices: true,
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

  const openCreateItemModal = () => {
    const defaultCatId =
      (selectedCategoryId !== 'ALL' ? selectedCategoryId : '') ||
      l1Categories[0]?.id ||
      sortedCategories[0]?.id ||
      '';
    setQuickCreateTarget(l1Categories.length === 0 ? 'L1' : null);
    setQuickCreateName('');
    setManualImageUrlInput('');
    setItemForm({
      isNew: true,
      categoryId: defaultCatId,
      subCategoryId: '',
      subSubCategoryId: '',
      brand: '',
      sourceProductId: '',
      name: '',
      sku: '',
      description: '',
      descriptionHtml: '',
      highlights: '',
      unitLabel: 'PCS',
      priceDisplay: '',
      galleryEntries: [],
      variants: [],
      isFeatured: false,
      published: true,
      sortOrder: state.catalogItems.length + 1,
    });
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: CatalogItem) => {
    setQuickCreateTarget(null);
    setQuickCreateName('');
    setManualImageUrlInput('');
    const galleryUrls = getItemGalleryImages(item);
    setItemForm({
      id: item.id,
      isNew: false,
      categoryId: item.categoryId,
      subCategoryId: item.subCategoryId || '',
      subSubCategoryId: item.subSubCategoryId || '',
      brand: item.brand || '',
      sourceProductId: item.sourceProductId || '',
      name: item.name,
      sku: item.sku || '',
      description: item.description,
      descriptionHtml: item.descriptionHtml || (item.description ? `<p>${item.description}</p>` : ''),
      highlights: item.highlights || '',
      unitLabel: item.unitLabel || '',
      priceDisplay: item.priceDisplay || '',
      galleryEntries: galleryUrls.map((url, idx) => ({
        id: `existing_${idx}_${Date.now()}`,
        url,
      })),
      variants: (item.variants || []).map((v, idx) => ({
        id: v.id || `var_${idx}_${Date.now()}`,
        attributeType: v.attributeType || 'Tipe',
        name: v.name || '',
        sku: v.sku || '',
      })),
      isFeatured: item.isFeatured,
      published: item.published,
      sortOrder: item.sortOrder,
    });
    setItemModalOpen(true);
  };

  const handlePhotoFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || !itemForm) return;
    setCompressingPhotos(true);
    try {
      const nextEntries: GalleryDraftEntry[] = [];
      for (const file of Array.from(files)) {
        const res = await compressCatalogPhotoWithStats(file);
        const origLabel = formatFileSizeLabel(res.originalBytes);
        const compLabel = formatFileSizeLabel(res.compressedBytes);
        const badge =
          res.savingsPercent > 0
            ? `${origLabel} → ${compLabel} (-${res.savingsPercent}%)`
            : `${compLabel} (Optimal)`;
        nextEntries.push({
          id: `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          url: res.dataUrl,
          file: res.file,
          compressionBadge: badge,
        });
      }
      setItemForm((prev) =>
        prev ? { ...prev, galleryEntries: [...prev.galleryEntries, ...nextEntries] } : prev
      );
      toast.success(`${nextEntries.length} foto produk otomatis dikompresi & ditambahkan.`);
    } catch (err) {
      toast.error(
        `Gagal memproses foto produk: ${err instanceof Error ? err.message : 'Format gambar tidak didukung'}`
      );
    } finally {
      setCompressingPhotos(false);
    }
  };

  const handleAddManualImageUrl = () => {
    const clean = manualImageUrlInput.trim();
    if (!clean || !itemForm) return;
    setItemForm((prev) =>
      prev
        ? {
            ...prev,
            galleryEntries: [
              ...prev.galleryEntries,
              { id: `url_${Date.now()}`, url: clean, compressionBadge: 'URL Eksternal' },
            ],
          }
        : prev
    );
    setManualImageUrlInput('');
  };

  const handlePrefillFromMasterProduct = (productId: string) => {
    if (!productId || !itemForm) return;
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return;

    const matchedL1 =
      (prod.catalogCategoryId
        ? l1Categories.find((c) => c.id === prod.catalogCategoryId)
        : undefined) ||
      l1Categories.find(
        (c) => c.name.toLowerCase() === (prod.categoryName || '').trim().toLowerCase()
      ) ||
      l1Categories[0];

    const resolvedL1Id = prod.catalogCategoryId || matchedL1?.id || itemForm.categoryId;
    const resolvedL2Id = prod.subCategoryId || '';
    const resolvedL3Id = prod.subSubCategoryId || '';

    const galleryUrls = getItemGalleryImages({
      imageUrl: prod.imageUrl,
      galleryImages: prod.galleryImages,
    });

    const formattedPrice =
      prod.sellPrice > 0
        ? prod.currency === 'USD'
          ? `$ ${prod.sellPrice.toLocaleString('en-US')}`
          : `Rp ${prod.sellPrice.toLocaleString('id-ID')} / ${prod.uomCode}`
        : '';

    const richHtml =
      prod.descriptionHtml ||
      (prod.description ? `<p>${prod.description}</p>` : '');
    const plainText =
      (prod.descriptionHtml ? richHtmlToPlainText(prod.descriptionHtml) : '') ||
      prod.description ||
      `Produk B2B ${prod.name} standar ${companyProfile.companyName}.`;

    setItemForm({
      ...itemForm,
      sourceProductId: prod.id,
      categoryId: resolvedL1Id,
      subCategoryId: resolvedL2Id,
      subSubCategoryId: resolvedL3Id,
      brand: prod.brand || itemForm.brand,
      name: prod.name,
      sku: prod.sku,
      unitLabel: prod.uomCode,
      description: plainText,
      descriptionHtml: richHtml,
      highlights: prod.highlights || itemForm.highlights,
      priceDisplay: formattedPrice || itemForm.priceDisplay,
      galleryEntries:
        galleryUrls.length > 0
          ? galleryUrls.map((url, idx) => ({
              id: `master_${idx}_${Date.now()}`,
              url,
              compressionBadge: 'Dari Master Data',
            }))
          : itemForm.galleryEntries,
      variants:
        prod.variants && prod.variants.length > 0
          ? prod.variants.map((v, idx) => ({
              id: v.id || `var_${idx}_${Date.now()}`,
              attributeType: v.attributeType || 'Tipe',
              name: v.name || '',
              sku: v.sku || '',
            }))
          : itemForm.variants,
    });
    toast.success(`Data lengkap "${prod.name}" berhasil disinkronkan dari Master Data.`);
  };

  const handleQuickCreateHierarchyOrBrand = async () => {
    if (!itemForm || !quickCreateTarget) return;
    const clean = quickCreateName.trim();
    if (!clean) return;
    setQuickCreateSaving(true);
    try {
      if (quickCreateTarget === 'BRAND') {
        const created = await erp.saveCatalogBrand({ name: clean, isNew: true });
        if (created) {
          setItemForm({ ...itemForm, brand: created.name });
          setQuickCreateTarget(null);
          setQuickCreateName('');
        }
        return;
      }

      const level: 1 | 2 | 3 =
        quickCreateTarget === 'L3' ? 3 : quickCreateTarget === 'L2' ? 2 : 1;
      const parentId =
        level === 3
          ? itemForm.subCategoryId
          : level === 2
            ? itemForm.categoryId
            : null;
      if ((level === 2 && !itemForm.categoryId) || (level === 3 && !itemForm.subCategoryId)) {
        toast.error('Pilih kategori induknya terlebih dahulu.');
        return;
      }

      const created = await erp.saveCatalogCategory({
        name: clean,
        description: '',
        parentId,
        level,
        sortOrder: state.catalogCategories.length + 1,
        active: true,
        isNew: true,
      });
      if (created) {
        if (level === 1) {
          setItemForm({
            ...itemForm,
            categoryId: created.id,
            subCategoryId: '',
            subSubCategoryId: '',
          });
        } else if (level === 2) {
          setItemForm({
            ...itemForm,
            subCategoryId: created.id,
            subSubCategoryId: '',
          });
        } else {
          setItemForm({
            ...itemForm,
            subSubCategoryId: created.id,
          });
        }
        setQuickCreateTarget(null);
        setQuickCreateName('');
      }
    } finally {
      setQuickCreateSaving(false);
    }
  };

  const handleSaveItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm) return;
    setSavingItem(true);
    try {
      const coverEntry = itemForm.galleryEntries[0];
      const restEntries = itemForm.galleryEntries.slice(1);
      const plainFromHtml = itemForm.descriptionHtml
        ? richHtmlToPlainText(itemForm.descriptionHtml)
        : '';

      const saved = await erp.saveCatalogItem({
        id: itemForm.id,
        categoryId: itemForm.categoryId,
        subCategoryId: itemForm.subCategoryId || null,
        subSubCategoryId: itemForm.subSubCategoryId || null,
        brand: itemForm.brand,
        sourceProductId: itemForm.sourceProductId || null,
        name: itemForm.name,
        sku: itemForm.sku,
        description: plainFromHtml || itemForm.description,
        descriptionHtml: itemForm.descriptionHtml,
        highlights: itemForm.highlights,
        unitLabel: itemForm.unitLabel,
        priceDisplay: itemForm.priceDisplay,
        imageUrl: coverEntry?.file ? '' : (coverEntry?.url || ''),
        photoFile: coverEntry?.file || null,
        galleryImages: restEntries.filter((entry) => !entry.file).map((entry) => entry.url),
        galleryFiles: restEntries.filter((entry) => Boolean(entry.file)).map((entry) => entry.file!),
        variants: itemForm.variants.filter((v) => v.name.trim().length > 0),
        isFeatured: itemForm.isFeatured,
        published: itemForm.published,
        sortOrder: itemForm.sortOrder,
        isNew: itemForm.isNew,
      });
      if (saved) {
        setItemModalOpen(false);
        setItemForm(null);
      }
    } finally {
      setSavingItem(false);
    }
  };

  const handleOpenCategoryModal = (cat?: CatalogCategory) => {
    if (cat) {
      const effectiveLevel: 1 | 2 | 3 =
        cat.level === 2 || cat.level === 3 ? cat.level : cat.parentId ? 2 : 1;
      let parentL1Id = '';
      let parentL2Id = '';
      if (effectiveLevel === 2) {
        parentL1Id = cat.parentId || '';
      } else if (effectiveLevel === 3) {
        parentL2Id = cat.parentId || '';
        const l2Node = state.catalogCategories.find((c) => c.id === parentL2Id);
        parentL1Id = l2Node?.parentId || '';
      }
      setCategoryForm({
        id: cat.id,
        isNew: false,
        level: effectiveLevel,
        parentL1Id,
        parentL2Id,
        name: cat.name,
        description: cat.description,
        sortOrder: cat.sortOrder,
        active: cat.active,
      });
    } else {
      setCategoryForm({
        ...EMPTY_CATEGORY_FORM,
        parentL1Id: l1Categories[0]?.id || '',
        sortOrder: sortedCategories.length + 1,
      });
    }
    setCategoryModalOpen(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parentId =
      categoryForm.level === 3
        ? categoryForm.parentL2Id
        : categoryForm.level === 2
          ? categoryForm.parentL1Id
          : null;
    if (
      (categoryForm.level === 2 && !categoryForm.parentL1Id) ||
      (categoryForm.level === 3 && !categoryForm.parentL2Id)
    ) {
      toast.error('Pilih kategori induknya terlebih dahulu.');
      return;
    }

    setSavingCategory(true);
    try {
      const saved = await erp.saveCatalogCategory({
        id: categoryForm.id || undefined,
        isNew: categoryForm.isNew,
        level: categoryForm.level,
        parentId,
        name: categoryForm.name,
        description: categoryForm.description,
        sortOrder: categoryForm.sortOrder,
        active: categoryForm.active,
      });
      if (saved) {
        setCategoryForm({
          ...EMPTY_CATEGORY_FORM,
          parentL1Id: l1Categories[0]?.id || '',
          sortOrder: sortedCategories.length + (categoryForm.isNew ? 2 : 1),
        });
      }
    } finally {
      setSavingCategory(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const ok =
        deleteTarget.kind === 'item'
          ? await erp.deleteCatalogItem(deleteTarget.id)
          : await erp.deleteCatalogCategory(deleteTarget.id);
      if (ok) {
        setDeleteTarget(null);
      }
    } finally {
      setDeleting(false);
    }
  };

  const l2OptionsForForm = useMemo(
    () =>
      itemForm?.categoryId
        ? getCategoriesByLevel(state.catalogCategories, 2, itemForm.categoryId)
        : [],
    [itemForm?.categoryId, state.catalogCategories]
  );

  const l3OptionsForForm = useMemo(
    () =>
      itemForm?.subCategoryId
        ? getCategoriesByLevel(state.catalogCategories, 3, itemForm.subCategoryId)
        : [],
    [itemForm?.subCategoryId, state.catalogCategories]
  );

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1B5E99]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>E-Katalog Korporat · {companyProfile.companyName}</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-[#0B1B3A]">
                Katalog Produk Terintegrasi &amp; Brosur PDF
              </h2>
              <p className="text-xs text-slate-600 tabular-nums">
                {l1Categories.length} Kategori Utama · {effectiveBrands.length} Brand ·{' '}
                {state.catalogItems.length} Produk ({publishedCount} Tayang Publik &amp; PDF)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBrochurePreviewOpen(true)}
                className="gap-1.5"
              >
                <FileText className="h-4 w-4 text-[#1B5E99]" />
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
              {canWrite && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenCategoryModal()}
                    className="gap-1.5"
                  >
                    <FolderPlus className="h-4 w-4" />
                    Kelola Kategori (L1–L3)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={openCreateItemModal}
                    className="gap-1.5"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah Produk Katalog
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Public Shareable Link Bar */}
          <div className="rounded-lg border border-slate-200 bg-[#F4F7FB] px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#0B1B3A] text-[#D9AA32] flex items-center justify-center shrink-0">
                <Link2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0B1B3A]">
                  Link Katalog Publik (Akses Klien Tanpa Login ERP &amp; Tanpa Harga)
                </div>
                <div className="text-[11px] font-mono text-slate-600 truncate">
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
                className="gap-1.5 bg-white"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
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

      {/* Filter & Category Tabs */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama barang, brand, kategori, SKU, variasi, atau deskripsi..."
              className="pl-9 bg-white"
              aria-label="Cari produk E-Katalog"
            />
          </div>
          {effectiveBrands.length > 0 && (
            <div className="w-full sm:w-48">
              <NativeSelect
                value={selectedBrandFilter}
                onChange={(e) => setSelectedBrandFilter(e.target.value)}
                aria-label="Filter Brand"
                className="bg-white"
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
              className="bg-white"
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
                ? 'bg-[#0B1B3A] text-white border-[#0B1B3A]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50',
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
            <div className="mx-auto h-12 w-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
              <BookOpen className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#0B1B3A]">
                Belum Ada Produk pada Tampilan Ini
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Tarik langsung dari Master Data Produk atau buat produk katalog baru lengkap dengan hierarki kategori, brand, multi-foto, deskripsi kaya, dan variasi.
              </p>
            </div>
            {canWrite && (
              <div>
                <Button type="button" size="sm" onClick={openCreateItemModal} className="gap-1.5">
                  <Plus className="h-4 w-4" />
                  Tambah Produk Katalog Pertama
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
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
            const metaLine = [item.sku, item.unitLabel, item.priceDisplay]
              .map((s) => (s || '').trim())
              .filter(Boolean)
              .join(' · ');

            return (
              <article
                key={item.id}
                className="group bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-300"
              >
                <div className="relative">
                  <CatalogProductImage
                    src={gallery[0] || item.imageUrl}
                    alt={item.name}
                    categoryName={item.categoryName}
                    aspectClassName="aspect-[4/3]"
                  />
                  {item.isFeatured && (
                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded bg-[#0B1B3A]/90 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-[#D9AA32]">
                      <Sparkles className="h-2.5 w-2.5" />
                      Unggulan
                    </span>
                  )}
                  {gallery.length > 1 && (
                    <span className="absolute bottom-2 right-2 rounded bg-[#0B1B3A]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                      +{gallery.length - 1} Foto
                    </span>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99] truncate">
                      {hierarchyPath.join(' › ') || item.categoryName}
                    </div>
                    {item.brand && (
                      <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-[#0B1B3A]">
                        <Tag className="h-2.5 w-2.5 text-[#1B5E99]" />
                        {item.brand}
                      </div>
                    )}
                    <h3 className="text-sm font-bold text-[#0B1B3A] leading-snug line-clamp-2">
                      {item.name}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {plainDesc}
                    </p>
                    {varSummary && (
                      <p className="text-[11px] font-medium text-[#1B5E99] line-clamp-1">
                        Varian: {varSummary}
                      </p>
                    )}
                    {item.highlights && (
                      <p className="text-[11px] font-medium text-slate-500 line-clamp-1">
                        {item.highlights}
                      </p>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
                    {metaLine && (
                      <div className="text-[11px] font-mono font-semibold text-[#0B1B3A] truncate">
                        {metaLine}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() => void erp.toggleCatalogItemPublished(item.id, !item.published)}
                          className={cn(
                            'inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer',
                            item.published ? 'text-emerald-700' : 'text-slate-500'
                          )}
                          title={
                            item.published
                              ? 'Klik untuk sembunyikan sebagai Draft'
                              : 'Klik untuk tayangkan di Publik & PDF'
                          }
                        >
                          {item.published ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          <span>{item.published ? 'Tayang Publik' : 'Draft Internal'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500">
                          {item.published ? 'Tayang Publik' : 'Draft'}
                        </span>
                      )}

                      {canWrite && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditItemModal(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer"
                            aria-label={`Edit ${item.name}`}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ kind: 'item', id: item.id, label: item.name })
                            }
                            className="inline-flex items-center justify-center p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            aria-label={`Hapus ${item.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
      {/* ADD / EDIT CATALOG ITEM MODAL                                         */}
      {/* ===================================================================== */}
      {itemModalOpen && itemForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/65 backdrop-blur-[1px] p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={itemForm.isNew ? 'Tambah Produk Katalog' : 'Edit Produk Katalog'}
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B1B3A]">
                  {itemForm.isNew ? 'Tambah Produk E-Katalog' : 'Edit Produk E-Katalog'}
                </h3>
                <p className="text-xs text-slate-500">
                  Tarik langsung produk dari Master Data (foto, hierarki L1–L3, brand, deskripsi kaya &amp; variasi) atau susun khusus untuk katalog.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                aria-label="Tutup form produk"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItemSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Prominent Sync from Master Data Products */}
              {activeProductsForImport.length > 0 && (
                <div className="rounded-xl border border-[#1B5E99]/30 bg-[#F4F7FB] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-bold text-[#0B1B3A]">
                      Tarik / Sinkron dari Master Data Produk
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Otomatis mengisi nama, SKU, satuan, brand, kategori L1–L3, foto galeri, deskripsi format kaya, &amp; variasi.
                    </p>
                  </div>
                  <NativeSelect
                    value={itemForm.sourceProductId}
                    onChange={(e) => handlePrefillFromMasterProduct(e.target.value)}
                    className="sm:w-72 bg-white text-xs"
                    aria-label="Tarik data dari Master Data Produk"
                  >
                    <option value="">-- Pilih Produk Master Data --</option>
                    {activeProductsForImport.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} · {p.name}
                        {p.brand ? ` (${p.brand})` : ''}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}

              {/* Section 1: Cascading Hierarchy L1 -> L2 -> L3 + Brand */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1B3A]">
                    Hierarki Kategori (Level 1 → Level 2 → Level 3) &amp; Brand
                  </span>
                </div>

                {quickCreateTarget && (
                  <div className="flex flex-col sm:flex-row gap-2 rounded-lg border border-[#1B5E99]/30 bg-white p-2.5">
                    <Input
                      value={quickCreateName}
                      onChange={(e) => setQuickCreateName(e.target.value)}
                      placeholder={
                        quickCreateTarget === 'BRAND'
                          ? 'Nama Brand baru (ex: Schneider Electric)'
                          : quickCreateTarget === 'L1'
                            ? 'Nama Kategori Utama (L1)'
                            : quickCreateTarget === 'L2'
                              ? 'Nama Sub-Kategori (L2)'
                              : 'Nama Sub-Sub-Kategori (L3)'
                      }
                      className="text-xs"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        disabled={quickCreateSaving || !quickCreateName.trim()}
                        onClick={() => void handleQuickCreateHierarchyOrBrand()}
                      >
                        {quickCreateSaving ? 'Menyimpan...' : 'Simpan'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setQuickCreateTarget(null);
                          setQuickCreateName('');
                        }}
                      >
                        Batal
                      </Button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Kategori L1 <span className="text-rose-600">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setQuickCreateTarget('L1')}
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                      >
                        + Buat
                      </button>
                    </div>
                    <NativeSelect
                      value={itemForm.categoryId}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          categoryId: e.target.value,
                          subCategoryId: '',
                          subSubCategoryId: '',
                        })
                      }
                      required
                      className="bg-white text-xs"
                    >
                      <option value="">-- Pilih Level 1 --</option>
                      {l1Categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Sub-Kategori L2
                      </label>
                      <button
                        type="button"
                        disabled={!itemForm.categoryId}
                        onClick={() => setQuickCreateTarget('L2')}
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline disabled:opacity-40 cursor-pointer"
                      >
                        + Buat
                      </button>
                    </div>
                    <NativeSelect
                      value={itemForm.subCategoryId}
                      disabled={!itemForm.categoryId}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          subCategoryId: e.target.value,
                          subSubCategoryId: '',
                        })
                      }
                      className="bg-white text-xs"
                    >
                      <option value="">-- Opsional L2 --</option>
                      {l2OptionsForForm.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Sub-Sub L3
                      </label>
                      <button
                        type="button"
                        disabled={!itemForm.subCategoryId}
                        onClick={() => setQuickCreateTarget('L3')}
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline disabled:opacity-40 cursor-pointer"
                      >
                        + Buat
                      </button>
                    </div>
                    <NativeSelect
                      value={itemForm.subSubCategoryId}
                      disabled={!itemForm.subCategoryId}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          subSubCategoryId: e.target.value,
                        })
                      }
                      className="bg-white text-xs"
                    >
                      <option value="">-- Opsional L3 --</option>
                      {l3OptionsForForm.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Brand / Merek
                      </label>
                      <button
                        type="button"
                        onClick={() => setQuickCreateTarget('BRAND')}
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                      >
                        + Buat
                      </button>
                    </div>
                    <NativeSelect
                      value={itemForm.brand}
                      onChange={(e) => setItemForm({ ...itemForm, brand: e.target.value })}
                      className="bg-white text-xs"
                    >
                      <option value="">-- Tanpa Brand --</option>
                      {effectiveBrands.map((b) => (
                        <option key={b.id} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
              </div>

              {/* Section 2: Product Core Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Barang / Produk <span className="text-rose-600">*</span>
                  </label>
                  <Input
                    value={itemForm.name}
                    onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                    placeholder="Contoh: Helm Proyek Safety MSA V-Gard Kuning"
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode / SKU
                  </label>
                  <Input
                    value={itemForm.sku}
                    onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })}
                    placeholder="Contoh: PPE-001"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Satuan (UoM)
                  </label>
                  <Input
                    value={itemForm.unitLabel}
                    onChange={(e) => setItemForm({ ...itemForm, unitLabel: e.target.value })}
                    placeholder="PCS / SET / BOX"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Highlight / Spesifikasi Singkat
                  </label>
                  <Input
                    value={itemForm.highlights}
                    onChange={(e) => setItemForm({ ...itemForm, highlights: e.target.value })}
                    placeholder="Contoh: SNI · Garansi 1 Tahun · Ready Stock"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Penawaran Internal (Opsional)
                  </label>
                  <Input
                    value={itemForm.priceDisplay}
                    onChange={(e) => setItemForm({ ...itemForm, priceDisplay: e.target.value })}
                    placeholder="Hanya tampil di admin internal"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Urutan
                  </label>
                  <Input
                    type="number"
                    min={1}
                    value={itemForm.sortOrder}
                    onChange={(e) =>
                      setItemForm({
                        ...itemForm,
                        sortOrder: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
              </div>

              {/* Section 3: Multi-Photo Compressed Gallery */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#0B1B3A] flex items-center gap-1.5">
                      <ImagePlus className="h-3.5 w-3.5 text-[#1B5E99]" />
                      Galeri Foto Produk (Auto-Compress ke ~95 KB WebP/JPEG)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Foto pertama menjadi sampul (#1 Cover). Upload beberapa foto sekaligus atau tambahkan URL.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => {
                        void handlePhotoFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={compressingPhotos}
                      onClick={() => fileInputRef.current?.click()}
                      className="gap-1.5 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {compressingPhotos ? 'Mengompresi...' : 'Upload Foto (Multi)'}
                    </Button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Input
                    value={manualImageUrlInput}
                    onChange={(e) => setManualImageUrlInput(e.target.value)}
                    placeholder="Atau tempel URL foto alternatif https://..."
                    className="text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!manualImageUrlInput.trim()}
                    onClick={handleAddManualImageUrl}
                  >
                    Tambah URL
                  </Button>
                </div>

                {itemForm.galleryEntries.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {itemForm.galleryEntries.map((entry, idx) => (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col"
                      >
                        <div className="relative aspect-[4/3] bg-white">
                          <img
                            src={entry.url}
                            alt={`Foto produk ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                          {idx === 0 && (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#0B1B3A] text-[#D9AA32] text-[9px] font-bold uppercase">
                              #1 Cover
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setItemForm({
                                ...itemForm,
                                galleryEntries: itemForm.galleryEntries.filter(
                                  (g) => g.id !== entry.id
                                ),
                              })
                            }
                            aria-label={`Hapus foto ${idx + 1}`}
                            className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-white/90 text-rose-600 flex items-center justify-center shadow hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="px-2 py-1.5 bg-white border-t border-slate-100 flex items-center justify-between gap-1 text-[10px]">
                          <span className="text-emerald-700 font-medium truncate">
                            {entry.compressionBadge || `Foto #${idx + 1}`}
                          </span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const target = itemForm.galleryEntries[idx];
                                setItemForm({
                                  ...itemForm,
                                  galleryEntries: [
                                    target,
                                    ...itemForm.galleryEntries.filter((_, i) => i !== idx),
                                  ],
                                });
                              }}
                              className="text-[#1B5E99] font-semibold hover:underline shrink-0 cursor-pointer"
                            >
                              Cover
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 4: Rich Text Description Editor */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Deskripsi Barang (Format Kaya ala Word) <span className="text-rose-600">*</span>
                </label>
                <RichTextDescriptionEditor
                  value={itemForm.descriptionHtml}
                  onChange={(html) => {
                    const plain = richHtmlToPlainText(html);
                    setItemForm({
                      ...itemForm,
                      descriptionHtml: html,
                      description: plain || itemForm.description,
                    });
                  }}
                  ariaLabel="Deskripsi lengkap produk E-Katalog"
                />
              </div>

              {/* Section 5: Variations Builder */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#0B1B3A]">
                      Variasi / Tipe Produk (Opsional)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Ditampilkan di detail katalog &amp; ringkasan spesifikasi brosur PDF.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setItemForm({
                        ...itemForm,
                        variants: [
                          ...itemForm.variants,
                          {
                            id: `var_${Date.now()}_${itemForm.variants.length}`,
                            attributeType: 'Warna',
                            name: '',
                            sku: '',
                          },
                        ],
                      })
                    }
                    className="gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Variasi
                  </Button>
                </div>
                {itemForm.variants.length > 0 && (
                  <div className="space-y-2">
                    {itemForm.variants.map((variant, vIdx) => (
                      <div
                        key={variant.id}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 bg-slate-50 p-2"
                      >
                        <Input
                          placeholder="Atribut (Warna/Ukuran)"
                          value={variant.attributeType}
                          onChange={(e) =>
                            setItemForm({
                              ...itemForm,
                              variants: itemForm.variants.map((v, idx) =>
                                idx === vIdx ? { ...v, attributeType: e.target.value } : v
                              ),
                            })
                          }
                          className="sm:col-span-3 bg-white text-xs"
                        />
                        <Input
                          placeholder="Nama Variasi (ex: Kuning, XL, 220V)"
                          value={variant.name}
                          onChange={(e) =>
                            setItemForm({
                              ...itemForm,
                              variants: itemForm.variants.map((v, idx) =>
                                idx === vIdx ? { ...v, name: e.target.value } : v
                              ),
                            })
                          }
                          className="sm:col-span-5 bg-white text-xs"
                        />
                        <Input
                          placeholder="SKU Varian (Opsional)"
                          value={variant.sku || ''}
                          onChange={(e) =>
                            setItemForm({
                              ...itemForm,
                              variants: itemForm.variants.map((v, idx) =>
                                idx === vIdx ? { ...v, sku: e.target.value } : v
                              ),
                            })
                          }
                          className="sm:col-span-3 bg-white text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setItemForm({
                              ...itemForm,
                              variants: itemForm.variants.filter((_, idx) => idx !== vIdx),
                            })
                          }
                          aria-label={`Hapus variasi ${vIdx + 1}`}
                          className="sm:col-span-1 text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemForm.published}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, published: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#1B5E99]"
                  />
                  <span>Tayangkan di Link Publik &amp; Brosur PDF</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemForm.isFeatured}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, isFeatured: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#D9AA32]"
                  />
                  <span>Tandai sebagai Produk Unggulan</span>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setItemModalOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={savingItem}>
                  {savingItem ? 'Menyimpan...' : 'Simpan Produk Katalog'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CATEGORY HIERARCHY MANAGER MODAL (L1 -> L2 -> L3)                     */}
      {/* ===================================================================== */}
      {categoryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/65 backdrop-blur-[1px] p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Kelola Kategori Hierarki E-Katalog"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B1B3A]">
                  Kelola Hierarki Kategori (L1 → L2 → L3)
                </h3>
                <p className="text-xs text-slate-500">
                  Tersinkron langsung dengan Master Data &amp; E-Katalog Publik.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(false)}
                aria-label="Tutup kelola kategori"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <form
                onSubmit={handleSaveCategorySubmit}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#1B5E99]">
                    {categoryForm.isNew ? 'Tambah Node Kategori Baru' : 'Edit Node Kategori'}
                  </span>
                  {!categoryForm.isNew && (
                    <button
                      type="button"
                      onClick={() =>
                        setCategoryForm({
                          ...EMPTY_CATEGORY_FORM,
                          parentL1Id: l1Categories[0]?.id || '',
                          sortOrder: sortedCategories.length + 1,
                        })
                      }
                      className="text-xs font-semibold text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
                    >
                      Batal Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className={categoryForm.level === 1 ? 'sm:col-span-3' : ''}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Level Hierarki
                    </label>
                    <NativeSelect
                      value={String(categoryForm.level)}
                      disabled={!categoryForm.isNew}
                      onChange={(e) => {
                        const lvl = Number(e.target.value) as 1 | 2 | 3;
                        const firstL1 = categoryForm.parentL1Id || l1Categories[0]?.id || '';
                        const firstL2 =
                          lvl === 3 && firstL1
                            ? getCategoriesByLevel(state.catalogCategories, 2, firstL1)[0]?.id || ''
                            : '';
                        setCategoryForm({
                          ...categoryForm,
                          level: lvl,
                          parentL1Id: firstL1,
                          parentL2Id: firstL2,
                        });
                      }}
                      className="bg-white"
                    >
                      <option value="1">Level 1 — Kategori Utama</option>
                      <option value="2">Level 2 — Sub-Kategori</option>
                      <option value="3">Level 3 — Sub-Sub-Kategori</option>
                    </NativeSelect>
                  </div>
                  {categoryForm.level >= 2 && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Induk Level 1
                      </label>
                      <NativeSelect
                        value={categoryForm.parentL1Id}
                        onChange={(e) => {
                          const l1 = e.target.value;
                          const nextL2 =
                            getCategoriesByLevel(state.catalogCategories, 2, l1)[0]?.id || '';
                          setCategoryForm({
                            ...categoryForm,
                            parentL1Id: l1,
                            parentL2Id: nextL2,
                          });
                        }}
                        className="bg-white"
                      >
                        <option value="">-- Pilih Level 1 --</option>
                        {l1Categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  )}
                  {categoryForm.level === 3 && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Induk Level 2
                      </label>
                      <NativeSelect
                        value={categoryForm.parentL2Id}
                        onChange={(e) =>
                          setCategoryForm({ ...categoryForm, parentL2Id: e.target.value })
                        }
                        className="bg-white"
                      >
                        <option value="">-- Pilih Level 2 --</option>
                        {getCategoriesByLevel(
                          state.catalogCategories,
                          2,
                          categoryForm.parentL1Id
                        ).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-8">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Kategori <span className="text-rose-600">*</span>
                    </label>
                    <Input
                      value={categoryForm.name}
                      onChange={(e) =>
                        setCategoryForm({ ...categoryForm, name: e.target.value })
                      }
                      placeholder="Contoh: Alat Tulis Kantor (ATK) & Printing"
                      required
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Urutan Section
                    </label>
                    <Input
                      type="number"
                      min={1}
                      value={categoryForm.sortOrder}
                      onChange={(e) =>
                        setCategoryForm({
                          ...categoryForm,
                          sortOrder: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Deskripsi Kategori (Opsional)
                  </label>
                  <Input
                    value={categoryForm.description}
                    onChange={(e) =>
                      setCategoryForm({ ...categoryForm, description: e.target.value })
                    }
                    placeholder="Keterangan singkat kategori yang tampil di brosur & katalog online"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={categoryForm.active}
                      onChange={(e) =>
                        setCategoryForm({ ...categoryForm, active: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#1B5E99]"
                    />
                    <span>Kategori Aktif</span>
                  </label>
                  <Button type="submit" size="sm" disabled={savingCategory}>
                    {savingCategory
                      ? 'Menyimpan...'
                      : categoryForm.isNew
                        ? 'Tambah Kategori'
                        : 'Update Kategori'}
                  </Button>
                </div>
              </form>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Struktur Hierarki Kategori ({sortedCategories.length})
                </h4>
                {l1Categories.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Belum ada kategori katalog. Tambahkan Level 1 di atas.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {l1Categories.map((l1) => {
                      const l2List = getCategoriesByLevel(state.catalogCategories, 2, l1.id);
                      const l1Count = state.catalogItems.filter((i) => i.categoryId === l1.id).length;
                      return (
                        <div key={l1.id} className="bg-white">
                          <div className="p-3 bg-slate-50/70 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded bg-[#0B1B3A] text-white text-[10px] font-bold">
                                  L1
                                </span>
                                <span className="text-[11px] font-mono font-bold text-[#1B5E99]">
                                  #{l1.sortOrder}
                                </span>
                                <span className="text-sm font-semibold text-[#0B1B3A] truncate">
                                  {l1.name}
                                </span>
                              </div>
                              {l1.description && (
                                <p className="text-xs text-slate-500 truncate mt-0.5">
                                  {l1.description}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-mono text-slate-500">
                                {l1Count} item
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenCategoryModal(l1)}
                              >
                                Edit
                              </Button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: 'category',
                                    id: l1.id,
                                    label: l1.name,
                                  })
                                }
                                className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                aria-label={`Hapus kategori ${l1.name}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          {l2List.map((l2) => {
                            const l3List = getCategoriesByLevel(state.catalogCategories, 3, l2.id);
                            return (
                              <div key={l2.id} className="border-t border-slate-100">
                                <div className="pl-8 pr-3 py-2 flex items-center justify-between gap-2">
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className="px-1.5 py-0.5 rounded bg-[#1B5E99]/15 text-[#1B5E99] text-[10px] font-bold">
                                      L2
                                    </span>
                                    <span className="text-xs font-semibold text-slate-800 truncate">
                                      {l2.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleOpenCategoryModal(l2)}
                                    >
                                      Edit
                                    </Button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDeleteTarget({
                                          kind: 'category',
                                          id: l2.id,
                                          label: `${l1.name} › ${l2.name}`,
                                        })
                                      }
                                      className="p-1 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                      aria-label={`Hapus sub-kategori ${l2.name}`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {l3List.map((l3) => (
                                  <div
                                    key={l3.id}
                                    className="pl-14 pr-3 py-1.5 border-t border-slate-50 flex items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0 flex items-center gap-2">
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                        L3
                                      </span>
                                      <span className="text-slate-700 truncate">{l3.name}</span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleOpenCategoryModal(l3)}
                                      >
                                        Edit
                                      </Button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTarget({
                                            kind: 'category',
                                            id: l3.id,
                                            label: `${l1.name} › ${l2.name} › ${l3.name}`,
                                          })
                                        }
                                        className="p-1 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                        aria-label={`Hapus sub-sub-kategori ${l3.name}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* DELETE CONFIRM MODAL                                                  */}
      {/* ===================================================================== */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B1B3A]/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Hapus"
        >
          <Card className="w-full max-w-md shadow-2xl">
            <CardHeader>
              <CardTitle>
                Hapus {deleteTarget.kind === 'item' ? 'Produk Katalog' : 'Kategori Katalog'}?
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-slate-600">
                Anda akan menghapus <strong className="text-[#0B1B3A]">{deleteTarget.label}</strong> dari E-Katalog. Tindakan ini tidak dapat dibatalkan.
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
                  {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Redesigned PT Domestiq Hub Brochure Preview Modal */}
      <CatalogBrochurePreviewModal
        open={brochurePreviewOpen}
        onClose={() => setBrochurePreviewOpen(false)}
        company={companyProfile}
        groups={publishedGroups}
        publicUrl={publicUrl}
        exporting={exportingPdf}
        onExportPdf={() => void handleExportPdf('all')}
      />
    </div>
  );
}
