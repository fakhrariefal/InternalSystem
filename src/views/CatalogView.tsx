import {
  BookOpen,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderPlus,
  ImagePlus,
  Layers,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  Star,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CatalogBrochurePreviewModal } from '../components/CatalogBrochurePreviewModal';
import { CatalogProductImage } from '../components/CatalogProductImage';
import { RichTextDescriptionEditor } from '../components/RichTextDescriptionEditor';
import { Button, Card, CardContent, Input, NativeSelect, Textarea } from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { cn } from '../lib/utils';
import {
  buildPublicCatalogUrl,
  buildPublicCompanyProfile,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
  getItemGalleryImages,
  groupCatalogByCategories,
  sortCatalogCategories,
} from '../models/catalogModel';
import { sanitizeString } from '../models/erpLogic';
import { hasPermission } from '../models/rbac';
import type { CatalogBrand, CatalogCategory, CatalogItem, CatalogVariation } from '../models/types';
import { exportCatalogBrochurePdf } from '../utils/catalogPdfExport';
import { compressCatalogPhotoWithStats, formatFileSizeLabel } from '../utils/mediaUtils';

interface CatalogViewProps {
  erp: ErpController;
  onOpenPublicPreview: () => void;
}

interface ItemFormState {
  id?: string;
  isNew: boolean;
  categoryId: string; // Level 1
  subCategoryId?: string | null; // Level 2
  subSubCategoryId?: string | null; // Level 3
  brand?: string;
  name: string;
  sku: string;
  description: string;
  descriptionHtml: string;
  highlights: string;
  unitLabel: string;
  priceDisplay: string;
  imageUrl: string;
  galleryImages: string[];
  galleryFilesQueue: Array<{ file: File; dataUrl: string; originalBytes: number; compressedBytes: number; savedPercent: number }>;
  variants: CatalogVariation[];
  isFeatured: boolean;
  published: boolean;
  sortOrder: number;
}

export function CatalogView({ erp, onOpenPublicPreview }: CatalogViewProps) {
  const { state, currentUser, authMode, activeCompanyId } = {
    ...erp,
    activeCompanyId: erp.currentUser?.companyId || erp.state.settings.id || '',
  };
  const canWrite = hasPermission(currentUser?.role, 'catalog:write');

  const [selectedL1Id, setSelectedL1Id] = useState<string>('ALL');
  const [selectedL2Id, setSelectedL2Id] = useState<string>('ALL');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [brochurePreviewOpen, setBrochurePreviewOpen] = useState(false);

  // Hierarchy & Brand Manager Modal state
  const [hierarchyModalOpen, setHierarchyModalOpen] = useState(false);
  const [hierarchyActiveTab, setHierarchyActiveTab] = useState<'l1' | 'l2' | 'l3' | 'brand'>('l1');
  const [savingCategory, setSavingCategory] = useState(false);
  const [catFormId, setCatFormId] = useState('');
  const [catFormName, setCatFormName] = useState('');
  const [catFormDesc, setCatFormDesc] = useState('');
  const [catFormParentId, setCatFormParentId] = useState<string>('');
  const [catFormLevel, setCatFormLevel] = useState<1 | 2 | 3>(1);

  // Brand form state
  const [brandFormId, setBrandFormId] = useState('');
  const [brandFormName, setBrandFormName] = useState('');
  const [brandFormDesc, setBrandFormDesc] = useState('');

  // Item Form state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);

  // Inline quick create helpers inside item modal
  const [quickL1Name, setQuickL1Name] = useState('');
  const [quickL2Name, setQuickL2Name] = useState('');
  const [quickBrandName, setQuickBrandName] = useState('');
  const [showQuickL1Box, setShowQuickL1Box] = useState(false);
  const [showQuickL2Box, setShowQuickL2Box] = useState(false);
  const [showQuickBrandBox, setShowQuickBrandBox] = useState(false);

  // New Variant row draft input
  const [variantAttrDraft, setVariantAttrDraft] = useState('Warna');
  const [variantNameDraft, setVariantNameDraft] = useState('');
  const [variantSkuDraft, setVariantSkuDraft] = useState('');

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'item'; id: string; label: string }
    | { kind: 'category'; id: string; label: string }
    | { kind: 'brand'; id: string; label: string }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);

  const categories = state.catalogCategories || [];
  const managedBrands = state.settings.catalogBrands || [];
  const effectiveBrands = useMemo(
    () => getEffectiveCatalogBrands(managedBrands, state.catalogItems),
    [managedBrands, state.catalogItems]
  );

  const level1Categories = useMemo(
    () => getCategoriesByLevel(categories, 1, null, { onlyActive: false }),
    [categories]
  );

  const level2CategoriesForSelectedL1 = useMemo(() => {
    if (!itemForm?.categoryId && selectedL1Id === 'ALL') {
      return getCategoriesByLevel(categories, 2, null, { onlyActive: false });
    }
    const targetL1 = itemForm?.categoryId || selectedL1Id;
    return getCategoriesByLevel(categories, 2, targetL1, { onlyActive: false });
  }, [categories, itemForm?.categoryId, selectedL1Id]);

  const level3CategoriesForSelectedL2 = useMemo(() => {
    if (!itemForm?.subCategoryId) return [];
    return getCategoriesByLevel(categories, 3, itemForm.subCategoryId, { onlyActive: false });
  }, [categories, itemForm?.subCategoryId]);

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
      groupCatalogByCategories(categories, state.catalogItems, {
        onlyPublished: true,
        onlyActiveCategories: true,
      }),
    [categories, state.catalogItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const brandQ = selectedBrand !== 'ALL' ? selectedBrand.trim().toLowerCase() : '';

    return [...state.catalogItems]
      .filter((item) => {
        if (selectedL1Id !== 'ALL' && item.categoryId !== selectedL1Id) return false;
        if (selectedL2Id !== 'ALL' && (item.subCategoryId || '') !== selectedL2Id) return false;
        if (brandQ && (item.brand || '').trim().toLowerCase() !== brandQ) return false;
        if (visibilityFilter === 'PUBLISHED' && !item.published) return false;
        if (visibilityFilter === 'DRAFT' && item.published) return false;
        if (q) {
          const varHay = Array.isArray(item.variants)
            ? item.variants.map((v) => `${v.attributeType} ${v.name} ${v.sku || ''}`).join(' ')
            : '';
          const hay = `${item.name} ${item.sku || ''} ${item.brand || ''} ${item.description} ${item.highlights || ''} ${item.categoryName} ${item.subCategoryName || ''} ${varHay}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
      });
  }, [searchQuery, selectedBrand, selectedL1Id, selectedL2Id, state.catalogItems, visibilityFilter]);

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

  const handleExportPdf = async () => {
    if (publishedGroups.length === 0) {
      toast.error('Belum ada produk berstatus Tayang Publik untuk diekspor ke PDF.');
      return;
    }
    setExportingPdf(true);
    try {
      await exportCatalogBrochurePdf({
        company: companyProfile,
        groups: publishedGroups,
        publicUrl,
      });
      toast.success('Brosur E-Katalog PDF PT Domestiq Hub Indonesia berhasil diunduh.');
    } catch (err) {
      toast.error(`Gagal mengekspor PDF brosur: ${err instanceof Error ? err.message : 'Kesalahan render'}`);
    } finally {
      setExportingPdf(false);
    }
  };

  const openCreateItemModal = () => {
    const defaultL1 = selectedL1Id !== 'ALL' ? selectedL1Id : level1Categories[0]?.id || '';
    const defaultL2Categories = getCategoriesByLevel(categories, 2, defaultL1, { onlyActive: false });
    const defaultL2 = defaultL2Categories[0]?.id || null;

    setShowQuickL1Box(level1Categories.length === 0);
    setQuickL1Name('');
    setQuickL2Name('');
    setQuickBrandName('');
    setVariantNameDraft('');
    setVariantSkuDraft('');

    setItemForm({
      isNew: true,
      categoryId: defaultL1,
      subCategoryId: defaultL2,
      subSubCategoryId: null,
      brand: effectiveBrands[0] || '',
      name: '',
      sku: '',
      description: '',
      descriptionHtml: '',
      highlights: '',
      unitLabel: 'PCS',
      priceDisplay: '',
      imageUrl: '',
      galleryImages: [],
      galleryFilesQueue: [],
      variants: [],
      isFeatured: false,
      published: true,
      sortOrder: state.catalogItems.length + 1,
    });
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: CatalogItem) => {
    setShowQuickL1Box(false);
    setShowQuickL2Box(false);
    setShowQuickBrandBox(false);
    setQuickL1Name('');
    setQuickL2Name('');
    setQuickBrandName('');
    setVariantNameDraft('');
    setVariantSkuDraft('');

    const gallery = getItemGalleryImages(item);
    setItemForm({
      id: item.id,
      isNew: false,
      categoryId: item.categoryId,
      subCategoryId: item.subCategoryId || null,
      subSubCategoryId: item.subSubCategoryId || null,
      brand: item.brand || '',
      name: item.name,
      sku: item.sku || '',
      description: item.description,
      descriptionHtml: item.descriptionHtml || `<p>${item.description}</p>`,
      highlights: item.highlights || '',
      unitLabel: item.unitLabel || 'PCS',
      priceDisplay: item.priceDisplay || '',
      imageUrl: item.imageUrl || gallery[0] || '',
      galleryImages: gallery,
      galleryFilesQueue: [],
      variants: Array.isArray(item.variants) ? [...item.variants] : [],
      isFeatured: item.isFeatured,
      published: item.published,
      sortOrder: item.sortOrder,
    });
    setItemModalOpen(true);
  };

  const handleGalleryFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !itemForm) return;

    const newQueueItems = [...itemForm.galleryFilesQueue];
    const toastId = toast.loading('Mengompresi foto produk...');

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const stats = await compressCatalogPhotoWithStats(file);
        newQueueItems.push({
          file: stats.file,
          dataUrl: stats.dataUrl,
          originalBytes: stats.originalBytes,
          compressedBytes: stats.compressedBytes,
          savedPercent: stats.savedPercent,
        });
      } catch {
        // Fallback raw file
      }
    }

    toast.dismiss(toastId);
    toast.success(`${files.length} foto berhasil dikompresi & disiapkan!`);

    const primaryCandidate = newQueueItems[0]?.dataUrl || itemForm.imageUrl;
    setItemForm({
      ...itemForm,
      galleryFilesQueue: newQueueItems,
      imageUrl: primaryCandidate,
    });
    if (multiFileInputRef.current) {
      multiFileInputRef.current.value = '';
    }
  };

  const handleRemoveExistingGalleryImage = (indexToRemove: number) => {
    if (!itemForm) return;
    const nextGallery = itemForm.galleryImages.filter((_, idx) => idx !== indexToRemove);
    const nextPrimary = nextGallery[0] || itemForm.galleryFilesQueue[0]?.dataUrl || '';
    setItemForm({
      ...itemForm,
      galleryImages: nextGallery,
      imageUrl: nextPrimary,
    });
  };

  const handleRemoveQueuedGalleryFile = (indexToRemove: number) => {
    if (!itemForm) return;
    const nextQueue = itemForm.galleryFilesQueue.filter((_, idx) => idx !== indexToRemove);
    const nextPrimary = itemForm.galleryImages[0] || nextQueue[0]?.dataUrl || '';
    setItemForm({
      ...itemForm,
      galleryFilesQueue: nextQueue,
      imageUrl: nextPrimary,
    });
  };

  const handleSetPrimaryImage = (targetUrl: string) => {
    if (!itemForm) return;
    setItemForm({
      ...itemForm,
      imageUrl: targetUrl,
    });
    toast.success('Foto utama produk berhasil disetel.');
  };

  const handleAddVariant = () => {
    if (!itemForm || !variantNameDraft.trim()) {
      toast.error('Masukkan nama variasi produk.');
      return;
    }
    const newVar: CatalogVariation = {
      id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      attributeType: sanitizeString(variantAttrDraft, 32) || 'Warna',
      name: sanitizeString(variantNameDraft, 60),
      ...(variantSkuDraft.trim() ? { sku: sanitizeString(variantSkuDraft, 40).toUpperCase() } : {}),
    };
    setItemForm({
      ...itemForm,
      variants: [...itemForm.variants, newVar],
    });
    setVariantNameDraft('');
    setVariantSkuDraft('');
    toast.success('Variasi produk ditambahkan.');
  };

  const handleRemoveVariant = (variantId: string) => {
    if (!itemForm) return;
    setItemForm({
      ...itemForm,
      variants: itemForm.variants.filter((v) => v.id !== variantId),
    });
  };

  const handleQuickCreateL1 = async () => {
    if (!quickL1Name.trim() || !itemForm) return;
    const created = await erp.saveCatalogCategory({
      name: quickL1Name.trim(),
      description: '',
      level: 1,
      parentId: null,
      sortOrder: level1Categories.length + 1,
      active: true,
      isNew: true,
    });
    if (created) {
      setItemForm({
        ...itemForm,
        categoryId: created.id,
        subCategoryId: null,
        subSubCategoryId: null,
      });
      setQuickL1Name('');
      setShowQuickL1Box(false);
    }
  };

  const handleQuickCreateL2 = async () => {
    if (!quickL2Name.trim() || !itemForm || !itemForm.categoryId) {
      toast.error('Pilih Kategori Utama (Level 1) terlebih dahulu.');
      return;
    }
    const l2List = getCategoriesByLevel(categories, 2, itemForm.categoryId);
    const created = await erp.saveCatalogCategory({
      name: quickL2Name.trim(),
      description: '',
      level: 2,
      parentId: itemForm.categoryId,
      sortOrder: l2List.length + 1,
      active: true,
      isNew: true,
    });
    if (created) {
      setItemForm({
        ...itemForm,
        subCategoryId: created.id,
        subSubCategoryId: null,
      });
      setQuickL2Name('');
      setShowQuickL2Box(false);
    }
  };

  const handleQuickCreateBrand = async () => {
    if (!quickBrandName.trim() || !itemForm) return;
    const ok = await erp.saveCatalogBrand({
      name: quickBrandName.trim(),
      active: true,
      isNew: true,
    });
    if (ok) {
      setItemForm({ ...itemForm, brand: quickBrandName.trim() });
      setQuickBrandName('');
      setShowQuickBrandBox(false);
    }
  };

  const handleSaveItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm) return;
    setSavingItem(true);
    try {
      const saved = await erp.saveCatalogItem({
        id: itemForm.id,
        categoryId: itemForm.categoryId,
        subCategoryId: itemForm.subCategoryId,
        subSubCategoryId: itemForm.subSubCategoryId,
        brand: itemForm.brand,
        name: itemForm.name,
        sku: itemForm.sku,
        description: itemForm.description,
        descriptionHtml: itemForm.descriptionHtml,
        highlights: itemForm.highlights,
        unitLabel: itemForm.unitLabel,
        priceDisplay: itemForm.priceDisplay,
        imageUrl: itemForm.imageUrl,
        galleryImages: itemForm.galleryImages,
        galleryPhotoFiles: itemForm.galleryFilesQueue.map((q) => q.file),
        variants: itemForm.variants,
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

  const handleOpenCategoryModalForTab = (tab: 'l1' | 'l2' | 'l3', cat?: CatalogCategory) => {
    setHierarchyActiveTab(tab);
    if (cat) {
      setCatFormId(cat.id);
      setCatFormName(cat.name);
      setCatFormDesc(cat.description || '');
      setCatFormParentId(cat.parentId || '');
      setCatFormLevel(tab === 'l3' ? 3 : tab === 'l2' ? 2 : 1);
    } else {
      setCatFormId('');
      setCatFormName('');
      setCatFormDesc('');
      setCatFormParentId(tab === 'l2' ? level1Categories[0]?.id || '' : tab === 'l3' ? getCategoriesByLevel(categories, 2)[0]?.id || '' : '');
      setCatFormLevel(tab === 'l3' ? 3 : tab === 'l2' ? 2 : 1);
    }
    setHierarchyModalOpen(true);
  };

  const handleOpenBrandModal = (brand?: CatalogBrand) => {
    setHierarchyActiveTab('brand');
    if (brand) {
      setBrandFormId(brand.id);
      setBrandFormName(brand.name);
      setBrandFormDesc(brand.description || '');
    } else {
      setBrandFormId('');
      setBrandFormName('');
      setBrandFormDesc('');
    }
    setHierarchyModalOpen(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catFormName.trim()) {
      toast.error('Nama kategori wajib diisi.');
      return;
    }
    setSavingCategory(true);
    try {
      const level = hierarchyActiveTab === 'l3' ? 3 : hierarchyActiveTab === 'l2' ? 2 : 1;
      const parentId = level === 1 ? null : catFormParentId || null;
      if (level > 1 && !parentId) {
        toast.error('Pilih induk kategori terlebih dahulu.');
        setSavingCategory(false);
        return;
      }
      const saved = await erp.saveCatalogCategory({
        id: catFormId || undefined,
        name: catFormName.trim(),
        description: catFormDesc.trim(),
        parentId,
        level,
        sortOrder: categories.length + 1,
        active: true,
        isNew: !catFormId,
      });
      if (saved) {
        setCatFormId('');
        setCatFormName('');
        setCatFormDesc('');
      }
    } finally {
      setSavingCategory(false);
    }
  };

  const handleSaveBrandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandFormName.trim()) {
      toast.error('Nama brand wajib diisi.');
      return;
    }
    setSavingCategory(true);
    try {
      const ok = await erp.saveCatalogBrand({
        id: brandFormId || undefined,
        name: brandFormName.trim(),
        description: brandFormDesc.trim(),
        active: true,
        isNew: !brandFormId,
      });
      if (ok) {
        setBrandFormId('');
        setBrandFormName('');
        setBrandFormDesc('');
      }
    } finally {
      setSavingCategory(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      let ok = false;
      if (deleteTarget.kind === 'item') {
        ok = await erp.deleteCatalogItem(deleteTarget.id);
      } else if (deleteTarget.kind === 'category') {
        ok = await erp.deleteCatalogCategory(deleteTarget.id);
      } else if (deleteTarget.kind === 'brand') {
        ok = await erp.deleteCatalogBrand(deleteTarget.id);
      }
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
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1B5E99]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>E-Katalog Korporat · {companyProfile.companyName}</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-[#0B1B3A]">
                Manajemen E-Katalog & Hierarki Produk
              </h2>
              <p className="text-xs text-slate-600 tabular-nums">
                {level1Categories.length} Kategori Utama · {managedBrands.length} Brand · {state.catalogItems.length} Total Produk · {publishedCount} Tayang Publik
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
                onClick={() => void handleExportPdf()}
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
                    onClick={() => handleOpenCategoryModalForTab('l1')}
                    className="gap-1.5"
                  >
                    <Layers className="h-4 w-4 text-[#1B5E99]" />
                    Kelola Hierarki & Brand
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={openCreateItemModal}
                    className="gap-1.5"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah Produk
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
                  Link Katalog Publik (Akses Klien Tanpa Login ERP)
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
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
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

      {/* Filter & Search Bar */}
      <Card>
        <CardContent className="py-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Kategori Utama (Lv 1)
              </label>
              <NativeSelect
                value={selectedL1Id}
                onChange={(e) => {
                  setSelectedL1Id(e.target.value);
                  setSelectedL2Id('ALL');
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

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Sub-kategori (Lv 2)
              </label>
              <NativeSelect
                value={selectedL2Id}
                onChange={(e) => setSelectedL2Id(e.target.value)}
              >
                <option value="ALL">Semua Sub-kategori</option>
                {getCategoriesByLevel(
                  categories,
                  2,
                  selectedL1Id !== 'ALL' ? selectedL1Id : null
                ).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>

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

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Visibilitas Publik
              </label>
              <NativeSelect
                value={visibilityFilter}
                onChange={(e) => setVisibilityFilter(e.target.value as 'ALL' | 'PUBLISHED' | 'DRAFT')}
              >
                <option value="ALL">Semua Status</option>
                <option value="PUBLISHED">Tayang Publik</option>
                <option value="DRAFT">Draft Internal</option>
              </NativeSelect>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                Pencarian Produk
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Nama, SKU, atau variasi..."
                  className="pl-9"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Product Card Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {filteredItems.length === 0 ? (
          <div className="col-span-full py-16 text-center text-slate-500 bg-white rounded-xl border border-slate-200">
            <BookOpen className="h-10 w-10 mx-auto text-slate-300 mb-2" />
            <div className="font-semibold text-slate-700">Belum ada produk E-Katalog yang ditemukan</div>
            <p className="text-xs text-slate-400 mt-1">
              Ubah filter pencarian atau klik &quot;Tambah Produk&quot; untuk mengisi katalog manual.
            </p>
          </div>
        ) : (
          filteredItems.map((item) => {
            const gallery = getItemGalleryImages(item);
            const pathLabels = getCategoryPathLabels(categories, item);
            const varSummary = formatVariantsSummary(item.variants);

            return (
              <div
                key={item.id}
                className="group rounded-xl border border-slate-200 bg-white shadow-xs hover:shadow-md transition-all duration-200 flex flex-col overflow-hidden"
              >
                <div className="relative">
                  <CatalogProductImage
                    src={gallery[0] || item.imageUrl}
                    alt={item.name}
                    categoryName={item.categoryName}
                    aspectClassName="aspect-[4/3]"
                  />
                  {/* Badges Overlay */}
                  <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                    {item.isFeatured && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#D9AA32] text-[#0B1B3A] text-[10px] font-bold px-2 py-0.5 shadow-xs">
                        <Star className="h-3 w-3 fill-current" />
                        Unggulan
                      </span>
                    )}
                    {gallery.length > 1 && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-900/70 backdrop-blur-xs text-white text-[10px] font-medium px-1.5 py-0.5">
                        <ImagePlus className="h-3 w-3" />
                        {gallery.length} Foto
                      </span>
                    )}
                  </div>
                  <div className="absolute top-2 right-2">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full text-[10px] font-semibold px-2 py-0.5 shadow-xs',
                        item.published
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : 'bg-amber-100 text-amber-800 border border-amber-200'
                      )}
                    >
                      {item.published ? 'Tayang' : 'Draft'}
                    </span>
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    {/* Hierarchy Breadcrumbs */}
                    <div className="text-[10px] font-medium text-slate-400 truncate">
                      {pathLabels.join(' › ') || item.categoryName}
                    </div>

                    <div className="text-sm font-bold text-[#0B1B3A] line-clamp-2 leading-snug">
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

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="text-[11px] font-mono font-semibold text-[#1B5E99] truncate">
                      {formatCatalogMetaLine(item, { includePrice: false })}
                    </div>

                    {canWrite && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void erp.toggleCatalogItemPublished(item.id, !item.published)}
                          title={item.published ? 'Jadikan Draft' : 'Tayangkan'}
                          className={cn(
                            'p-1.5 rounded-lg border transition-colors',
                            item.published
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                          )}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditItemModal(item)}
                          title="Edit Produk"
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: 'item', id: item.id, label: item.name })}
                          title="Hapus Produk"
                          className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* =================================================================== */}
      {/* 1. HIERARCHY & BRAND MANAGER MODAL (4 TABS)                        */}
      {/* =================================================================== */}
      {hierarchyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B1B3A]">
                  Kelola Hierarki Kategori & Brand E-Katalog
                </h3>
                <p className="text-xs text-slate-500">
                  Atur Kategori Utama (Lv 1), Sub-kategori (Lv 2), Sub-sub-kategori (Lv 3), dan Brand.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHierarchyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/80 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-slate-200 bg-slate-50/50 px-6 gap-2">
              {[
                { key: 'l1', label: 'Kategori Utama (Lv 1)' },
                { key: 'l2', label: 'Sub-kategori (Lv 2)' },
                { key: 'l3', label: 'Sub-sub-kategori (Lv 3)' },
                { key: 'brand', label: 'Brand / Merek' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setHierarchyActiveTab(tab.key as any)}
                  className={cn(
                    'px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer',
                    hierarchyActiveTab === tab.key
                      ? 'border-[#1B5E99] text-[#1B5E99] bg-white'
                      : 'border-transparent text-slate-600 hover:text-[#0B1B3A]'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {hierarchyActiveTab !== 'brand' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Form */}
                  <form onSubmit={handleSaveCategorySubmit} className="space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                      {catFormId ? 'Edit Kategori' : `Tambah ${hierarchyActiveTab === 'l3' ? 'Sub-sub-kategori (Lv 3)' : hierarchyActiveTab === 'l2' ? 'Sub-kategori (Lv 2)' : 'Kategori Utama (Lv 1)'}`}
                    </div>

                    {hierarchyActiveTab === 'l2' && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">Pilih Kategori Utama (Lv 1) *</label>
                        <NativeSelect
                          value={catFormParentId}
                          onChange={(e) => setCatFormParentId(e.target.value)}
                        >
                          <option value="">-- Pilih Kategori Utama --</option>
                          {level1Categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    )}

                    {hierarchyActiveTab === 'l3' && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">Pilih Sub-kategori (Lv 2) *</label>
                        <NativeSelect
                          value={catFormParentId}
                          onChange={(e) => setCatFormParentId(e.target.value)}
                        >
                          <option value="">-- Pilih Sub-kategori --</option>
                          {getCategoriesByLevel(categories, 2).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Nama Kategori *</label>
                      <Input
                        value={catFormName}
                        onChange={(e) => setCatFormName(e.target.value)}
                        placeholder="Contoh: Perlindungan Kepala & Wajah"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Deskripsi Singkat</label>
                      <Textarea
                        value={catFormDesc}
                        onChange={(e) => setCatFormDesc(e.target.value)}
                        placeholder="Penjelasan kategori..."
                        rows={2}
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <Button type="submit" disabled={savingCategory} size="sm">
                        {savingCategory ? 'Menyimpan...' : catFormId ? 'Perbarui Kategori' : 'Simpan Kategori'}
                      </Button>
                      {catFormId && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenCategoryModalForTab(hierarchyActiveTab)}
                        >
                          Batal Edit
                        </Button>
                      )}
                    </div>
                  </form>

                  {/* List */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                      Daftar {hierarchyActiveTab === 'l3' ? 'Level 3' : hierarchyActiveTab === 'l2' ? 'Level 2' : 'Level 1'}
                    </div>
                    <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                      {getCategoriesByLevel(
                        categories,
                        hierarchyActiveTab === 'l3' ? 3 : hierarchyActiveTab === 'l2' ? 2 : 1
                      ).map((cat) => (
                        <div
                          key={cat.id}
                          className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-xs font-bold text-[#0B1B3A]">{cat.name}</div>
                            {cat.description && <div className="text-[11px] text-slate-500">{cat.description}</div>}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenCategoryModalForTab(hierarchyActiveTab, cat)}
                              className="p-1 rounded hover:bg-slate-100 text-slate-600"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'category', id: cat.id, label: cat.name })}
                              className="p-1 rounded hover:bg-red-50 text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* Brand Tab */
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <form onSubmit={handleSaveBrandSubmit} className="space-y-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                      {brandFormId ? 'Edit Brand' : 'Tambah Brand / Merek'}
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Nama Brand *</label>
                      <Input
                        value={brandFormName}
                        onChange={(e) => setBrandFormName(e.target.value)}
                        placeholder="Contoh: MSA Safety, 3M, Schneider"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Deskripsi / Asal Negara</label>
                      <Input
                        value={brandFormDesc}
                        onChange={(e) => setBrandFormDesc(e.target.value)}
                        placeholder="Contoh: Standar Amerika Serikat (USA)"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <Button type="submit" disabled={savingCategory} size="sm">
                        {savingCategory ? 'Menyimpan...' : brandFormId ? 'Perbarui Brand' : 'Simpan Brand'}
                      </Button>
                      {brandFormId && (
                        <Button type="button" variant="outline" size="sm" onClick={() => handleOpenBrandModal()}>
                          Batal Edit
                        </Button>
                      )}
                    </div>
                  </form>

                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                      Daftar Brand Terdaftar
                    </div>
                    <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                      {managedBrands.map((b) => (
                        <div
                          key={b.id}
                          className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-xs font-bold text-[#0B1B3A]">{b.name}</div>
                            {b.description && <div className="text-[11px] text-slate-500">{b.description}</div>}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenBrandModal(b)}
                              className="p-1 rounded hover:bg-slate-100 text-slate-600"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ kind: 'brand', id: b.id, label: b.name })}
                              className="p-1 rounded hover:bg-red-50 text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. PRODUCT ADD/EDIT MODAL                                           */}
      {/* =================================================================== */}
      {itemModalOpen && itemForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[2px] p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden my-auto">
            <div className="bg-[#0B1B3A] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  {itemForm.isNew ? 'Tambah Produk E-Katalog Baru' : `Edit Produk: ${itemForm.name}`}
                </h3>
                <p className="text-xs text-slate-300">
                  Hierarki multi-level, multi-foto kompresi otomatis, deskripsi rich text, & variasi produk.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItemSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
              {itemForm.isNew && erp.state.products && erp.state.products.length > 0 && (
                <div className="bg-[#EBF3FA] border border-[#1B5E99]/30 p-4 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#0B1B3A]">Impor Data dari Master Produk ERP</div>
                    <div className="text-[11px] text-slate-600">Pilih produk master agar hierarki, foto, &amp; deskripsi otomatis terisi.</div>
                  </div>
                  <div className="w-full sm:w-72">
                    <NativeSelect
                      className="text-xs bg-white"
                      onChange={(e) => {
                        const selectedProdId = e.target.value;
                        if (!selectedProdId) return;
                        const prod = erp.state.products.find((p) => p.id === selectedProdId);
                        if (!prod) return;
                        setItemForm({
                          ...itemForm,
                          categoryId: prod.categoryId || itemForm.categoryId,
                          subCategoryId: prod.subCategoryId || '',
                          subSubCategoryId: prod.subSubCategoryId || '',
                          brand: prod.brand || '',
                          name: prod.name || '',
                          sku: prod.sku || '',
                          unitLabel: prod.uomCode || 'PCS',
                          description: prod.description || '',
                          descriptionHtml: prod.descriptionHtml || '',
                          highlights: prod.highlights || '',
                          imageUrl: prod.imageUrl || '',
                          galleryImages: prod.galleryImages?.length ? prod.galleryImages : (prod.imageUrl ? [prod.imageUrl] : []),
                          variants: prod.variants || [],
                        });
                        toast.success(`Data produk ${prod.name} berhasil diimpor ke e-katalog.`);
                      }}
                      defaultValue=""
                    >
                      <option value="" disabled>-- Pilih Produk Master ERP --</option>
                      {erp.state.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.sku}] {p.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
              )}
              {/* Row 1: Hierarchy Selectors */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                {/* Level 1 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">Kategori Utama (Lv 1) *</label>
                    <button
                      type="button"
                      onClick={() => setShowQuickL1Box((p) => !p)}
                      className="text-[11px] font-medium text-[#1B5E99] hover:underline"
                    >
                      + Buat Baru
                    </button>
                  </div>
                  {showQuickL1Box ? (
                    <div className="flex gap-1.5">
                      <Input
                        value={quickL1Name}
                        onChange={(e) => setQuickL1Name(e.target.value)}
                        placeholder="Nama Kategori..."
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateL1()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      value={itemForm.categoryId}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          categoryId: e.target.value,
                          subCategoryId: null,
                          subSubCategoryId: null,
                        })
                      }
                    >
                      <option value="">-- Pilih Kategori Utama --</option>
                      {level1Categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </div>

                {/* Level 2 Sub-category */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">Sub-kategori (Lv 2)</label>
                    {itemForm.categoryId && (
                      <button
                        type="button"
                        onClick={() => setShowQuickL2Box((p) => !p)}
                        className="text-[11px] font-medium text-[#1B5E99] hover:underline"
                      >
                        + Buat Baru
                      </button>
                    )}
                  </div>
                  {showQuickL2Box ? (
                    <div className="flex gap-1.5">
                      <Input
                        value={quickL2Name}
                        onChange={(e) => setQuickL2Name(e.target.value)}
                        placeholder="Nama Sub-kategori..."
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateL2()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      value={itemForm.subCategoryId || ''}
                      onChange={(e) =>
                        setItemForm({
                          ...itemForm,
                          subCategoryId: e.target.value ? e.target.value : null,
                          subSubCategoryId: null,
                        })
                      }
                      disabled={!itemForm.categoryId}
                    >
                      <option value="">-- Pilih Sub-kategori --</option>
                      {level2CategoriesForSelectedL1.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </div>

                {/* Level 3 Sub-sub-category (Optional) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Sub-sub-kategori (Lv 3 - Opsional)</label>
                  <NativeSelect
                    value={itemForm.subSubCategoryId || ''}
                    onChange={(e) =>
                      setItemForm({
                        ...itemForm,
                        subSubCategoryId: e.target.value ? e.target.value : null,
                      })
                    }
                    disabled={!itemForm.subCategoryId}
                  >
                    <option value="">-- Pilih Level 3 --</option>
                    {level3CategoriesForSelectedL2.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              {/* Row 2: Brand & Name & SKU */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">Brand / Merek</label>
                    <button
                      type="button"
                      onClick={() => setShowQuickBrandBox((p) => !p)}
                      className="text-[11px] font-medium text-[#1B5E99] hover:underline"
                    >
                      + Brand Baru
                    </button>
                  </div>
                  {showQuickBrandBox ? (
                    <div className="flex gap-1.5">
                      <Input
                        value={quickBrandName}
                        onChange={(e) => setQuickBrandName(e.target.value)}
                        placeholder="Nama Brand..."
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateBrand()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      value={itemForm.brand || ''}
                      onChange={(e) => setItemForm({ ...itemForm, brand: e.target.value })}
                    >
                      <option value="">-- Pilih Brand --</option>
                      {effectiveBrands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700">Nama Barang / Item *</label>
                  <Input
                    value={itemForm.name}
                    onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                    placeholder="Contoh: Helm Safety Proyek MSA V-Gard ANSI Z89.1"
                  />
                </div>
              </div>

              {/* Row 3: SKU, Unit, Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">SKU / Kode Barang (Opsional)</label>
                  <Input
                    value={itemForm.sku}
                    onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value.toUpperCase() })}
                    placeholder="Contoh: PPE-HEAD-01"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Satuan Unit</label>
                  <Input
                    value={itemForm.unitLabel}
                    onChange={(e) => setItemForm({ ...itemForm, unitLabel: e.target.value.toUpperCase() })}
                    placeholder="PCS / SET / BOX / UNIT"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700">Highlight Mutu / Sertifikasi</label>
                  <Input
                    value={itemForm.highlights}
                    onChange={(e) => setItemForm({ ...itemForm, highlights: e.target.value })}
                    placeholder="Contoh: SNI ISO 9001 & ANSI Z89.1"
                  />
                </div>
              </div>

              {/* Row 4: MS-Word-Like Rich Text Description Editor */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Deskripsi Produk Lengkap (Format MS-Word / Rich Text) *
                </label>
                <RichTextDescriptionEditor
                  value={itemForm.descriptionHtml}
                  onChange={(html) =>
                    setItemForm({
                      ...itemForm,
                      descriptionHtml: html,
                      description: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
                    })
                  }
                  placeholder="Tuliskan spesifikasi teknis, keunggulan, & kegunaan produk secara ekspresif..."
                />
              </div>

              {/* Row 5: Multi-Photo Auto-Compression Gallery */}
              <div className="space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                      Galeri Foto Produk (Multi-Upload dengan Kompresi Otomatis)
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Foto otomatis dikompres ke ~95KB (1200px) tanpa mengurangi ketajaman visual. Pilih salah satu sebagai Foto Utama.
                    </p>
                  </div>
                  <div>
                    <input
                      ref={multiFileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => void handleGalleryFilesSelected(e)}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => multiFileInputRef.current?.click()}
                      className="gap-1.5 bg-white"
                    >
                      <ImagePlus className="h-4 w-4 text-[#1B5E99]" />
                      Tambah Foto
                    </Button>
                  </div>
                </div>

                {/* Previews Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  {/* Existing Gallery Images */}
                  {itemForm.galleryImages.map((url, idx) => {
                    const isPrimary = itemForm.imageUrl === url;
                    return (
                      <div
                        key={`existing_${idx}`}
                        className={cn(
                          'relative rounded-lg border-2 bg-white overflow-hidden group',
                          isPrimary ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/20' : 'border-slate-200'
                        )}
                      >
                        <div className="aspect-[4/3] bg-slate-100 flex items-center justify-center p-1">
                          <img src={url} alt="Gallery item" className="h-full w-full object-contain" />
                        </div>
                        <div className="p-2 bg-white border-t border-slate-100 flex items-center justify-between gap-1">
                          {isPrimary ? (
                            <span className="text-[10px] font-bold text-[#1B5E99] uppercase">Utama</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetPrimaryImage(url)}
                              className="text-[10px] font-medium text-slate-600 hover:text-[#1B5E99] underline"
                            >
                              Jadikan Utama
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveExistingGalleryImage(idx)}
                            className="p-1 rounded text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {/* Queued Compressed Files */}
                  {itemForm.galleryFilesQueue.map((q, idx) => {
                    const isPrimary = itemForm.imageUrl === q.dataUrl;
                    return (
                      <div
                        key={`queue_${idx}`}
                        className={cn(
                          'relative rounded-lg border-2 bg-white overflow-hidden group',
                          isPrimary ? 'border-[#1B5E99] ring-2 ring-[#1B5E99]/20' : 'border-slate-200'
                        )}
                      >
                        <div className="aspect-[4/3] bg-slate-100 flex items-center justify-center p-1">
                          <img src={q.dataUrl} alt="Queued upload" className="h-full w-full object-contain" />
                        </div>
                        <div className="p-2 bg-white border-t border-slate-100 space-y-1">
                          <div className="text-[9px] font-mono text-emerald-700 bg-emerald-50 px-1 rounded text-center">
                            {formatFileSizeLabel(q.originalBytes)} → {formatFileSizeLabel(q.compressedBytes)} (-{q.savedPercent}%)
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            {isPrimary ? (
                              <span className="text-[10px] font-bold text-[#1B5E99] uppercase">Utama</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSetPrimaryImage(q.dataUrl)}
                                className="text-[10px] font-medium text-slate-600 hover:text-[#1B5E99] underline"
                              >
                                Utama
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveQueuedGalleryFile(idx)}
                              className="p-1 rounded text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Row 6: Variasi Produk Builder */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                      Variasi Produk (Contoh: Warna, Ukuran, Kapasitas)
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Klien dapat melihat variasi produk secara interaktif pada katalog publik.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-2 pt-1">
                  <div className="w-32">
                    <label className="text-[10px] font-semibold text-slate-600">Tipe Atribut</label>
                    <NativeSelect
                      value={variantAttrDraft}
                      onChange={(e) => setVariantAttrDraft(e.target.value)}
                    >
                      <option value="Warna">Warna</option>
                      <option value="Ukuran">Ukuran</option>
                      <option value="Tipe">Tipe</option>
                      <option value="Kapasitas">Kapasitas</option>
                    </NativeSelect>
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <label className="text-[10px] font-semibold text-slate-600">Nama Variasi *</label>
                    <Input
                      value={variantNameDraft}
                      onChange={(e) => setVariantNameDraft(e.target.value)}
                      placeholder="Contoh: Kuning Safety / Size L"
                    />
                  </div>
                  <div className="w-36">
                    <label className="text-[10px] font-semibold text-slate-600">SKU Varian (Opsional)</label>
                    <Input
                      value={variantSkuDraft}
                      onChange={(e) => setVariantSkuDraft(e.target.value.toUpperCase())}
                      placeholder="SKU-KUNING"
                    />
                  </div>
                  <Button type="button" size="sm" onClick={handleAddVariant} className="gap-1">
                    <Plus className="h-4 w-4" />
                    Tambah Varian
                  </Button>
                </div>

                {itemForm.variants.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {itemForm.variants.map((v) => (
                      <div
                        key={v.id}
                        className="bg-white rounded-lg border border-slate-200 px-3 py-1.5 flex items-center gap-2 text-xs shadow-2xs"
                      >
                        <span className="font-semibold text-[#1B5E99]">{v.attributeType}:</span>
                        <span className="text-slate-800">{v.name}</span>
                        {v.sku && <span className="font-mono text-[10px] text-slate-400">({v.sku})</span>}
                        <button
                          type="button"
                          onClick={() => handleRemoveVariant(v.id)}
                          className="text-red-500 hover:text-red-700 ml-1"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Row 7: Flags */}
              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={itemForm.isFeatured}
                    onChange={(e) => setItemForm({ ...itemForm, isFeatured: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-[#1B5E99] focus:ring-[#1B5E99]"
                  />
                  <span>Tandai sebagai Produk Unggulan (Featured)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={itemForm.published}
                    onChange={(e) => setItemForm({ ...itemForm, published: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-[#1B5E99] focus:ring-[#1B5E99]"
                  />
                  <span>Tayangkan Publik (Muncul di Katalog Klien & Brosur PDF)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setItemModalOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" disabled={savingItem}>
                  {savingItem ? 'Menyimpan...' : 'Simpan Produk E-Katalog'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. CONFIRMATION MODAL                                               */}
      {/* =================================================================== */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/70 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#0B1B3A]">
                Konfirmasi Hapus {deleteTarget.kind === 'item' ? 'Produk' : deleteTarget.kind === 'category' ? 'Kategori' : 'Brand'}
              </h3>
              <p className="text-xs text-slate-600">
                Apakah Anda yakin ingin menghapus <span className="font-semibold text-slate-900">&quot;{deleteTarget.label}&quot;</span>? Tindakan ini tidak dapat dibatalkan.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Brochure Preview Modal */}
      <CatalogBrochurePreviewModal
        open={brochurePreviewOpen}
        onClose={() => setBrochurePreviewOpen(false)}
        company={companyProfile}
        groups={publishedGroups}
        publicUrl={publicUrl}
        exporting={exportingPdf}
        onExportPdf={() => void handleExportPdf()}
      />
    </div>
  );
}
