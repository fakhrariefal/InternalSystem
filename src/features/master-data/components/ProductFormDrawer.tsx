import { ImagePlus, Layers, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { RichTextDescriptionEditor } from '../../../components/RichTextDescriptionEditor';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { getCategoriesByLevel } from '../../../models/catalogModel';
import { richHtmlToPlainText } from '../../../models/richTextSanitizer';
import type {
  CatalogBrand,
  CatalogCategory,
  CatalogVariation,
  CurrencyCode,
  Product,
  ProductStockPolicy,
  Uom,
  Warehouse,
} from '../../../models/types';
import { compressCatalogPhotoWithStats, formatFileSizeLabel } from '../../../utils/mediaUtils';
import { sanitizeDigits } from './masterDataShared';

export interface ProductFormDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct: Product | null;
  productsCount: number;
  warehouses: Warehouse[];
  uoms: Uom[];
  catalogCategories: CatalogCategory[];
  l1Categories: CatalogCategory[];
  effectiveBrands: CatalogBrand[];
  onSaveProduct: ErpController['saveProduct'];
  onSaveCatalogBrand: ErpController['saveCatalogBrand'];
  onSaveCatalogCategory: ErpController['saveCatalogCategory'];
}

export function ProductFormDrawer({
  open,
  onOpenChange,
  editingProduct,
  productsCount,
  warehouses,
  uoms,
  catalogCategories,
  l1Categories,
  effectiveBrands,
  onSaveProduct,
  onSaveCatalogBrand,
  onSaveCatalogCategory,
}: ProductFormDrawerProps) {
  const [pSku, setPSku] = useState('');
  const [pName, setPName] = useState('');
  const [pIsService, setPIsService] = useState(false);
  const [pCatL1Id, setPCatL1Id] = useState('');
  const [pCatL2Id, setPCatL2Id] = useState('');
  const [pCatL3Id, setPCatL3Id] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pUom, setPUom] = useState(uoms[0]?.code || 'PCS');
  const [pCurr, setPCurr] = useState<CurrencyCode>('IDR');
  const [pBuy, setPBuy] = useState('0');
  const [pSell, setPSell] = useState('0');
  const [pStockPolicy, setPStockPolicy] = useState<ProductStockPolicy>('STOCKED');
  const [pLeadTimeDays, setPLeadTimeDays] = useState('7');
  const [pMin, setPMin] = useState('10');
  const [pMax, setPMax] = useState('200');
  const [pDescHtml, setPDescHtml] = useState('');
  const [pHighlights, setPHighlights] = useState('');
  const [pGalleryEntries, setPGalleryEntries] = useState<
    Array<{ id: string; url: string; file?: File; compressionBadge?: string }>
  >([]);
  const [pCompressingPhotos, setPCompressingPhotos] = useState(false);
  const [pSavingProduct, setPSavingProduct] = useState(false);
  const [pVariants, setPVariants] = useState<CatalogVariation[]>([]);
  const [quickCreateTarget, setQuickCreateTarget] = useState<'L1' | 'L2' | 'L3' | 'BRAND' | null>(null);
  const [quickCreateName, setQuickCreateName] = useState('');
  const [quickCreateSaving, setQuickCreateSaving] = useState(false);
  const productGalleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prod = editingProduct;
    setPSku(prod?.sku || `PRD-${String(productsCount + 1).padStart(3, '0')}`);
    setPName(prod?.name || '');
    setPIsService(Boolean(prod?.isService));
    const matchedL1 =
      prod?.catalogCategoryId ||
      l1Categories.find(
        (c) => c.name.toLowerCase() === (prod?.categoryName || '').toLowerCase()
      )?.id ||
      l1Categories[0]?.id ||
      '';
    setPCatL1Id(matchedL1);
    setPCatL2Id(prod?.subCategoryId || '');
    setPCatL3Id(prod?.subSubCategoryId || '');
    setPBrand(prod?.brand || '');
    setPUom(prod?.uomCode || uoms[0]?.code || 'PCS');
    setPCurr(prod?.currency || 'IDR');
    setPBuy(String(prod?.buyPrice ?? 0));
    setPSell(String(prod?.sellPrice ?? 0));
    const isSvc = Boolean(prod?.isService);
    const nextPolicy: ProductStockPolicy =
      isSvc || prod?.stockPolicy === 'NON_STOCK' ? 'NON_STOCK' : 'STOCKED';
    setPStockPolicy(nextPolicy);
    setPLeadTimeDays(String(isSvc ? 0 : (prod?.leadTimeDays ?? 7)));
    setPMin(String(isSvc || nextPolicy === 'NON_STOCK' ? 0 : (prod?.minStock ?? 10)));
    setPMax(String(isSvc || nextPolicy === 'NON_STOCK' ? 0 : (prod?.maxStock ?? 200)));
    setPDescHtml(
      prod?.descriptionHtml ||
        (prod?.description ? `<p>${prod.description}</p>` : '')
    );
    setPHighlights(prod?.highlights || '');
    const seenImgs = new Set<string>();
    const initGallery: Array<{ id: string; url: string; file?: File; compressionBadge?: string }> = [];
    for (const rawUrl of [prod?.imageUrl || '', ...(prod?.galleryImages || [])]) {
      const clean = rawUrl.trim();
      if (!clean || seenImgs.has(clean)) continue;
      seenImgs.add(clean);
      initGallery.push({ id: `img_${initGallery.length}_${Date.now()}`, url: clean });
    }
    setPGalleryEntries(initGallery);
    setPVariants(
      (prod?.variants || []).map((v, idx) => ({
        id: v.id || `var_${idx}_${Date.now()}`,
        attributeType: v.attributeType || 'Tipe',
        name: v.name || '',
        sku: v.sku || '',
      }))
    );
    setQuickCreateTarget(null);
    setQuickCreateName('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingProduct]);

  const pL2Options = useMemo(
    () => (pCatL1Id ? getCategoriesByLevel(catalogCategories, 2, pCatL1Id) : []),
    [pCatL1Id, catalogCategories]
  );
  const pL3Options = useMemo(
    () => (pCatL2Id ? getCategoriesByLevel(catalogCategories, 3, pCatL2Id) : []),
    [pCatL2Id, catalogCategories]
  );

  const handleProductPhotosSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setPCompressingPhotos(true);
    try {
      const nextEntries: Array<{ id: string; url: string; file?: File; compressionBadge?: string }> = [];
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
      setPGalleryEntries((prev) => [...prev, ...nextEntries]);
      toast.success(`${nextEntries.length} foto produk otomatis dikompresi & ditambahkan ke galeri.`);
    } catch (err) {
      toast.error(
        `Gagal memproses foto produk: ${err instanceof Error ? err.message : 'Format gambar tidak didukung'}`
      );
    } finally {
      setPCompressingPhotos(false);
    }
  };

  const handleQuickCreateHierarchyOrBrand = async () => {
    const clean = quickCreateName.trim();
    if (!clean || !quickCreateTarget) return;
    setQuickCreateSaving(true);
    try {
      if (quickCreateTarget === 'BRAND') {
        const created = await onSaveCatalogBrand({ name: clean, isNew: true });
        if (created) {
          setPBrand(created.name);
          setQuickCreateTarget(null);
          setQuickCreateName('');
        }
        return;
      }
      const level: 1 | 2 | 3 =
        quickCreateTarget === 'L3' ? 3 : quickCreateTarget === 'L2' ? 2 : 1;
      const parentId =
        level === 3 ? pCatL2Id : level === 2 ? pCatL1Id : null;
      if ((level === 2 && !pCatL1Id) || (level === 3 && !pCatL2Id)) {
        toast.error('Pilih kategori induknya terlebih dahulu.');
        return;
      }
      const created = await onSaveCatalogCategory({
        name: clean,
        description: '',
        parentId,
        level,
        sortOrder: catalogCategories.length + 1,
        active: true,
        isNew: true,
      });
      if (created) {
        if (level === 1) {
          setPCatL1Id(created.id);
          setPCatL2Id('');
          setPCatL3Id('');
        } else if (level === 2) {
          setPCatL2Id(created.id);
          setPCatL3Id('');
        } else {
          setPCatL3Id(created.id);
        }
        setQuickCreateTarget(null);
        setQuickCreateName('');
      }
    } finally {
      setQuickCreateSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" structured>
        <DialogHeader structured>
          <DialogTitle>
            {editingProduct ? 'Edit Produk / Layanan Master Data' : 'Tambah Produk / Layanan Master Data'}
          </DialogTitle>
          <DialogDescription>
            Lengkapi hierarki kategori (L1 → L2 → L3), Brand/Merek, foto galeri terkompresi otomatis, deskripsi format kaya, variasi, serta harga &amp; stok ERP.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pSku.trim() || !pName.trim()) return;
            setPSavingProduct(true);
            try {
              const defaultStocks: Record<string, number> = {};
              if (!pIsService) {
                warehouses.forEach((w) => {
                  defaultStocks[w.id] = editingProduct?.warehouseStocks[w.id] ?? 0;
                });
              }
              const coverEntry = pGalleryEntries[0];
              const restEntries = pGalleryEntries.slice(1);
              const plainFromHtml = pDescHtml ? richHtmlToPlainText(pDescHtml) : '';
              const ok = await onSaveProduct({
                isNew: !editingProduct,
                id: editingProduct?.id || '',
                sku: pSku,
                name: pName,
                categoryId: editingProduct?.categoryId || '',
                categoryName: editingProduct?.categoryName || '',
                catalogCategoryId: pCatL1Id || undefined,
                subCategoryId: pCatL2Id || null,
                subSubCategoryId: pCatL3Id || null,
                brand: pBrand,
                uomCode: pUom,
                currency: pCurr,
                buyPrice: Number(pBuy),
                sellPrice: Number(pSell),
                minStock: pIsService || pStockPolicy === 'NON_STOCK' ? 0 : Number(pMin),
                maxStock: pIsService || pStockPolicy === 'NON_STOCK' ? 0 : Number(pMax),
                stockPolicy: pIsService ? 'NON_STOCK' : pStockPolicy,
                leadTimeDays: pIsService ? 0 : Math.max(0, Math.round(Number(pLeadTimeDays) || 0)),
                isService: pIsService,
                description: plainFromHtml,
                descriptionHtml: pDescHtml,
                highlights: pHighlights,
                imageUrl: coverEntry?.file ? '' : (coverEntry?.url || ''),
                photoFile: coverEntry?.file || null,
                galleryImages: restEntries.filter((entry) => !entry.file).map((entry) => entry.url),
                galleryFiles: restEntries
                  .filter((entry) => Boolean(entry.file))
                  .map((entry) => entry.file!),
                variants: pVariants,
                warehouseStocks: defaultStocks,
                active: true,
              });
              if (ok) {
                onOpenChange(false);
              }
            } finally {
              setPSavingProduct(false);
            }
          }}
        >
          <DialogBody>
            {/* Tipe Item Segmented Switch */}
            <div className="space-y-2">
              <Label htmlFor="prd-type">Tipe Item</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPIsService(false);
                    if (pLeadTimeDays === '0' && !editingProduct?.leadTimeDays) {
                      setPLeadTimeDays('7');
                    }
                  }}
                  className={`text-left rounded-xl border px-3.5 py-2.5 transition cursor-pointer ${
                    !pIsService
                      ? 'border-[#1B5E99] bg-[#EBF3FA]/70 dark:bg-sky-500/12 ring-1 ring-[#1B5E99]/20'
                      : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">Barang Fisik (Produk)</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Bisa wajib stok gudang atau tidak wajib stok (indent) + tampil di E-Katalog
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPIsService(true);
                    setPStockPolicy('NON_STOCK');
                    setPMin('0');
                    setPMax('0');
                  }}
                  className={`text-left rounded-xl border px-3.5 py-2.5 transition cursor-pointer ${
                    pIsService
                      ? 'border-[#1B5E99] bg-[#EBF3FA]/70 dark:bg-sky-500/12 ring-1 ring-[#1B5E99]/20'
                      : 'border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">Service / Jasa</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Ongkir, jasa packing, instalasi — masuk Beban Operasional
                  </div>
                </button>
              </div>
              <NativeSelect
                id="prd-type"
                className="sr-only"
                aria-label="Tipe Item"
                value={pIsService ? 'service' : 'stock'}
                onChange={(e) => {
                  const nextIsService = e.target.value === 'service';
                  setPIsService(nextIsService);
                  if (nextIsService) {
                    setPStockPolicy('NON_STOCK');
                    setPMin('0');
                    setPMax('0');
                  }
                }}
              >
                <option value="stock">Barang Fisik (Produk — Bisa Stok Gudang atau Indent)</option>
                <option value="service">Service / Jasa (Ongkir, Packing, Jasa — Tidak Masuk Stok)</option>
              </NativeSelect>
            </div>

            {/* Section 1: Hierarki Pengkategorian & Brand */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B5E99] dark:text-sky-400 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5" />
                  Hierarki Kategori &amp; Brand Produk
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Klik + Buat Baru bila kategori/brand belum tersedia
                </span>
              </div>

              {quickCreateTarget && (
                <div className="rounded-xl border border-[#1B5E99]/30 dark:border-sky-400/35 bg-[#EBF3FA]/60 dark:bg-sky-500/12 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 shrink-0">
                    {quickCreateTarget === 'L1'
                      ? 'Tambah Kategori Utama (L1):'
                      : quickCreateTarget === 'L2'
                        ? 'Tambah Sub-Kategori (L2):'
                        : quickCreateTarget === 'L3'
                          ? 'Tambah Sub-Sub-Kategori (L3):'
                          : 'Tambah Brand / Merek Baru:'}
                  </span>
                  <Input
                    autoFocus
                    value={quickCreateName}
                    onChange={(e) => setQuickCreateName(e.target.value)}
                    placeholder={
                      quickCreateTarget === 'BRAND'
                        ? 'Contoh: Schneider Electric'
                        : 'Ketik nama kategori baru...'
                    }
                    className="bg-white dark:bg-[#111827] flex-1"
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
                      size="sm"
                      variant="ghost"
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
                {/* Level 1 */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <Label htmlFor="prd-cat-l1" className="text-xs">Kategori Utama (L1)</Label>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreateTarget('L1');
                        setQuickCreateName('');
                      }}
                      className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      + Buat Baru
                    </button>
                  </div>
                  <NativeSelect
                    id="prd-cat-l1"
                    value={pCatL1Id}
                    onChange={(e) => {
                      setPCatL1Id(e.target.value);
                      setPCatL2Id('');
                      setPCatL3Id('');
                    }}
                  >
                    <option value="">-- Pilih Level 1 --</option>
                    {l1Categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                {/* Level 2 */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <Label htmlFor="prd-cat-l2" className="text-xs">Sub-Kategori (L2)</Label>
                    <button
                      type="button"
                      disabled={!pCatL1Id}
                      onClick={() => {
                        setQuickCreateTarget('L2');
                        setQuickCreateName('');
                      }}
                      className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      + Buat Baru
                    </button>
                  </div>
                  <NativeSelect
                    id="prd-cat-l2"
                    value={pCatL2Id}
                    disabled={!pCatL1Id}
                    onChange={(e) => {
                      setPCatL2Id(e.target.value);
                      setPCatL3Id('');
                    }}
                  >
                    <option value="">-- Opsional L2 --</option>
                    {pL2Options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                {/* Level 3 */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <Label htmlFor="prd-cat-l3" className="text-xs">Sub-Sub-Kategori (L3)</Label>
                    <button
                      type="button"
                      disabled={!pCatL2Id}
                      onClick={() => {
                        setQuickCreateTarget('L3');
                        setQuickCreateName('');
                      }}
                      className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      + Buat Baru
                    </button>
                  </div>
                  <NativeSelect
                    id="prd-cat-l3"
                    value={pCatL3Id}
                    disabled={!pCatL2Id}
                    onChange={(e) => setPCatL3Id(e.target.value)}
                  >
                    <option value="">-- Opsional L3 --</option>
                    {pL3Options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                {/* Brand */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <Label htmlFor="prd-brand" className="text-xs">Brand / Merek</Label>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCreateTarget('BRAND');
                        setQuickCreateName('');
                      }}
                      className="text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      + Buat Baru
                    </button>
                  </div>
                  <NativeSelect
                    id="prd-brand"
                    value={pBrand}
                    onChange={(e) => setPBrand(e.target.value)}
                  >
                    <option value="">-- Tanpa Brand / Umum --</option>
                    {effectiveBrands.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </div>

            {/* Section 2: Identitas ERP, Harga & Stok */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="prd-sku">Kode SKU *</Label>
                <Input id="prd-sku" required value={pSku} onChange={(e) => setPSku(e.target.value)} />
              </div>
              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="prd-name">{pIsService ? 'Nama Layanan / Jasa *' : 'Nama Produk *'}</Label>
                <Input id="prd-name" required value={pName} onChange={(e) => setPName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prd-uom">Satuan (UoM)</Label>
                <NativeSelect id="prd-uom" value={pUom} onChange={(e) => setPUom(e.target.value)}>
                  {uoms.map((u) => (
                    <option key={u.id} value={u.code}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prd-curr">Mata Uang</Label>
                <NativeSelect
                  id="prd-curr"
                  value={pCurr}
                  onChange={(e) => setPCurr(e.target.value as CurrencyCode)}
                >
                  <option value="IDR">IDR</option>
                  <option value="USD">USD</option>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prd-buy">Harga Beli</Label>
                <Input
                  id="prd-buy"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={pBuy}
                  onChange={(e) => setPBuy(sanitizeDigits(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prd-sell">Harga Jual</Label>
                <Input
                  id="prd-sell"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={pSell}
                  onChange={(e) => setPSell(sanitizeDigits(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </div>
              {!pIsService && (
                <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="prd-stock-policy" className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                      Kebijakan Stok &amp; Lead Time Pengadaan
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        aria-pressed={pStockPolicy === 'STOCKED'}
                        onClick={() => {
                          setPStockPolicy('STOCKED');
                          if (pMin === '0' && !editingProduct) setPMin('10');
                          if (pMax === '0' && !editingProduct) setPMax('200');
                        }}
                        className={`text-left rounded-lg border px-3 py-2.5 transition cursor-pointer ${
                          pStockPolicy === 'STOCKED'
                            ? 'border-[#1B5E99] bg-white dark:bg-[#111827] ring-1 ring-[#1B5E99]/25'
                            : 'border-slate-200 dark:border-white/[0.08] bg-white/60 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">Wajib Stok (Inventory Rutin)</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Menjaga stok minimum gudang &amp; memicu notifikasi stok kritis jika kurang
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-pressed={pStockPolicy === 'NON_STOCK'}
                        onClick={() => {
                          setPStockPolicy('NON_STOCK');
                          setPMin('0');
                          setPMax('0');
                          if (!pLeadTimeDays || pLeadTimeDays === '0') setPLeadTimeDays('7');
                        }}
                        className={`text-left rounded-lg border px-3 py-2.5 transition cursor-pointer ${
                          pStockPolicy === 'NON_STOCK'
                            ? 'border-[#1B5E99] bg-white dark:bg-[#111827] ring-1 ring-[#1B5E99]/25'
                            : 'border-slate-200 dark:border-white/[0.08] bg-white/60 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">Tidak Wajib Stok (Indent / By Order)</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Tanpa notif stok kritis; pengadaan mengikuti lead time saat ada order
                        </div>
                      </button>
                    </div>
                  </div>

                  {pStockPolicy === 'STOCKED' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="prd-min">Stok Min</Label>
                        <Input
                          id="prd-min"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={pMin}
                          onChange={(e) => setPMin(sanitizeDigits(e.target.value))}
                          className="font-mono tabular-nums bg-white dark:bg-[#111827]"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="prd-max">Stok Maks</Label>
                        <Input
                          id="prd-max"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={pMax}
                          onChange={(e) => setPMax(sanitizeDigits(e.target.value))}
                          className="font-mono tabular-nums bg-white dark:bg-[#111827]"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="prd-leadtime">Lead Time Pengadaan (Hari)</Label>
                        <Input
                          id="prd-leadtime"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={pLeadTimeDays}
                          onChange={(e) => setPLeadTimeDays(sanitizeDigits(e.target.value))}
                          className="font-mono tabular-nums bg-white dark:bg-[#111827]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div className="space-y-1.5">
                        <Label htmlFor="prd-leadtime">Lead Time Pengadaan (Hari) *</Label>
                        <Input
                          id="prd-leadtime"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          required
                          value={pLeadTimeDays}
                          onChange={(e) => setPLeadTimeDays(sanitizeDigits(e.target.value))}
                          className="font-mono tabular-nums bg-white dark:bg-[#111827]"
                        />
                      </div>
                      <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                        Barang ini tidak wajib stok di gudang (stok boleh 0). Notifikasi{' '}
                        <strong className="text-[#0B1B3A] dark:text-slate-100">Stok Kritis / Menipis</strong> dinonaktifkan pada dashboard &amp; laporan, dan estimasi pengadaan tercatat{' '}
                        <strong className="text-[#0B1B3A] dark:text-slate-100 tabular-nums">{pLeadTimeDays || '0'} hari</strong>.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Section 3: Multi-Photo Gallery with Auto-Compression */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-1.5">
                    <ImagePlus className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
                    Galeri Foto Produk (Auto-Compress ke ~95 KB WebP/JPEG)
                  </Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Foto pertama otomatis menjadi foto sampul (#1 Cover). Mendukung upload banyak foto sekaligus.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={productGalleryInputRef}
                    id="prd-gallery-upload"
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      void handleProductPhotosSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pCompressingPhotos}
                    onClick={() => productGalleryInputRef.current?.click()}
                    className="gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {pCompressingPhotos ? 'Mengompresi...' : 'Upload Foto (Multi)'}
                  </Button>
                </div>
              </div>

              {pGalleryEntries.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {pGalleryEntries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-[4/3] bg-white dark:bg-[#111827]">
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
                            setPGalleryEntries((prev) =>
                              prev.filter((item) => item.id !== entry.id)
                            )
                          }
                          aria-label={`Hapus foto ${idx + 1}`}
                          className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-white/90 dark:bg-[#111827]/90 text-rose-600 dark:text-rose-400 flex items-center justify-center shadow hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="px-2 py-1.5 bg-white dark:bg-[#111827] border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-1 text-[10px]">
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium truncate">
                          {entry.compressionBadge || `Foto #${idx + 1}`}
                        </span>
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPGalleryEntries((prev) => {
                                const target = prev[idx];
                                return [target, ...prev.filter((_, i) => i !== idx)];
                              })
                            }
                            className="text-[#1B5E99] dark:text-sky-400 font-semibold hover:underline shrink-0 cursor-pointer"
                          >
                            Jadikan Cover
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 4: Rich Text Description + Highlights */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 space-y-3">
              <div className="space-y-1.5">
                <Label>Highlight / Spesifikasi Singkat (Opsional)</Label>
                <Input
                  value={pHighlights}
                  onChange={(e) => setPHighlights(e.target.value)}
                  placeholder="Contoh: SNI & ANSI Z89.1 · Garansi 1 Tahun · Ready Stock Cikarang"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Deskripsi Lengkap Produk (Format Kaya ala Word)</Label>
                <RichTextDescriptionEditor
                  value={pDescHtml}
                  onChange={(html) => setPDescHtml(html)}
                  ariaLabel="Deskripsi lengkap produk Master Data"
                />
              </div>
            </div>

            {/* Section 5: Variasi Produk (Warna, Ukuran, Tipe) */}
            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                    Variasi / Tipe Produk (Opsional)
                  </Label>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tambahkan variasi warna, ukuran, voltase, atau SKU varian untuk ditampilkan di E-Katalog.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setPVariants((prev) => [
                      ...prev,
                      {
                        id: `var_${Date.now()}_${prev.length}`,
                        attributeType: 'Warna',
                        name: '',
                        sku: '',
                      },
                    ])
                  }
                  className="gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Variasi
                </Button>
              </div>

              {pVariants.length > 0 && (
                <div className="space-y-2">
                  {pVariants.map((variant, vIdx) => (
                    <div
                      key={variant.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-2"
                    >
                      <Input
                        placeholder="Atribut (Warna/Ukuran)"
                        value={variant.attributeType}
                        onChange={(e) =>
                          setPVariants((prev) =>
                            prev.map((item, idx) =>
                              idx === vIdx ? { ...item, attributeType: e.target.value } : item
                            )
                          )
                        }
                        className="sm:col-span-3 bg-white dark:bg-[#111827] text-xs"
                      />
                      <Input
                        placeholder="Nama Variasi (ex: Kuning, XL, 220V)"
                        value={variant.name}
                        onChange={(e) =>
                          setPVariants((prev) =>
                            prev.map((item, idx) =>
                              idx === vIdx ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        className="sm:col-span-5 bg-white dark:bg-[#111827] text-xs"
                      />
                      <Input
                        placeholder="SKU Varian (opsional)"
                        value={variant.sku || ''}
                        onChange={(e) =>
                          setPVariants((prev) =>
                            prev.map((item, idx) =>
                              idx === vIdx ? { ...item, sku: e.target.value } : item
                            )
                          )
                        }
                        className="sm:col-span-3 bg-white dark:bg-[#111827] text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setPVariants((prev) => prev.filter((_, idx) => idx !== vIdx))
                        }
                        aria-label={`Hapus variasi ${vIdx + 1}`}
                        className="sm:col-span-1 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </DialogBody>

          <DialogFooter className="sm:justify-end">
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <Button
                type="button"
                variant="outline"
                disabled={pSavingProduct}
                onClick={() => onOpenChange(false)}
              >
                Batal
              </Button>
              <Button type="submit" variant="accent" disabled={pSavingProduct || pCompressingPhotos}>
                {pSavingProduct ? 'Menyimpan...' : 'Simpan Produk Master'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
