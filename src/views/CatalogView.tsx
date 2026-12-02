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
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CatalogBrochurePreviewModal } from '../components/CatalogBrochurePreviewModal';
import { CatalogProductImage } from '../components/CatalogProductImage';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, NativeSelect, Textarea } from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { cn } from '../lib/utils';
import {
  buildPublicCatalogUrl,
  buildPublicCompanyProfile,
  groupCatalogByCategories,
  sortCatalogCategories,
} from '../models/catalogModel';
import { hasPermission } from '../models/rbac';
import type { CatalogCategory, CatalogItem } from '../models/types';
import { exportCatalogBrochurePdf } from '../utils/catalogPdfExport';

interface CatalogViewProps {
  erp: ErpController;
  onOpenPublicPreview: () => void;
}

interface ItemFormState {
  id?: string;
  isNew: boolean;
  categoryId: string;
  name: string;
  sku: string;
  description: string;
  highlights: string;
  unitLabel: string;
  priceDisplay: string;
  imageUrl: string;
  photoFile: File | null;
  previewObjectUrl: string;
  isFeatured: boolean;
  published: boolean;
  sortOrder: number;
}

const EMPTY_CATEGORY_FORM = {
  id: '',
  isNew: true,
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
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [brochurePreviewOpen, setBrochurePreviewOpen] = useState(false);

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);
  const [quickNewCategoryName, setQuickNewCategoryName] = useState('');
  const [showQuickCategoryBox, setShowQuickCategoryBox] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Category manager modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY_FORM);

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
    return [...state.catalogItems]
      .filter((item) => {
        if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) {
          return false;
        }
        if (visibilityFilter === 'PUBLISHED' && !item.published) return false;
        if (visibilityFilter === 'DRAFT' && item.published) return false;
        if (q) {
          const hay = `${item.name} ${item.sku || ''} ${item.description} ${item.highlights || ''} ${item.categoryName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
        return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
      });
  }, [searchQuery, selectedCategoryId, state.catalogItems, visibilityFilter]);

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
      sortedCategories[0]?.id ||
      '';
    setShowQuickCategoryBox(sortedCategories.length === 0);
    setQuickNewCategoryName('');
    setItemForm({
      isNew: true,
      categoryId: defaultCatId,
      name: '',
      sku: '',
      description: '',
      highlights: '',
      unitLabel: 'PCS',
      priceDisplay: '',
      imageUrl: '',
      photoFile: null,
      previewObjectUrl: '',
      isFeatured: false,
      published: true,
      sortOrder: state.catalogItems.length + 1,
    });
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: CatalogItem) => {
    setShowQuickCategoryBox(false);
    setQuickNewCategoryName('');
    setItemForm({
      id: item.id,
      isNew: false,
      categoryId: item.categoryId,
      name: item.name,
      sku: item.sku || '',
      description: item.description,
      highlights: item.highlights || '',
      unitLabel: item.unitLabel || '',
      priceDisplay: item.priceDisplay || '',
      imageUrl: item.imageUrl || '',
      photoFile: null,
      previewObjectUrl: item.imageUrl || '',
      isFeatured: item.isFeatured,
      published: item.published,
      sortOrder: item.sortOrder,
    });
    setItemModalOpen(true);
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !itemForm) return;
    if (itemForm.previewObjectUrl.startsWith('blob:')) {
      URL.revokeObjectURL(itemForm.previewObjectUrl);
    }
    const objUrl = URL.createObjectURL(file);
    setItemForm({
      ...itemForm,
      photoFile: file,
      previewObjectUrl: objUrl,
    });
  };

  const handlePrefillFromMasterProduct = (productId: string) => {
    if (!productId || !itemForm) return;
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return;
    const formattedPrice =
      prod.sellPrice > 0
        ? prod.currency === 'USD'
          ? `$ ${prod.sellPrice.toLocaleString('en-US')}`
          : `Rp ${prod.sellPrice.toLocaleString('id-ID')} / ${prod.uomCode}`
        : '';
    setItemForm({
      ...itemForm,
      name: prod.name,
      sku: prod.sku,
      unitLabel: prod.uomCode,
      description: prod.description || `Produk B2B ${prod.name} standar PT Domestiq Hub Indonesia.`,
      priceDisplay: formattedPrice,
      imageUrl: prod.imageUrl || itemForm.imageUrl,
      previewObjectUrl: prod.imageUrl || itemForm.previewObjectUrl,
    });
  };

  const handleQuickCreateCategory = async () => {
    if (!quickNewCategoryName.trim() || !itemForm) return;
    const created = await erp.saveCatalogCategory({
      name: quickNewCategoryName.trim(),
      description: '',
      sortOrder: sortedCategories.length + 1,
      active: true,
      isNew: true,
    });
    if (created) {
      setItemForm({ ...itemForm, categoryId: created.id });
      setQuickNewCategoryName('');
      setShowQuickCategoryBox(false);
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
        name: itemForm.name,
        sku: itemForm.sku,
        description: itemForm.description,
        highlights: itemForm.highlights,
        unitLabel: itemForm.unitLabel,
        priceDisplay: itemForm.priceDisplay,
        imageUrl: itemForm.imageUrl,
        photoFile: itemForm.photoFile,
        isFeatured: itemForm.isFeatured,
        published: itemForm.published,
        sortOrder: itemForm.sortOrder,
        isNew: itemForm.isNew,
      });
      if (saved) {
        if (itemForm.previewObjectUrl.startsWith('blob:')) {
          URL.revokeObjectURL(itemForm.previewObjectUrl);
        }
        setItemModalOpen(false);
        setItemForm(null);
      }
    } finally {
      setSavingItem(false);
    }
  };

  const handleOpenCategoryModal = (cat?: CatalogCategory) => {
    if (cat) {
      setCategoryForm({
        id: cat.id,
        isNew: false,
        name: cat.name,
        description: cat.description,
        sortOrder: cat.sortOrder,
        active: cat.active,
      });
    } else {
      setCategoryForm({
        ...EMPTY_CATEGORY_FORM,
        sortOrder: sortedCategories.length + 1,
      });
    }
    setCategoryModalOpen(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCategory(true);
    try {
      const saved = await erp.saveCatalogCategory(categoryForm);
      if (saved) {
        setCategoryForm({
          ...EMPTY_CATEGORY_FORM,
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
                Katalog Produk Manual & Brosur PDF
              </h2>
              <p className="text-xs text-slate-600 tabular-nums">
                {sortedCategories.length} Kategori Katalog · {state.catalogItems.length} Total Produk ·{' '}
                {publishedCount} Tayang di Halaman Publik & Brosur PDF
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
                    Kelola Kategori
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
              placeholder="Cari nama barang, kategori, SKU, atau deskripsi produk..."
              className="pl-9 bg-white"
              aria-label="Cari produk E-Katalog"
            />
          </div>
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

        {/* Category Strip */}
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
          {sortedCategories.map((cat) => {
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
                Tambahkan produk katalog secara manual beserta foto, kategori, dan deskripsi untuk langsung tampil di link publik maupun brosur PDF.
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
                    src={item.imageUrl}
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
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1B5E99] truncate">
                      {item.categoryName}
                    </div>
                    <h3 className="text-sm font-bold text-[#0B1B3A] leading-snug line-clamp-2">
                      {item.name}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {item.description}
                    </p>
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
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B1B3A]">
                  {itemForm.isNew ? 'Tambah Produk Katalog Manual' : 'Edit Produk Katalog'}
                </h3>
                <p className="text-xs text-slate-500">
                  Isi foto, nama barang, kategori, dan deskripsi secara bebas untuk ditampilkan pada kartu E-Katalog & Brosur PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (itemForm.previewObjectUrl.startsWith('blob:')) {
                    URL.revokeObjectURL(itemForm.previewObjectUrl);
                  }
                  setItemModalOpen(false);
                }}
                aria-label="Tutup form produk"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItemSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Optional quick-fill from Master Produk */}
              {itemForm.isNew && state.products.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600">
                    Opsional: Isi cepat dari Master Produk ERP lalu sesuaikan manual
                  </span>
                  <NativeSelect
                    value=""
                    onChange={(e) => handlePrefillFromMasterProduct(e.target.value)}
                    className="sm:w-64 bg-white text-xs"
                    aria-label="Salin data dari Master Produk"
                  >
                    <option value="">-- Pilih Master Produk (Opsional) --</option>
                    {state.products
                      .filter((p) => p.active && !p.isService)
                      .slice(0, 60)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} · {p.name}
                        </option>
                      ))}
                  </NativeSelect>
                </div>
              )}

              {/* Photo Upload + Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                <div className="sm:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Foto Produk
                  </label>
                  <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                    <CatalogProductImage
                      src={itemForm.previewObjectUrl || itemForm.imageUrl}
                      alt={itemForm.name || 'Preview Produk'}
                      categoryName={
                        sortedCategories.find((c) => c.id === itemForm.categoryId)?.name
                      }
                      aspectClassName="aspect-[4/3]"
                    />
                    <div className="p-2 bg-white border-t border-slate-200 flex items-center gap-1.5">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoFileChange}
                        className="hidden"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex-1 gap-1.5 text-xs"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {itemForm.previewObjectUrl || itemForm.imageUrl
                          ? 'Ganti Foto'
                          : 'Upload Foto'}
                      </Button>
                      {(itemForm.previewObjectUrl || itemForm.imageUrl) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setItemForm({
                              ...itemForm,
                              photoFile: null,
                              imageUrl: '',
                              previewObjectUrl: '',
                            })
                          }
                          className="text-rose-600 px-2"
                          title="Hapus foto"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-7 space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">
                        Kategori Produk <span className="text-rose-600">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowQuickCategoryBox((v) => !v)}
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                      >
                        {showQuickCategoryBox ? 'Batal' : '+ Buat Kategori Baru'}
                      </button>
                    </div>
                    {showQuickCategoryBox ? (
                      <div className="flex gap-1.5">
                        <Input
                          value={quickNewCategoryName}
                          onChange={(e) => setQuickNewCategoryName(e.target.value)}
                          placeholder="Nama kategori baru, misal: Elektronik & IT"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleQuickCreateCategory()}
                        >
                          Simpan
                        </Button>
                      </div>
                    ) : (
                      <NativeSelect
                        value={itemForm.categoryId}
                        onChange={(e) =>
                          setItemForm({ ...itemForm, categoryId: e.target.value })
                        }
                        required
                      >
                        <option value="">-- Pilih Kategori Katalog --</option>
                        {sortedCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    )}
                  </div>

                  <div>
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

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Kode / SKU (Opsional)
                      </label>
                      <Input
                        value={itemForm.sku}
                        onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })}
                        placeholder="Contoh: PPE-001"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Satuan (Opsional)
                      </label>
                      <Input
                        value={itemForm.unitLabel}
                        onChange={(e) =>
                          setItemForm({ ...itemForm, unitLabel: e.target.value })
                        }
                        placeholder="PCS / SET / BOX"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Info Harga / Penawaran (Opsional)
                      </label>
                      <Input
                        value={itemForm.priceDisplay}
                        onChange={(e) =>
                          setItemForm({ ...itemForm, priceDisplay: e.target.value })
                        }
                        placeholder="Contoh: Rp 135.000 / Pcs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Urutan Tampil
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
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Deskripsi Barang <span className="text-rose-600">*</span>
                </label>
                <Textarea
                  rows={3}
                  value={itemForm.description}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, description: e.target.value })
                  }
                  placeholder="Jelaskan spesifikasi utama, kegunaan, material, atau keunggulan produk ini untuk klien..."
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Highlight / Spesifikasi Singkat (Opsional)
                  </label>
                  <Input
                    value={itemForm.highlights}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, highlights: e.target.value })
                    }
                    placeholder="Contoh: SNI · Garansi 1 Tahun · Ready Stock"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    URL Foto Alternatif (Opsional)
                  </label>
                  <Input
                    value={itemForm.imageUrl}
                    onChange={(e) =>
                      setItemForm({
                        ...itemForm,
                        imageUrl: e.target.value,
                        previewObjectUrl: e.target.value,
                        photoFile: null,
                      })
                    }
                    placeholder="https://... (jika tidak upload file)"
                  />
                </div>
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
                  <span>Tayangkan di Link Publik & Brosur PDF</span>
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
      {/* CATEGORY MANAGER MODAL                                                */}
      {/* ===================================================================== */}
      {categoryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B3A]/65 backdrop-blur-[1px] p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Kelola Kategori E-Katalog"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B1B3A]">
                  Kelola Kategori E-Katalog
                </h3>
                <p className="text-xs text-slate-500">
                  Atur nama kategori, deskripsi singkat, dan urutan tampil pada halaman publik & PDF.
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
                    {categoryForm.isNew ? 'Tambah Kategori Baru' : 'Edit Kategori Terpilih'}
                  </span>
                  {!categoryForm.isNew && (
                    <button
                      type="button"
                      onClick={() =>
                        setCategoryForm({
                          ...EMPTY_CATEGORY_FORM,
                          sortOrder: sortedCategories.length + 1,
                        })
                      }
                      className="text-xs font-semibold text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
                    >
                      Batal Edit
                    </button>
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
                  Daftar Kategori ({sortedCategories.length})
                </h4>
                {sortedCategories.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Belum ada kategori katalog. Tambahkan di atas.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {sortedCategories.map((cat) => {
                      const count = state.catalogItems.filter(
                        (i) => i.categoryId === cat.id
                      ).length;
                      return (
                        <div
                          key={cat.id}
                          className="p-3 bg-white flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono font-bold text-[#1B5E99]">
                                #{cat.sortOrder}
                              </span>
                              <span className="text-sm font-semibold text-[#0B1B3A] truncate">
                                {cat.name}
                              </span>
                              {!cat.active && (
                                <span className="text-[10px] font-medium text-slate-400">
                                  (Nonaktif)
                                </span>
                              )}
                            </div>
                            {cat.description && (
                              <p className="text-xs text-slate-500 truncate mt-0.5">
                                {cat.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono text-slate-500">
                              {count} item
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenCategoryModal(cat)}
                            >
                              Edit
                            </Button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'category',
                                  id: cat.id,
                                  label: cat.name,
                                })
                              }
                              className="p-1.5 rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                              aria-label={`Hapus kategori ${cat.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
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
