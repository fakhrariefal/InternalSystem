import { Check, Layers, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, CardContent, Input, Label, NativeSelect, TabsContent } from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import { getCategoriesByLevel } from '../../../models/catalogModel';
import type {
  CatalogBrand,
  CatalogCategory,
  CatalogItem,
  Category,
  CompanySettings,
  Product,
  Supplier,
  SupplierCategory,
  Uom,
} from '../../../models/types';
import type { ConfirmDeletePayload } from './masterDataShared';

export interface MasterRefsTabSectionProps {
  catalogCategories: CatalogCategory[];
  l1Categories: CatalogCategory[];
  missingLegacyCats: Category[];
  effectiveBrands: CatalogBrand[];
  settingsCatalogBrands: CompanySettings['catalogBrands'];
  products: Product[];
  catalogItems: CatalogItem[];
  suppliers: Supplier[];
  supplierCategories: SupplierCategory[];
  uoms: Uom[];
  canWrite: boolean;
  canManageSupplierCats: boolean;
  canDeleteMaster: boolean;
  onMigrateLegacyCategoriesToHierarchy: ErpController['migrateLegacyCategoriesToHierarchy'];
  onSaveCatalogCategory: ErpController['saveCatalogCategory'];
  onDeleteCatalogCategory: ErpController['deleteCatalogCategory'];
  onSaveCatalogBrand: ErpController['saveCatalogBrand'];
  onDeleteCatalogBrand: ErpController['deleteCatalogBrand'];
  onSaveSupplierCategories: ErpController['saveSupplierCategories'];
  onSaveUom: ErpController['saveUom'];
  onDeleteUom: ErpController['deleteUom'];
  onRequestDelete: (payload: ConfirmDeletePayload) => void;
}

export function MasterRefsTabSection({
  catalogCategories,
  l1Categories,
  missingLegacyCats,
  effectiveBrands,
  settingsCatalogBrands,
  products,
  catalogItems,
  suppliers,
  supplierCategories,
  uoms,
  canWrite,
  canManageSupplierCats,
  canDeleteMaster,
  onMigrateLegacyCategoriesToHierarchy,
  onSaveCatalogCategory,
  onDeleteCatalogCategory,
  onSaveCatalogBrand,
  onDeleteCatalogBrand,
  onSaveSupplierCategories,
  onSaveUom,
  onDeleteUom,
  onRequestDelete,
}: MasterRefsTabSectionProps) {
  const [newUomCode, setNewUomCode] = useState('');
  const [newUomName, setNewUomName] = useState('');
  const [newSupCat, setNewSupCat] = useState('');
  const [editingSupCat, setEditingSupCat] = useState<{ original: string; value: string } | null>(null);
  const [isSavingSupCats, setIsSavingSupCats] = useState(false);
  const [hLevel, setHLevel] = useState<1 | 2 | 3>(1);
  const [hParentL1Id, setHParentL1Id] = useState('');
  const [hParentL2Id, setHParentL2Id] = useState('');
  const [hName, setHName] = useState('');
  const [hDesc, setHDesc] = useState('');
  const [hEditingId, setHEditingId] = useState<string | null>(null);
  const [hSaving, setHSaving] = useState(false);
  const [migratingLegacyCats, setMigratingLegacyCats] = useState(false);
  const hierarchyNameInputRef = useRef<HTMLInputElement | null>(null);
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandDesc, setNewBrandDesc] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);

  return (
    <TabsContent value="refs" className="space-y-5">
      {/* Row 1: Single Unified Product Category Hierarchy (L1 -> L2 -> L3) + Master Brands */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <Card className="lg:col-span-7">
          <div className="p-4 border-b border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-sm text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                Kategori Barang (Level 1 → Sub-Kategori L2 → Sub-Sub L3)
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Satu pusat pengkategorian barang untuk Form Produk Master Data, E-Katalog Admin, dan Filter Katalog Publik.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {catalogCategories.length} kategori
            </span>
          </div>
          <CardContent className="space-y-4">
            {canWrite && missingLegacyCats.length > 0 && (
              <div className="rounded-xl border border-[#1B5E99]/30 dark:border-sky-400/35 bg-[#EBF3FA] dark:bg-sky-500/15 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100">
                    Ditemukan {missingLegacyCats.length} Kategori Barang Sebelumnya
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                    {missingLegacyCats
                      .slice(0, 4)
                      .map((c) => c.name)
                      .join(', ')}
                    {missingLegacyCats.length > 4 ? `, +${missingLegacyCats.length - 4} lainnya` : ''}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={migratingLegacyCats}
                  onClick={async () => {
                    setMigratingLegacyCats(true);
                    try {
                      await onMigrateLegacyCategoriesToHierarchy();
                    } finally {
                      setMigratingLegacyCats(false);
                    }
                  }}
                  className="shrink-0"
                >
                  {migratingLegacyCats ? 'Memindahkan...' : 'Jadikan Kategori Level 1'}
                </Button>
              </div>
            )}

            {canWrite && (
              <form
                className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3.5 space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!hName.trim() || hSaving) return;
                  const parentId =
                    hLevel === 3 ? hParentL2Id : hLevel === 2 ? hParentL1Id : null;
                  if ((hLevel === 2 && !hParentL1Id) || (hLevel === 3 && !hParentL2Id)) {
                    toast.error('Pilih kategori induk untuk Sub-Kategori ini terlebih dahulu.');
                    return;
                  }
                  setHSaving(true);
                  try {
                    const existing = hEditingId
                      ? catalogCategories.find((c) => c.id === hEditingId)
                      : undefined;
                    const saved = await onSaveCatalogCategory({
                      id: hEditingId || undefined,
                      name: hName.trim(),
                      description: hDesc.trim(),
                      parentId,
                      level: hLevel,
                      sortOrder: existing?.sortOrder || catalogCategories.length + 1,
                      active: existing?.active ?? true,
                      isNew: !hEditingId,
                    });
                    if (saved) {
                      setHName('');
                      setHDesc('');
                      setHEditingId(null);
                    }
                  } finally {
                    setHSaving(false);
                  }
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100">
                    {hEditingId ? 'Edit Kategori' : 'Tambah Kategori / Sub-Kategori'}
                  </span>
                  {hEditingId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setHEditingId(null);
                        setHName('');
                        setHDesc('');
                      }}
                      className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white cursor-pointer"
                    >
                      Batal Edit
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tip: Klik <strong>+ Sub</strong> pada daftar di bawah untuk langsung tambah sub-kategori
                    </span>
                  )}
                </div>

                {/* Segmented Level Selector */}
                <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-1">
                  {(
                    [
                      { lvl: 1 as const, label: 'Level 1 · Utama' },
                      { lvl: 2 as const, label: 'Level 2 · Sub' },
                      { lvl: 3 as const, label: 'Level 3 · Sub-Sub' },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.lvl}
                      type="button"
                      disabled={Boolean(hEditingId)}
                      onClick={() => {
                        setHLevel(opt.lvl);
                        if (opt.lvl >= 2 && !hParentL1Id) {
                          const firstL1 = l1Categories[0]?.id || '';
                          setHParentL1Id(firstL1);
                          if (opt.lvl === 3 && firstL1) {
                            const firstL2 =
                              getCategoriesByLevel(catalogCategories, 2, firstL1)[0]?.id || '';
                            setHParentL2Id(firstL2);
                          }
                        } else if (opt.lvl === 3 && hParentL1Id && !hParentL2Id) {
                          const firstL2 =
                            getCategoriesByLevel(catalogCategories, 2, hParentL1Id)[0]?.id || '';
                          setHParentL2Id(firstL2);
                        }
                      }}
                      className={`py-1.5 px-2 rounded-md text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                        hLevel === opt.lvl
                          ? 'bg-[#0B1B3A] dark:bg-sky-500 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/[0.05] hover:text-[#0B1B3A] dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {hLevel >= 2 && (
                  <div className={`grid grid-cols-1 ${hLevel === 3 ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                    <div>
                      <Label className="text-[11px] text-slate-600 dark:text-slate-400">Induk Kategori Utama (Level 1)</Label>
                      <NativeSelect
                        aria-label="Induk Level 1"
                        value={hParentL1Id}
                        onChange={(e) => {
                          const l1 = e.target.value;
                          setHParentL1Id(l1);
                          const nextL2 =
                            getCategoriesByLevel(catalogCategories, 2, l1)[0]?.id || '';
                          setHParentL2Id(nextL2);
                        }}
                        className="mt-1 bg-white dark:bg-[#111827]"
                      >
                        <option value="">-- Pilih Kategori Level 1 --</option>
                        {l1Categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    {hLevel === 3 && (
                      <div>
                        <Label className="text-[11px] text-slate-600 dark:text-slate-400">Induk Sub-Kategori (Level 2)</Label>
                        <NativeSelect
                          aria-label="Induk Level 2"
                          value={hParentL2Id}
                          onChange={(e) => setHParentL2Id(e.target.value)}
                          className="mt-1 bg-white dark:bg-[#111827]"
                        >
                          <option value="">-- Pilih Sub-Kategori Level 2 --</option>
                          {getCategoriesByLevel(catalogCategories, 2, hParentL1Id).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <Input
                    ref={hierarchyNameInputRef}
                    placeholder={
                      hLevel === 1
                        ? 'Nama Kategori Utama (ex: Safety & APD)'
                        : hLevel === 2
                          ? 'Nama Sub-Kategori (ex: Pelindung Kepala)'
                          : 'Nama Sub-Sub-Kategori (ex: Helm Proyek V-Gard)'
                    }
                    value={hName}
                    onChange={(e) => setHName(e.target.value)}
                    className="sm:col-span-5 bg-white dark:bg-[#111827]"
                    required
                  />
                  <Input
                    placeholder="Deskripsi singkat (opsional)"
                    value={hDesc}
                    onChange={(e) => setHDesc(e.target.value)}
                    className="sm:col-span-5 bg-white dark:bg-[#111827]"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={hSaving || !hName.trim()}
                    className="sm:col-span-2"
                  >
                    {hSaving ? '...' : hEditingId ? 'Update' : 'Simpan'}
                  </Button>
                </div>
              </form>
            )}

            <div className="border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06]">
              {l1Categories.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada kategori barang. Tambahkan Kategori Level 1 di atas.
                </div>
              ) : (
                l1Categories.map((l1) => {
                  const l2List = getCategoriesByLevel(catalogCategories, 2, l1.id);
                  return (
                    <div key={l1.id} className="bg-white dark:bg-[#111827]">
                      <div className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-white/[0.03]">
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="px-1.5 py-0.5 rounded bg-[#0B1B3A] text-white text-[10px] font-bold">
                            L1
                          </span>
                          <span className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100 truncate">
                            {l1.name}
                          </span>
                        </div>
                        {canWrite && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setHEditingId(null);
                                setHLevel(2);
                                setHParentL1Id(l1.id);
                                setHParentL2Id('');
                                setHName('');
                                setHDesc('');
                                window.setTimeout(() => hierarchyNameInputRef.current?.focus(), 0);
                              }}
                              className="px-2 py-1 rounded text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:bg-[#EBF3FA] dark:hover:bg-sky-500/20 cursor-pointer"
                              aria-label={`Tambah sub-kategori di bawah ${l1.name}`}
                            >
                              + Sub
                            </button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setHEditingId(l1.id);
                                setHLevel(1);
                                setHName(l1.name);
                                setHDesc(l1.description || '');
                                window.setTimeout(() => hierarchyNameInputRef.current?.focus(), 0);
                              }}
                              aria-label={`Edit ${l1.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                onRequestDelete({
                                  title: 'Hapus Kategori Utama (L1)?',
                                  description: 'Hapus kategori utama dari daftar kategori barang.',
                                  detail: l1.name,
                                  onConfirm: async () => {
                                    await onDeleteCatalogCategory(l1.id);
                                  },
                                })
                              }
                              className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                              aria-label={`Hapus ${l1.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                      {l2List.map((l2) => {
                        const l3List = getCategoriesByLevel(catalogCategories, 3, l2.id);
                        return (
                          <div key={l2.id} className="border-t border-slate-100 dark:border-white/[0.06]">
                            <div className="pl-7 pr-3 py-1.5 flex items-center justify-between gap-2">
                              <div className="min-w-0 flex items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded bg-[#1B5E99]/15 text-[#1B5E99] dark:text-sky-400 text-[10px] font-bold">
                                  L2
                                </span>
                                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {l2.name}
                                </span>
                              </div>
                              {canWrite && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setHEditingId(null);
                                      setHLevel(3);
                                      setHParentL1Id(l1.id);
                                      setHParentL2Id(l2.id);
                                      setHName('');
                                      setHDesc('');
                                      window.setTimeout(() => hierarchyNameInputRef.current?.focus(), 0);
                                    }}
                                    className="px-2 py-0.5 rounded text-[11px] font-semibold text-[#1B5E99] dark:text-sky-400 hover:bg-[#EBF3FA] dark:hover:bg-sky-500/20 cursor-pointer"
                                    aria-label={`Tambah sub-sub-kategori di bawah ${l2.name}`}
                                  >
                                    + Sub
                                  </button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      setHEditingId(l2.id);
                                      setHLevel(2);
                                      setHParentL1Id(l1.id);
                                      setHName(l2.name);
                                      setHDesc(l2.description || '');
                                      window.setTimeout(() => hierarchyNameInputRef.current?.focus(), 0);
                                    }}
                                    aria-label={`Edit ${l2.name}`}
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                      onRequestDelete({
                                        title: 'Hapus Sub-Kategori (L2)?',
                                        description: 'Hapus sub-kategori ini dari hierarki.',
                                        detail: `${l1.name} › ${l2.name}`,
                                        onConfirm: async () => {
                                          await onDeleteCatalogCategory(l2.id);
                                        },
                                      })
                                    }
                                    className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                    aria-label={`Hapus ${l2.name}`}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                </div>
                              )}
                            </div>
                            {l3List.map((l3) => (
                              <div
                                key={l3.id}
                                className="pl-14 pr-3 py-1.5 border-t border-slate-50 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400 text-[10px] font-semibold">
                                    L3
                                  </span>
                                  <span className="text-slate-700 dark:text-slate-300 truncate">{l3.name}</span>
                                </div>
                                {canWrite && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setHEditingId(l3.id);
                                        setHLevel(3);
                                        setHParentL1Id(l1.id);
                                        setHParentL2Id(l2.id);
                                        setHName(l3.name);
                                        setHDesc(l3.description || '');
                                        window.setTimeout(() => hierarchyNameInputRef.current?.focus(), 0);
                                      }}
                                      aria-label={`Edit ${l3.name}`}
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        onRequestDelete({
                                          title: 'Hapus Sub-Sub-Kategori (L3)?',
                                          description: 'Hapus sub-sub-kategori ini.',
                                          detail: `${l1.name} › ${l2.name} › ${l3.name}`,
                                          onConfirm: async () => {
                                            await onDeleteCatalogCategory(l3.id);
                                          },
                                        })
                                      }
                                      className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                      aria-label={`Hapus ${l3.name}`}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        {/* Master Brand / Merek Card */}
        <Card className="lg:col-span-5">
          <div className="p-4 border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-sm text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2">
                <Tag className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
                Master Brand / Merek ({effectiveBrands.length})
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Dipakai di form Produk Master Data, E-Katalog &amp; Filter Katalog Publik.
              </p>
            </div>
          </div>
          <CardContent className="space-y-4">
            {canWrite && (
              <form
                className="space-y-2 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-3.5"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newBrandName.trim() || savingBrand) return;
                  setSavingBrand(true);
                  try {
                    const created = await onSaveCatalogBrand({
                      name: newBrandName.trim(),
                      description: newBrandDesc.trim(),
                      isNew: true,
                    });
                    if (created) {
                      setNewBrandName('');
                      setNewBrandDesc('');
                    }
                  } finally {
                    setSavingBrand(false);
                  }
                }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    placeholder="Nama Brand (ex: Schneider Electric)"
                    value={newBrandName}
                    onChange={(e) => setNewBrandName(e.target.value)}
                    className="bg-white dark:bg-[#111827]"
                    required
                  />
                  <Input
                    placeholder="Keterangan singkat (opsional)"
                    value={newBrandDesc}
                    onChange={(e) => setNewBrandDesc(e.target.value)}
                    className="bg-white dark:bg-[#111827]"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingBrand || !newBrandName.trim()}
                  className="w-full sm:w-auto"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {savingBrand ? 'Menyimpan...' : 'Tambah Brand'}
                </Button>
              </form>
            )}

            <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-96 overflow-y-auto">
              {effectiveBrands.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada brand terdaftar.
                </div>
              ) : (
                effectiveBrands.map((b) => {
                  const savedInSettings = (settingsCatalogBrands || []).some(
                    (sb) => sb.id === b.id
                  );
                  const usageCount =
                    products.filter(
                      (p) => (p.brand || '').toLowerCase() === b.name.toLowerCase()
                    ).length +
                    catalogItems.filter(
                      (i) => (i.brand || '').toLowerCase() === b.name.toLowerCase()
                    ).length;
                  return (
                    <div
                      key={b.id}
                      className="px-3 py-2.5 text-xs flex items-center justify-between gap-2 bg-white dark:bg-[#111827]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                          {b.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {b.description || `${usageCount} produk terkait`}
                        </div>
                      </div>
                      {canWrite && savedInSettings && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus brand ${b.name}`}
                          onClick={() =>
                            onRequestDelete({
                              title: 'Hapus Brand / Merek?',
                              description: 'Brand akan dihapus dari master daftar merek.',
                              detail: b.name,
                              onConfirm: async () => {
                                await onDeleteCatalogBrand(b.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Supplier Categories & Units of Measure */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        <Card>
          <div className="p-4 border-b border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-2">
            <span className="font-semibold text-sm text-[#0B1B3A] dark:text-slate-100">
              Kategori Supplier ({supplierCategories.length})
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Dropdown Registrasi Vendor</span>
          </div>
          <CardContent className="space-y-4">
            {canManageSupplierCats && (
              <form
                className="flex flex-col sm:flex-row gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = newSupCat.trim();
                  if (!clean || isSavingSupCats) return;
                  if (supplierCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
                    return;
                  }
                  setIsSavingSupCats(true);
                  try {
                    const ok = await onSaveSupplierCategories([...supplierCategories, clean]);
                    if (ok) setNewSupCat('');
                  } finally {
                    setIsSavingSupCats(false);
                  }
                }}
              >
                <Input
                  aria-label="Tambah kategori supplier baru"
                  placeholder="Contoh: Logistik / Ekspedisi"
                  value={newSupCat}
                  maxLength={80}
                  onChange={(e) => setNewSupCat(e.target.value)}
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSavingSupCats || !newSupCat.trim()}
                  className="w-full sm:w-auto shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah
                </Button>
              </form>
            )}
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-72 overflow-y-auto">
              {supplierCategories.map((cat) => {
                const isEditing = editingSupCat?.original === cat;
                const usageCount = suppliers.filter(
                  (s) => (s.vendorCategory || '').toLowerCase() === cat.toLowerCase()
                ).length;
                return (
                  <div key={cat} className="px-3 py-2.5 text-xs flex items-center justify-between gap-2">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <Input
                          aria-label={`Edit nama kategori supplier ${cat}`}
                          value={editingSupCat.value}
                          maxLength={80}
                          onChange={(e) =>
                            setEditingSupCat({ original: cat, value: e.target.value })
                          }
                          className="h-8 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="accent"
                          disabled={isSavingSupCats || !editingSupCat.value.trim()}
                          aria-label="Simpan perubahan kategori supplier"
                          onClick={async () => {
                            const trimmed = editingSupCat.value.trim();
                            if (!trimmed) return;
                            setIsSavingSupCats(true);
                            try {
                              const nextList = supplierCategories.map((item) =>
                                item === cat ? trimmed : item
                              );
                              const ok = await onSaveSupplierCategories(
                                nextList,
                                trimmed !== cat ? { from: cat, to: trimmed } : undefined
                              );
                              if (ok) setEditingSupCat(null);
                            } finally {
                              setIsSavingSupCats(false);
                            }
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label="Batal edit kategori supplier"
                          onClick={() => setEditingSupCat(null)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <span className="font-medium text-slate-900 dark:text-slate-100">{cat}</span>
                          {usageCount > 0 && (
                            <span className="ml-2 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              ({usageCount} vendor)
                            </span>
                          )}
                        </div>
                        {canManageSupplierCats && (
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit kategori supplier ${cat}`}
                              onClick={() => setEditingSupCat({ original: cat, value: cat })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={supplierCategories.length <= 1 || isSavingSupCats}
                              aria-label={`Hapus kategori supplier ${cat}`}
                              onClick={() =>
                                onRequestDelete({
                                  title: 'Hapus Kategori Supplier?',
                                  description:
                                    usageCount > 0
                                      ? `Kategori ini masih digunakan oleh ${usageCount} supplier. Kategori akan dihapus dari pilihan registrasi baru.`
                                      : 'Kategori akan dihapus dari pilihan registrasi supplier.',
                                  detail: cat,
                                  onConfirm: async () => {
                                    await onSaveSupplierCategories(
                                      supplierCategories.filter((item) => item !== cat)
                                    );
                                  },
                                })
                              }
                              className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <div className="p-4 border-b border-slate-100 dark:border-white/[0.06] font-semibold text-sm text-[#0B1B3A] dark:text-slate-100">
            Unit of Measure / Satuan ({uoms.length})
          </div>
          <CardContent className="space-y-4">
            {canWrite && (
              <form
                className="flex flex-col sm:flex-row gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newUomCode.trim() || !newUomName.trim()) return;
                  void onSaveUom({ code: newUomCode, name: newUomName });
                  setNewUomCode('');
                  setNewUomName('');
                }}
              >
                <Input
                  placeholder="Kode (ex: LTR)"
                  value={newUomCode}
                  onChange={(e) => setNewUomCode(e.target.value)}
                  className="w-full sm:w-28"
                />
                <Input
                  placeholder="Nama Satuan"
                  value={newUomName}
                  onChange={(e) => setNewUomName(e.target.value)}
                />
                <Button type="submit" size="sm" className="w-full sm:w-auto shrink-0">
                  Tambah
                </Button>
              </form>
            )}
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06] border border-slate-200 dark:border-white/[0.08] rounded-lg max-h-72 overflow-y-auto">
              {uoms.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada satuan UoM.
                </div>
              ) : (
                uoms.map((u) => (
                  <div key={u.id} className="px-3 py-2.5 text-xs flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{u.code}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-600 dark:text-slate-400">{u.name}</span>
                      {canDeleteMaster && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Hapus satuan ${u.code}`}
                          onClick={() =>
                            onRequestDelete({
                              title: 'Hapus Satuan (UoM)?',
                              description: 'Satuan UoM yang dipilih akan dihapus permanen.',
                              detail: `${u.code} — ${u.name}`,
                              onConfirm: async () => {
                                await onDeleteUom(u.id);
                              },
                            })
                          }
                          className="text-red-600 dark:text-rose-400 hover:text-red-700 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </TabsContent>
  );
}
