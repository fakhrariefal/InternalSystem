import {
  Ban,
  Check,
  CheckCircle2,
  Download,
  ImagePlus,
  Layers,
  Lock,
  Mail,
  MapPin,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { RichTextDescriptionEditor } from '../components/RichTextDescriptionEditor';
import { BulkActionBar, SelectCheckbox } from '../components/ui/BulkActions';
import {
  DensityToggleButton,
  TablePaginationBar,
} from '../components/ui/DataTableEnhancements';
import {
  Button,
  Card,
  CardContent,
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
  StatusLabel,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  computeMissingLegacyL1Categories,
  getCategoriesByLevel,
  getCategoryPathLabels,
  getEffectiveCatalogBrands,
} from '../models/catalogModel';
import {
  findSeededDummyMasterTargets,
  formatCurrency,
  getPartnerVerificationStatus,
  getTotalProductStock,
  isBuyerTopScheme,
  isLowStockProduct,
  normalizeSupplierCategories,
  resolveBuyerTermDays,
  resolveSupplierTermDays,
} from '../models/erpLogic';
import { parseMasterImportCsv } from '../models/erpUpgrades';
import {
  buildBuyerRegistrationPrintDoc,
  buildSupplierRegistrationPrintDoc,
  buildSuratJalanPrintDoc,
} from '../models/printDocumentModel';
import { ALL_ROLES, getRoleDescription, hasPermission } from '../models/rbac';
import { richHtmlToPlainText } from '../models/richTextSanitizer';
import { createInitialSeedState } from '../models/seedData';
import type {
  BuyerPaymentScheme,
  CatalogVariation,
  CurrencyCode,
  Customer,
  PartnerVerificationStatus,
  Product,
  Supplier,
  SupplierCategory,
  SupplierPaymentScheme,
  TaxPkpStatus,
  UserProfile,
  UserRole,
  Warehouse,
} from '../models/types';
import { compressCatalogPhotoWithStats, formatFileSizeLabel } from '../utils/mediaUtils';
import {
  exportBuyerRegistrationPdf,
  exportSupplierRegistrationPdf,
  exportSuratJalanPdf,
  exportTableToCsv,
} from '../services/exportService';

const TAX_PKP_OPTIONS: TaxPkpStatus[] = ['PKP', 'Non-PKP'];
const SUPPLIER_PAYMENT_SCHEMES: SupplierPaymentScheme[] = ['CBD', 'COD', 'TOP'];
const BUYER_PAYMENT_SCHEMES: BuyerPaymentScheme[] = ['CBD', 'TOP 14 Hari', 'TOP 30 Hari'];

function getVerificationTone(status: PartnerVerificationStatus): 'warning' | 'success' | 'danger' {
  switch (status) {
    case 'Verified':
      return 'success';
    case 'Blacklisted':
      return 'danger';
    default:
      return 'warning';
  }
}

function sanitizeDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function MasterDataView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const { openDetailDrawer } = useUiPreferences();
  const canWrite = hasPermission(currentUser?.role, 'master:write');
  const canWriteSupplier = hasPermission(currentUser?.role, 'supplier:write');
  const canWriteBuyer = hasPermission(currentUser?.role, 'buyer:write');
  const canApprovePartner = hasPermission(currentUser?.role, 'partner:approve');
  const isWarehouseFieldView = currentUser?.role === 'Warehouse';
  const canManageUsers = hasPermission(currentUser?.role, 'master:users');
  const canDeleteMaster = hasPermission(currentUser?.role, 'master:users');
  const showMasterActions = canWrite || canDeleteMaster;
  const showSupplierActions = !isWarehouseFieldView && (canWriteSupplier || canApprovePartner || canDeleteMaster);
  const showBuyerActions = !isWarehouseFieldView && (canWriteBuyer || canApprovePartner || canDeleteMaster);

  const [search, setSearch] = useState('');
  const [prodPage, setProdPage] = useState(1);
  const [prodPageSize, setProdPageSize] = useState(25);
  const [supPage, setSupPage] = useState(1);
  const [supPageSize, setSupPageSize] = useState(25);
  const [cusPage, setCusPage] = useState(1);
  const [cusPageSize, setCusPageSize] = useState(25);
  const [importKind, setImportKind] = useState<'products' | 'suppliers' | null>(null);
  const [importCsvText, setImportCsvText] = useState('');
  const [importBusy, setImportBusy] = useState(false);

  const [confirmDummyOpen, setConfirmDummyOpen] = useState(false);
  const [isClearingDummy, setIsClearingDummy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    description: string;
    detail: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [isConfirmDeleting, setIsConfirmDeleting] = useState(false);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [approveBuyerModalCustomer, setApproveBuyerModalCustomer] = useState<Customer | null>(null);
  const [approveBuyerStatus, setApproveBuyerStatus] = useState<PartnerVerificationStatus>('Verified');
  const [approveBuyerCreditLimit, setApproveBuyerCreditLimit] = useState('0');
  const [isApprovingBuyer, setIsApprovingBuyer] = useState(false);
  const [warehouseModalOpen, setWarehouseModalOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);

  const supplierCategories = useMemo(
    () => normalizeSupplierCategories(state.settings.supplierCategories),
    [state.settings.supplierCategories]
  );
  const canManageSupplierCats = canWrite || canWriteSupplier;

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

  const missingLegacyCats = useMemo(
    () => computeMissingLegacyL1Categories(state.categories, state.catalogCategories),
    [state.categories, state.catalogCategories]
  );

  // Product form state
  const [pSku, setPSku] = useState('');
  const [pName, setPName] = useState('');
  const [pIsService, setPIsService] = useState(false);
  const [pCatL1Id, setPCatL1Id] = useState('');
  const [pCatL2Id, setPCatL2Id] = useState('');
  const [pCatL3Id, setPCatL3Id] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pUom, setPUom] = useState(state.uoms[0]?.code || 'PCS');
  const [pCurr, setPCurr] = useState<CurrencyCode>('IDR');
  const [pBuy, setPBuy] = useState('0');
  const [pSell, setPSell] = useState('0');
  const [pMin, setPMin] = useState('10');
  const [pMax, setPMax] = useState('200');
  const [pDesc, setPDesc] = useState('');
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

  // Supplier registration form state
  const [sCode, setSCode] = useState('');
  const [sName, setSName] = useState('');
  const [sCategory, setSCategory] = useState<SupplierCategory>(supplierCategories[0] || 'Safety/MRO');
  const [sNib, setSNib] = useState('');
  const [sNpwp, setSNpwp] = useState('');
  const [sTaxStatus, setSTaxStatus] = useState<TaxPkpStatus>('PKP');
  const [sAddress, setSAddress] = useState('');
  const [sPic, setSPic] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sBank, setSBank] = useState('');
  const [sAccount, setSAccount] = useState('');
  const [sPaymentScheme, setSPaymentScheme] = useState<SupplierPaymentScheme>('TOP');
  const [sTerm, setSTerm] = useState('30');
  const [sCurr, setSCurr] = useState<CurrencyCode>('IDR');
  const [sVerificationStatus, setSVerificationStatus] = useState<PartnerVerificationStatus>('Pending');

  // Customer (Buyer) registration form state
  const [cCode, setCCode] = useState('');
  const [cName, setCName] = useState('');
  const [cNib, setCNib] = useState('');
  const [cNpwp, setCNpwp] = useState('');
  const [cTaxStatus, setCTaxStatus] = useState<TaxPkpStatus>('PKP');
  const [cBillingAddress, setCBillingAddress] = useState('');
  const [cShippingAddress, setCShippingAddress] = useState('');
  const [cPicPurchasingName, setCPicPurchasingName] = useState('');
  const [cPicPurchasingPhone, setCPicPurchasingPhone] = useState('');
  const [cPicWarehouseName, setCPicWarehouseName] = useState('');
  const [cPicWarehousePhone, setCPicWarehousePhone] = useState('');
  const [cPicFinanceName, setCPicFinanceName] = useState('');
  const [cPicFinancePhone, setCPicFinancePhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPaymentScheme, setCPaymentScheme] = useState<BuyerPaymentScheme>('CBD');
  const [cLimit, setCLimit] = useState('0');
  const [cVerificationStatus, setCVerificationStatus] = useState<PartnerVerificationStatus>('Pending');

  // Warehouse form state
  const [wCode, setWCode] = useState('');
  const [wName, setWName] = useState('');
  const [wAddress, setWAddress] = useState('');
  const [wPic, setWPic] = useState('');
  const [wPhone, setWPhone] = useState('');

  // Unified Hierarchy, Brand, Supplier Category & UOM forms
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

  // User form state
  const [uDisplayName, setUDisplayName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uDepartment, setUDepartment] = useState('');
  const [uRole, setURole] = useState<UserRole>('Purchasing');
  const [uActive, setUActive] = useState(true);

  const debouncedSearch = useDebouncedValue(search, 300);
  const q = debouncedSearch.trim().toLowerCase();

  const pL2Options = useMemo(
    () => (pCatL1Id ? getCategoriesByLevel(state.catalogCategories, 2, pCatL1Id) : []),
    [pCatL1Id, state.catalogCategories]
  );
  const pL3Options = useMemo(
    () => (pCatL2Id ? getCategoriesByLevel(state.catalogCategories, 3, pCatL2Id) : []),
    [pCatL2Id, state.catalogCategories]
  );

  const openProductForm = (prod?: Product) => {
    setEditingProduct(prod || null);
    setPSku(prod?.sku || `PRD-${String(state.products.length + 1).padStart(3, '0')}`);
    setPName(prod?.name || '');
    setPIsService(Boolean(prod?.isService));
    const matchedL1 =
      prod?.catalogCategoryId ||
      l1Categories.find(
        (c) =>
          c.name.toLowerCase() === (prod?.categoryName || '').toLowerCase()
      )?.id ||
      l1Categories[0]?.id ||
      '';
    setPCatL1Id(matchedL1);
    setPCatL2Id(prod?.subCategoryId || '');
    setPCatL3Id(prod?.subSubCategoryId || '');
    setPBrand(prod?.brand || '');
    setPUom(prod?.uomCode || state.uoms[0]?.code || 'PCS');
    setPCurr(prod?.currency || 'IDR');
    setPBuy(String(prod?.buyPrice ?? 0));
    setPSell(String(prod?.sellPrice ?? 0));
    setPMin(String(prod?.isService ? 0 : (prod?.minStock ?? 10)));
    setPMax(String(prod?.isService ? 0 : (prod?.maxStock ?? 200)));
    setPDesc(prod?.description || '');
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
    setProductModalOpen(true);
  };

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
        const created = await erp.saveCatalogBrand({ name: clean, isNew: true });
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

  const openSupplierForm = (sup?: Supplier) => {
    setEditingSupplier(sup || null);
    setSCode(sup?.code || `SUP-${String(state.suppliers.length + 1).padStart(3, '0')}`);
    setSName(sup?.name || '');
    setSCategory(sup?.vendorCategory || supplierCategories[0] || 'Safety/MRO');
    setSNib(sup?.nib || '');
    setSNpwp(sup?.npwp || '');
    setSTaxStatus(sup?.taxStatus || 'PKP');
    setSAddress(sup?.address || '');
    setSPic(sup?.contactPerson || '');
    setSPhone(sup?.phone || '');
    setSEmail(sup?.email || '');
    setSBank(sup?.bankName || '');
    setSAccount(sup?.bankAccount || '');
    const inferredScheme: SupplierPaymentScheme =
      sup?.paymentScheme || ((sup?.paymentTermDays ?? 30) > 0 ? 'TOP' : 'CBD');
    setSPaymentScheme(inferredScheme);
    setSTerm(String(sup?.paymentTermDays ?? (inferredScheme === 'TOP' ? 30 : 0)));
    setSCurr(sup?.defaultCurrency || 'IDR');
    setSVerificationStatus(
      sup ? getPartnerVerificationStatus(sup) : canApprovePartner ? 'Verified' : 'Pending'
    );
    setSupplierModalOpen(true);
  };

  const openCustomerForm = (cus?: Customer) => {
    setEditingCustomer(cus || null);
    setCCode(cus?.code || `CUS-${String(state.customers.length + 1).padStart(3, '0')}`);
    setCName(cus?.name || '');
    setCNib(cus?.nib || '');
    setCNpwp(cus?.npwp || '');
    setCTaxStatus(cus?.taxStatus || 'PKP');
    setCBillingAddress(cus?.billingAddress || cus?.address || '');
    setCShippingAddress(cus?.shippingAddress || cus?.address || '');
    setCPicPurchasingName(cus?.picPurchasingName || cus?.contactPerson || '');
    setCPicPurchasingPhone(cus?.picPurchasingPhone || cus?.phone || '');
    setCPicWarehouseName(cus?.picWarehouseName || '');
    setCPicWarehousePhone(cus?.picWarehousePhone || '');
    setCPicFinanceName(cus?.picFinanceName || '');
    setCPicFinancePhone(cus?.picFinancePhone || '');
    setCEmail(cus?.email || '');
    const inferredScheme: BuyerPaymentScheme =
      cus?.paymentScheme ||
      ((cus?.paymentTermDays ?? 0) >= 30
        ? 'TOP 30 Hari'
        : (cus?.paymentTermDays ?? 0) >= 14
          ? 'TOP 14 Hari'
          : 'CBD');
    setCPaymentScheme(inferredScheme);
    setCLimit(String(cus?.creditLimit ?? (canApprovePartner ? 100000000 : 0)));
    setCVerificationStatus(
      cus ? getPartnerVerificationStatus(cus) : canApprovePartner ? 'Verified' : 'Pending'
    );
    setCustomerModalOpen(true);
  };

  const openApproveBuyerModal = (cus: Customer) => {
    setApproveBuyerModalCustomer(cus);
    const currentStatus = getPartnerVerificationStatus(cus);
    setApproveBuyerStatus(currentStatus === 'Blacklisted' ? 'Blacklisted' : 'Verified');
    setApproveBuyerCreditLimit(
      String(cus.creditLimit > 0 ? cus.creditLimit : isBuyerTopScheme(cus) ? 100000000 : 0)
    );
  };

  const openWarehouseForm = (wh?: Warehouse) => {
    setEditingWarehouse(wh || null);
    setWCode(wh?.code || `WH-0${state.warehouses.length + 1}`);
    setWName(wh?.name || '');
    setWAddress(wh?.address || '');
    setWPic(wh?.picName || '');
    setWPhone(wh?.phone || '');
    setWarehouseModalOpen(true);
  };

  const openUserForm = (usr?: UserProfile) => {
    setEditingUser(usr || null);
    setUDisplayName(usr?.displayName || '');
    setUEmail(usr?.email || '');
    setUDepartment(usr?.department || 'Procurement');
    setURole(usr?.role || 'Purchasing');
    setUActive(usr ? usr.active : true);
    setUserModalOpen(true);
  };

  const filteredProducts = state.products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.brand || '').toLowerCase().includes(q) ||
      (p.categoryName || '').toLowerCase().includes(q) ||
      (p.subCategoryName || '').toLowerCase().includes(q) ||
      (p.subSubCategoryName || '').toLowerCase().includes(q)
  );
  const filteredSuppliers = state.suppliers.filter(
    (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
  );
  const filteredCustomers = state.customers.filter(
    (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)
  );
  const filteredUsers = state.users.filter(
    (u) =>
      !q ||
      u.displayName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.department || '').toLowerCase().includes(q)
  );

  const prodPagination = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'products',
    localItems: filteredProducts,
    page: prodPage,
    pageSize: prodPageSize,
    search,
    syncTrigger: state.products.length,
  });
  const supPagination = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'suppliers',
    localItems: filteredSuppliers,
    page: supPage,
    pageSize: supPageSize,
    search,
    syncTrigger: state.suppliers.length,
  });
  const cusPagination = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'customers',
    localItems: filteredCustomers,
    page: cusPage,
    pageSize: cusPageSize,
    search,
    syncTrigger: state.customers.length,
  });

  const importPreview = useMemo(
    () =>
      importKind
        ? parseMasterImportCsv(importCsvText, importKind)
        : { products: [], suppliers: [], errors: [] },
    [importCsvText, importKind]
  );

  const productSelection = useBulkSelection(prodPagination.items.map((p) => p.id));
  const supplierSelection = useBulkSelection(supPagination.items.map((s) => s.id));
  const customerSelection = useBulkSelection(cusPagination.items.map((c) => c.id));
  const selectableUserIds = useMemo(
    () => filteredUsers.filter((u) => u.uid !== currentUser?.uid).map((u) => u.uid),
    [currentUser?.uid, filteredUsers]
  );
  const userSelection = useBulkSelection(selectableUserIds);

  const dummyTargets = useMemo(
    () => findSeededDummyMasterTargets(state, createInitialSeedState()),
    [state]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A]">
            {tr('Master Data Korporat', 'Corporate Master Data')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            {tr(
              'Pengelolaan katalog produk, supplier, customer, lokasi gudang, dan otoritas pengguna.',
              'Manage product catalog, suppliers, customers, warehouse locations, and user access.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
            <Input
              aria-label={tr('Cari data master', 'Search master data')}
              placeholder={tr('Cari SKU, nama, kode...', 'Search SKU, name, code...')}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setProdPage(1);
                setSupPage(1);
                setCusPage(1);
              }}
              className="pl-9"
            />
          </div>
          <DensityToggleButton />
          {canDeleteMaster && dummyTargets.totalCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDummyOpen(true)}
              className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" />
              {tr('Hapus Data Dummy', 'Remove Sample Data')} ({dummyTargets.totalCount})
            </Button>
          )}
        </div>
      </div>

      <Tabs defaultValue="products">
        <TabsList>
          <TabsTrigger value="products">{tr('Produk', 'Products')} ({state.products.length})</TabsTrigger>
          <TabsTrigger value="suppliers">{tr('Supplier', 'Suppliers')} ({state.suppliers.length})</TabsTrigger>
          <TabsTrigger value="customers">{tr('Customer', 'Customers')} ({state.customers.length})</TabsTrigger>
          <TabsTrigger value="warehouses">{tr('Gudang', 'Warehouses')} ({state.warehouses.length})</TabsTrigger>
          <TabsTrigger value="refs">{tr('Kategori, Brand & Satuan', 'Categories, Brands & UoM')}</TabsTrigger>
          <TabsTrigger value="users">{tr('User & Role', 'Users & Roles')} ({state.users.length})</TabsTrigger>
        </TabsList>

        {/* PRODUCTS TAB */}
        <TabsContent value="products" className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#0B1B3A]">
              Katalog Produk ({filteredProducts.length})
            </span>
            {canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Import CSV Produk"
                  onClick={() => {
                    setImportKind('products');
                    setImportCsvText('');
                  }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV
                </Button>
                <Button type="button" size="sm" onClick={() => openProductForm()}>
                  <Plus className="h-4 w-4" />
                  Tambah Produk
                </Button>
              </div>
            )}
          </div>

          <BulkActionBar
            selectedCount={productSelection.selectedCount}
            itemLabel="produk"
            onClear={productSelection.clearSelection}
            actions={[
              {
                id: 'export-prd-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: () => {
                  const picked = prodPagination.items.filter((p) => productSelection.isSelected(p.id));
                  exportTableToCsv(
                    'Master_Produk_Terpilih',
                    ['SKU', 'Nama Produk', 'Kategori', 'Satuan', 'Mata Uang', 'Harga Beli', 'Harga Jual', 'Total Stok'],
                    picked.map((p) => [
                      p.sku,
                      p.name,
                      p.categoryName || '-',
                      p.uomCode,
                      p.currency,
                      p.buyPrice,
                      p.sellPrice,
                      p.isService ? 0 : getTotalProductStock(p),
                    ])
                  );
                  toast.success(`${picked.length} produk diekspor ke CSV.`);
                },
              },
              ...(canDeleteMaster
                ? [
                    {
                      id: 'delete-prd',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: 'Konfirmasi Hapus',
                      onClick: async () => {
                        const ids = Array.from(productSelection.selectedIds);
                        const ok = await erp.bulkDeleteProducts(ids);
                        if (ok) productSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile Products Select All + Bounded Scroll Cards */}
          {prodPagination.items.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:hidden">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={productSelection.allVisibleSelected}
                  indeterminate={productSelection.someVisibleSelected}
                  onChange={productSelection.toggleAllVisible}
                  ariaLabel="Pilih semua produk"
                />
                <span>Pilih Semua ({prodPagination.items.length})</span>
              </label>
              {productSelection.selectedCount > 0 && (
                <span className="font-semibold text-[#1B5E99]">
                  {productSelection.selectedCount} dipilih
                </span>
              )}
            </div>
          )}

          <div className="space-y-3 md:hidden">
            {prodPagination.items.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500">
                  Belum ada data produk.
                </CardContent>
              </Card>
            ) : (
              prodPagination.items.map((p) => {
                const total = getTotalProductStock(p);
                const low = isLowStockProduct(p);
                return (
                  <Card
                    key={`m_prd_${p.id}`}
                    className={productSelection.isSelected(p.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD]' : ''}
                  >
                    <CardContent className="p-4 space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <SelectCheckbox
                            checked={productSelection.isSelected(p.id)}
                            onChange={() => productSelection.toggleOne(p.id)}
                            ariaLabel={`Pilih produk ${p.name}`}
                          />
                          <button
                            type="button"
                            onClick={() => openDetailDrawer({ entityType: 'product', id: p.id })}
                            aria-label={`Buka detail ${p.name}`}
                            className="flex items-center gap-2.5 min-w-0 text-left group cursor-pointer"
                          >
                            {p.imageUrl ? (
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="h-10 w-10 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="h-10 w-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                                <Package className="h-4 w-4 text-slate-400" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-[#0B1B3A] group-hover:text-[#1B5E99] group-hover:underline truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {p.sku}
                                {p.brand ? ` · ${p.brand}` : ''}
                              </div>
                              <div className="text-[11px] text-[#1B5E99] truncate">
                                {getCategoryPathLabels(
                                  state.catalogCategories,
                                  p.catalogCategoryId,
                                  p.subCategoryId,
                                  p.subSubCategoryId,
                                  {
                                    categoryName: p.categoryName,
                                    subCategoryName: p.subCategoryName,
                                    subSubCategoryName: p.subSubCategoryName,
                                  }
                                ).join(' › ') || p.categoryName}
                              </div>
                            </div>
                          </button>
                        </div>
                        <StatusLabel
                          status={p.isService ? 'Service / Non-Stok' : low ? `Kritis (${total})` : `${total} ${p.uomCode}`}
                          tone={p.isService ? 'info' : low ? 'danger' : 'success'}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] p-2.5">
                        <div>
                          <span className="text-[10px] text-slate-500 block">Harga Beli</span>
                          <span className="font-mono font-semibold text-slate-800 tabular-nums">
                            {formatCurrency(p.buyPrice, p.currency)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">Harga Jual</span>
                          <span className="font-mono font-bold text-[#0B1B3A] tabular-nums">
                            {formatCurrency(p.sellPrice, p.currency)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-100">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Detail produk ${p.name}`}
                          onClick={() => openDetailDrawer({ entityType: 'product', id: p.id })}
                        >
                          Detail
                        </Button>
                        {canWrite && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openProductForm(p)}
                            className="flex-1"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        )}
                        {canDeleteMaster && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Hapus Produk?',
                                description: 'Data produk akan dihapus permanen dari katalog master.',
                                detail: `${p.sku} — ${p.name}`,
                                onConfirm: async () => {
                                  await erp.deleteProduct(p.id);
                                },
                              })
                            }
                            className="text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
            <TablePaginationBar
              totalItems={prodPagination.totalItems}
              currentPage={prodPagination.currentPage}
              totalPages={prodPagination.totalPages}
              pageSize={prodPagination.pageSize}
              startIndex={prodPagination.startIndex}
              endIndex={prodPagination.endIndex}
              onPageChange={setProdPage}
              onPageSizeChange={(size) => {
                setProdPageSize(size);
                setProdPage(1);
              }}
            />
          </div>

          {/* Desktop Products Table */}
          <Card className="hidden md:block">
            <div className="erp-table-scroll max-h-[540px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={productSelection.allVisibleSelected}
                        indeterminate={productSelection.someVisibleSelected}
                        onChange={productSelection.toggleAllVisible}
                        ariaLabel="Pilih semua produk"
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">SKU &amp; Nama Produk</th>
                    <th className="py-3 px-3 font-semibold">Kategori</th>
                    <th className="py-3 px-3 font-semibold text-right">Harga Beli</th>
                    <th className="py-3 px-3 font-semibold text-right">Harga Jual</th>
                    <th className="py-3 px-3 font-semibold text-right">Total Stok</th>
                    <th className="py-3 px-3 font-semibold">Status Stok</th>
                    <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {prodPagination.items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        Belum ada data produk.
                      </td>
                    </tr>
                  ) : (
                    prodPagination.items.map((p) => {
                      const total = getTotalProductStock(p);
                      const low = isLowStockProduct(p);
                      return (
                        <tr
                          key={p.id}
                          className={productSelection.isSelected(p.id) ? 'bg-[#EFF5FB]/70' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-2.5 pl-4 pr-2">
                            <SelectCheckbox
                              checked={productSelection.isSelected(p.id)}
                              onChange={() => productSelection.toggleOne(p.id)}
                              ariaLabel={`Pilih produk ${p.name}`}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => openDetailDrawer({ entityType: 'product', id: p.id })}
                              aria-label={`Buka detail ${p.name}`}
                              className="flex items-center gap-3 text-left group cursor-pointer"
                            >
                              {p.imageUrl ? (
                                <img
                                  src={p.imageUrl}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="h-9 w-9 rounded object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="h-9 w-9 rounded bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                                  <Package className="h-4 w-4 text-slate-400" />
                                </div>
                              )}
                              <div>
                                <div className="font-medium text-slate-900 group-hover:text-[#1B5E99] group-hover:underline flex items-center gap-1.5 flex-wrap">
                                  <span>{p.name}</span>
                                  {p.brand && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                                      {p.brand}
                                    </span>
                                  )}
                                  {p.isService && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#EBF3FA] text-[#154C7E] text-[10px] font-semibold">
                                      Service / Non-Stok
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {p.sku} · {p.uomCode}
                                  {(p.galleryImages?.length || 0) > 1 ? ` · ${p.galleryImages?.length} foto` : ''}
                                  {(p.variants?.length || 0) > 0 ? ` · ${p.variants?.length} varian` : ''}
                                </div>
                              </div>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            <div className="font-medium text-slate-800">
                              {getCategoryPathLabels(
                                state.catalogCategories,
                                p.catalogCategoryId,
                                p.subCategoryId,
                                p.subSubCategoryId,
                                {
                                  categoryName: p.categoryName,
                                  subCategoryName: p.subCategoryName,
                                  subSubCategoryName: p.subSubCategoryName,
                                }
                              ).join(' › ') || p.categoryName || 'Belum dikategorikan'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatCurrency(p.buyPrice, p.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium">
                            {formatCurrency(p.sellPrice, p.currency)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {p.isService ? <span className="text-slate-400">Non-Stok</span> : `${total} ${p.uomCode}`}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusLabel
                              status={p.isService ? 'Non-Stok' : low ? `Kritis (Min ${p.minStock})` : 'Aman'}
                              tone={p.isService ? 'info' : low ? 'danger' : 'success'}
                            />
                          </td>
                          <td className="sticky-action-col py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Detail produk ${p.name}`}
                              onClick={() => openDetailDrawer({ entityType: 'product', id: p.id })}
                            >
                              Detail
                            </Button>
                            {canWrite && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Edit produk ${p.name}`}
                                onClick={() => openProductForm(p)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canDeleteMaster && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus produk ${p.name}`}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Produk?',
                                    description: 'Data produk akan dihapus permanen dari katalog master.',
                                    detail: `${p.sku} — ${p.name}`,
                                    onConfirm: async () => {
                                      await erp.deleteProduct(p.id);
                                    },
                                  })
                                }
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <TablePaginationBar
              totalItems={prodPagination.totalItems}
              currentPage={prodPagination.currentPage}
              totalPages={prodPagination.totalPages}
              pageSize={prodPagination.pageSize}
              startIndex={prodPagination.startIndex}
              endIndex={prodPagination.endIndex}
              onPageChange={setProdPage}
              onPageSizeChange={(size) => {
                setProdPageSize(size);
                setProdPage(1);
              }}
            />
          </Card>
        </TabsContent>

        {/* SUPPLIERS TAB */}
        <TabsContent value="suppliers" className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-sm font-semibold text-[#0B1B3A] block">
                {tr('Daftar Supplier', 'Supplier Directory')} ({filteredSuppliers.length})
              </span>
              {!isWarehouseFieldView && (
                <p className="text-[11px] text-slate-500">
                  {canApprovePartner
                    ? 'Sebagai Admin (Direktur), Anda memiliki kendali penuh tombol Approve (Verified) / Blacklist supplier.'
                    : 'Staff Purchasing dapat mendaftarkan supplier baru (status awal Pending). Transaksi tempo / nilai > Rp 10 jt menunggu Approve Admin.'}
                </p>
              )}
            </div>
            {canWriteSupplier && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Import CSV Supplier"
                  onClick={() => {
                    setImportKind('suppliers');
                    setImportCsvText('');
                  }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV
                </Button>
                <Button type="button" size="sm" onClick={() => openSupplierForm()} className="w-full sm:w-auto shrink-0">
                  <Plus className="h-4 w-4" />
                  Registrasi Supplier
                </Button>
              </div>
            )}
          </div>

          {isWarehouseFieldView && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
              <Lock className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Mode Gudang / Operasional (Read-Only):</span> Informasi legalitas pajak (NPWP/NIB), rekening bank, dan syarat pembayaran disembunyikan untuk keamanan finansial.
              </div>
            </div>
          )}

          <BulkActionBar
            selectedCount={supplierSelection.selectedCount}
            itemLabel="supplier"
            onClear={supplierSelection.clearSelection}
            actions={[
              {
                id: 'export-sup-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: () => {
                  const picked = filteredSuppliers.filter((s) => supplierSelection.isSelected(s.id));
                  if (isWarehouseFieldView) {
                    exportTableToCsv(
                      'Supplier_Lapangan_Terpilih',
                      ['Kode', 'Nama Supplier', 'Kategori', 'PIC', 'Telepon', 'Alamat'],
                      picked.map((s) => [s.code, s.name, s.vendorCategory || '-', s.contactPerson || '-', s.phone || '-', s.address || '-'])
                    );
                  } else {
                    exportTableToCsv(
                      'Master_Supplier_Terpilih',
                      ['Kode', 'Nama Supplier', 'Kategori', 'Status', 'NPWP', 'Bank', 'No Rekening', 'Syarat Bayar'],
                      picked.map((s) => [
                        s.code,
                        s.name,
                        s.vendorCategory || '-',
                        getPartnerVerificationStatus(s),
                        s.npwp || '-',
                        s.bankName || '-',
                        s.bankAccount || '-',
                        s.paymentScheme || `TOP ${s.paymentTermDays} Hari`,
                      ])
                    );
                  }
                  toast.success(`${picked.length} supplier diekspor ke CSV.`);
                },
              },
              ...(canApprovePartner
                ? [
                    {
                      id: 'approve-sup',
                      label: 'Approve Terpilih',
                      icon: <ShieldCheck className="h-3.5 w-3.5" />,
                      variant: 'accent' as const,
                      onClick: async () => {
                        const pendingIds = filteredSuppliers
                          .filter(
                            (s) =>
                              supplierSelection.isSelected(s.id) &&
                              getPartnerVerificationStatus(s) !== 'Verified'
                          )
                          .map((s) => s.id);
                        if (pendingIds.length === 0) {
                          toast.info('Semua supplier terpilih sudah berstatus Verified.');
                          return;
                        }
                        const ok = await erp.bulkVerifySuppliers(pendingIds, 'Verified');
                        if (ok) supplierSelection.clearSelection();
                      },
                    },
                  ]
                : []),
              ...(canDeleteMaster
                ? [
                    {
                      id: 'delete-sup',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: 'Konfirmasi Hapus',
                      onClick: async () => {
                        const ids = Array.from(supplierSelection.selectedIds);
                        const ok = await erp.bulkDeleteSuppliers(ids);
                        if (ok) supplierSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile Suppliers Select All + Bounded Scroll Cards */}
          {supPagination.items.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:hidden">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={supplierSelection.allVisibleSelected}
                  indeterminate={supplierSelection.someVisibleSelected}
                  onChange={supplierSelection.toggleAllVisible}
                  ariaLabel="Pilih semua supplier"
                />
                <span>Pilih Semua ({supPagination.items.length})</span>
              </label>
              {supplierSelection.selectedCount > 0 && (
                <span className="font-semibold text-[#1B5E99]">
                  {supplierSelection.selectedCount} dipilih
                </span>
              )}
            </div>
          )}

          <div className="space-y-3 md:hidden">
            {supPagination.items.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500">
                  Belum ada data supplier.
                </CardContent>
              </Card>
            ) : (
              supPagination.items.map((s) => {
                const vStatus = getPartnerVerificationStatus(s);
                const schemeLabel =
                  s.paymentScheme === 'CBD' || s.paymentScheme === 'COD'
                    ? s.paymentScheme
                    : `TOP · NET ${s.paymentTermDays} Hari`;
                return (
                  <Card
                    key={`m_sup_${s.id}`}
                    className={supplierSelection.isSelected(s.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD]' : ''}
                  >
                    <CardContent className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <SelectCheckbox
                            checked={supplierSelection.isSelected(s.id)}
                            onChange={() => supplierSelection.toggleOne(s.id)}
                            ariaLabel={`Pilih supplier ${s.name}`}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0B1B3A] text-sm">{s.name}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {s.code} · {s.vendorCategory || 'Safety/MRO'}
                            </div>
                          </div>
                        </div>
                        {!isWarehouseFieldView && (
                          <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                        )}
                      </div>

                      <div className="rounded-lg bg-[#F4F7FB] p-2.5 space-y-1 text-[11px]">
                        <div>
                          PIC: <span className="font-medium text-slate-800">{s.contactPerson || '-'}</span> · {s.phone || '-'}
                        </div>
                        <div className="text-slate-600">{s.address || '-'}</div>
                        {!isWarehouseFieldView && (
                          <>
                            <div className="font-mono text-slate-600 pt-0.5">
                              NIB: {s.nib || '-'} · NPWP: {s.npwp || '-'} ({s.taxStatus || 'PKP'})
                            </div>
                            <div>
                              Bank: {s.bankName || '-'} ({s.bankAccount || '-'})
                            </div>
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-slate-500">Syarat Pembayaran</span>
                              <span className="font-semibold text-[#0B1B3A]">
                                {schemeLabel} ({s.defaultCurrency})
                              </span>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Detail supplier ${s.name}`}
                          onClick={() => openDetailDrawer({ entityType: 'supplier', id: s.id })}
                        >
                          Detail
                        </Button>
                        {!isWarehouseFieldView && vStatus === 'Verified' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              openPrintPreview(
                                buildSupplierRegistrationPrintDoc(s, state.settings),
                                () => exportSupplierRegistrationPdf(s, state.settings)
                              )
                            }
                            className="border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Cetak Preview
                          </Button>
                        )}
                        {canApprovePartner && vStatus !== 'Verified' && (
                          <Button
                            type="button"
                            variant="accent"
                            size="sm"
                            onClick={() => void erp.verifySupplier(s.id, 'Verified')}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                        )}
                        {canApprovePartner && vStatus !== 'Blacklisted' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void erp.verifySupplier(s.id, 'Blacklisted')}
                            className="border-red-200 text-red-700 hover:bg-red-50"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Blacklist
                          </Button>
                        )}
                        {canWriteSupplier && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => openSupplierForm(s)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        )}
                        {canDeleteMaster && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Hapus Supplier?',
                                description: 'Data supplier yang dipilih akan dihapus permanen.',
                                detail: `${s.code} — ${s.name}`,
                                onConfirm: async () => {
                                  await erp.deleteSupplier(s.id);
                                },
                              })
                            }
                            className="text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
            <TablePaginationBar
              totalItems={supPagination.totalItems}
              currentPage={supPagination.currentPage}
              totalPages={supPagination.totalPages}
              pageSize={supPagination.pageSize}
              startIndex={supPagination.startIndex}
              endIndex={supPagination.endIndex}
              onPageChange={setSupPage}
              onPageSizeChange={(size) => {
                setSupPageSize(size);
                setSupPage(1);
              }}
            />
          </div>

          {/* Desktop Suppliers Table */}
          <Card className="hidden md:block">
            <div className="erp-table-scroll max-h-[540px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={supplierSelection.allVisibleSelected}
                        indeterminate={supplierSelection.someVisibleSelected}
                        onChange={supplierSelection.toggleAllVisible}
                        ariaLabel="Pilih semua supplier"
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">Supplier &amp; Kategori</th>
                    <th className="py-3 px-3 font-semibold">
                      {isWarehouseFieldView ? 'Kontak & Alamat' : 'Legalitas & Pajak'}
                    </th>
                    {!isWarehouseFieldView && <th className="py-3 px-3 font-semibold">Rekening Bank</th>}
                    {!isWarehouseFieldView && <th className="py-3 px-3 font-semibold">Syarat Bayar</th>}
                    {!isWarehouseFieldView && <th className="py-3 px-3 font-semibold">Status Verifikasi</th>}
                    <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supPagination.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isWarehouseFieldView ? 4 : 7}
                        className="py-8 text-center text-slate-500"
                      >
                        Belum ada data supplier.
                      </td>
                    </tr>
                  ) : (
                    supPagination.items.map((s) => {
                      const vStatus = getPartnerVerificationStatus(s);
                      const schemeLabel =
                        s.paymentScheme === 'CBD' || s.paymentScheme === 'COD'
                          ? s.paymentScheme
                          : `TOP · NET ${s.paymentTermDays} Hari`;
                      return (
                        <tr
                          key={s.id}
                          className={`align-top ${supplierSelection.isSelected(s.id) ? 'bg-[#EFF5FB]/70' : 'hover:bg-slate-50/70'}`}
                        >
                          <td className="py-3 pl-4 pr-2">
                            <SelectCheckbox
                              checked={supplierSelection.isSelected(s.id)}
                              onChange={() => supplierSelection.toggleOne(s.id)}
                              ariaLabel={`Pilih supplier ${s.name}`}
                            />
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-medium text-slate-900">{s.name}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {s.code} · {s.vendorCategory || 'Safety/MRO'}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {s.contactPerson || '-'} · {s.phone || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {isWarehouseFieldView ? (
                              <div>{s.address || '-'}</div>
                            ) : (
                              <div className="space-y-1">
                                <div className="text-[11px]">
                                  <span className="font-semibold text-[#0B1B3A]">{s.taxStatus || 'PKP'}</span> ·{' '}
                                  <span className="font-mono">NPWP: {s.npwp || '-'}</span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">NIB: {s.nib || '-'}</div>
                              </div>
                            )}
                          </td>
                          {!isWarehouseFieldView && (
                            <td className="py-3 px-3 text-slate-600">
                              <div className="font-medium text-slate-800">{s.bankName || '-'}</div>
                              <div className="text-[11px] font-mono text-slate-500">{s.bankAccount || '-'}</div>
                            </td>
                          )}
                          {!isWarehouseFieldView && (
                            <td className="py-3 px-3 tabular-nums">
                              <div className="font-medium text-slate-900">{schemeLabel}</div>
                              <div className="text-[11px] font-mono text-slate-500">{s.defaultCurrency}</div>
                            </td>
                          )}
                          {!isWarehouseFieldView && (
                            <td className="py-3 px-3">
                              <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                            </td>
                          )}
                          <td className="sticky-action-col py-3 px-4 text-right space-x-1 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Detail supplier ${s.name}`}
                              onClick={() => openDetailDrawer({ entityType: 'supplier', id: s.id })}
                            >
                              Detail
                            </Button>
                            {!isWarehouseFieldView && vStatus === 'Verified' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  openPrintPreview(
                                    buildSupplierRegistrationPrintDoc(s, state.settings),
                                    () => exportSupplierRegistrationPdf(s, state.settings)
                                  )
                                }
                                aria-label={`Cetak bukti registrasi supplier ${s.name}`}
                                className="border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Cetak Preview
                              </Button>
                            )}
                            {canApprovePartner && vStatus !== 'Verified' && (
                              <Button
                                type="button"
                                variant="accent"
                                size="sm"
                                onClick={() => void erp.verifySupplier(s.id, 'Verified')}
                                aria-label={`Approve supplier ${s.name}`}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Approve
                              </Button>
                            )}
                            {canApprovePartner && vStatus !== 'Blacklisted' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void erp.verifySupplier(s.id, 'Blacklisted')}
                                aria-label={`Blacklist supplier ${s.name}`}
                                className="border-red-200 text-red-700 hover:bg-red-50"
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canWriteSupplier && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Edit supplier ${s.name}`}
                                onClick={() => openSupplierForm(s)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canDeleteMaster && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus supplier ${s.name}`}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Supplier?',
                                    description: 'Data supplier yang dipilih akan dihapus permanen.',
                                    detail: `${s.code} — ${s.name}`,
                                    onConfirm: async () => {
                                      await erp.deleteSupplier(s.id);
                                    },
                                  })
                                }
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <TablePaginationBar
              totalItems={supPagination.totalItems}
              currentPage={supPagination.currentPage}
              totalPages={supPagination.totalPages}
              pageSize={supPagination.pageSize}
              startIndex={supPagination.startIndex}
              endIndex={supPagination.endIndex}
              onPageChange={setSupPage}
              onPageSizeChange={(size) => {
                setSupPageSize(size);
                setSupPage(1);
              }}
            />
          </Card>
        </TabsContent>

        {/* CUSTOMERS (BUYER) TAB */}
        <TabsContent value="customers" className="space-y-3">
          {isWarehouseFieldView ? (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-semibold text-[#0B1B3A] block">
                    Alamat Pengiriman &amp; Kontak PIC Lapangan ({filteredCustomers.length})
                  </span>
                  <p className="text-[11px] text-slate-600">
                    Akses Read-Only khusus Role Gudang / Operasional untuk pencetakan Surat Jalan.
                  </p>
                </div>
                <StatusLabel status="Read-Only Surat Jalan" tone="info" />
              </div>

              <div className="rounded-xl border border-[#BFD9EF] bg-[#EBF3FA]/60 p-3.5 text-xs text-[#0B1B3A] flex items-start gap-2.5">
                <MapPin className="h-4 w-4 text-[#1B5E99] shrink-0 mt-0.5" />
                <div>
                  Hanya menampilkan <strong>Alamat Kirim</strong> dan <strong>Kontak PIC Gudang/Lapangan</strong> untuk keperluan logistik &amp; Surat Jalan. Data NPWP, NIB, Credit Limit, dan histori tagihan dibatasi.
                </div>
              </div>

              {/* Mobile Warehouse Read-Only Customer Cards */}
              <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
                {filteredCustomers.map((c) => {
                  const latestSo =
                    state.salesOrders.find((so) => so.customerId === c.id && so.status !== 'Draft') ||
                    state.salesOrders.find((so) => so.customerId === c.id);
                  return (
                    <Card key={`m_wh_cus_${c.id}`}>
                      <CardContent className="p-4 space-y-2.5 text-xs">
                        <div>
                          <div className="font-semibold text-[#0B1B3A] text-sm">{c.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">{c.code}</div>
                        </div>
                        <div className="rounded-lg bg-[#F4F7FB] p-2.5 space-y-1.5 text-[11px]">
                          <div>
                            <span className="text-slate-500 block font-medium">Alamat Pengiriman:</span>
                            <span className="text-slate-800">{c.shippingAddress || c.address || '-'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block font-medium">PIC Lapangan / Gudang:</span>
                            <span className="font-semibold text-[#0B1B3A]">
                              {c.picWarehouseName || c.contactPerson || '-'}
                            </span>{' '}
                            · {c.picWarehousePhone || c.phone || '-'}
                          </div>
                        </div>
                        {latestSo ? (
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="w-full"
                              onClick={() => {
                                const wh = state.warehouses.find((w) => w.id === latestSo.warehouseId);
                                openPrintPreview(
                                  buildSuratJalanPrintDoc(latestSo, state.settings, c, wh),
                                  () => exportSuratJalanPdf(latestSo, state.settings, c, wh)
                                );
                              }}
                            >
                              <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                              Cetak Preview ({latestSo.soNumber})
                            </Button>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 text-center py-1">
                            Belum ada Sales Order aktif untuk cetak Surat Jalan.
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {/* Desktop Warehouse Read-Only Customer Table */}
              <Card className="hidden md:block">
                <div className="max-h-[500px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Kode &amp; Buyer</th>
                        <th className="py-3 px-3 font-semibold">Alamat Pengiriman (Drop Point)</th>
                        <th className="py-3 px-3 font-semibold">PIC Lapangan / Gudang</th>
                        <th className="py-3 px-4 font-semibold text-right">Cetak Surat Jalan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCustomers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-slate-500">
                            Belum ada data buyer.
                          </td>
                        </tr>
                      ) : (
                        filteredCustomers.map((c) => {
                          const latestSo =
                            state.salesOrders.find((so) => so.customerId === c.id && so.status !== 'Draft') ||
                            state.salesOrders.find((so) => so.customerId === c.id);
                          return (
                            <tr key={`wh_cus_${c.id}`} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-900">{c.name}</div>
                                <div className="text-[11px] font-mono text-slate-500">{c.code}</div>
                              </td>
                              <td className="py-3 px-3 text-slate-700 max-w-md">
                                {c.shippingAddress || c.address || '-'}
                              </td>
                              <td className="py-3 px-3 text-slate-700">
                                <div className="font-medium text-[#0B1B3A]">
                                  {c.picWarehouseName || c.contactPerson || '-'}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {c.picWarehousePhone || c.phone || '-'}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                {latestSo ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      const wh = state.warehouses.find((w) => w.id === latestSo.warehouseId);
                                      openPrintPreview(
                                        buildSuratJalanPrintDoc(latestSo, state.settings, c, wh),
                                        () => exportSuratJalanPdf(latestSo, state.settings, c, wh)
                                      );
                                    }}
                                  >
                                    <Printer className="h-3.5 w-3.5 text-[#0B1B3A]" />
                                    Cetak Preview ({latestSo.soNumber})
                                  </Button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Belum ada SO</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-sm font-semibold text-[#0B1B3A] block">
                    Daftar Buyer / Klien B2B ({filteredCustomers.length})
                  </span>
                  <p className="text-[11px] text-slate-500">
                    {canApprovePartner
                      ? 'Sebagai Admin (Direktur), klik Approve & Limit untuk memverifikasi buyer tempo (TOP) dan mengisi Credit Limit.'
                      : 'Pengajuan Buyer skema TOP wajib mencantumkan nomor NIB & NPWP; Credit Limit diisi & disetujui oleh role Admin (Direktur).'}
                  </p>
                </div>
                {canWriteBuyer && (
                  <Button type="button" size="sm" onClick={() => openCustomerForm()} className="w-full sm:w-auto shrink-0">
                    <Plus className="h-4 w-4" />
                    Registrasi Buyer
                  </Button>
                )}
              </div>

              <BulkActionBar
                selectedCount={customerSelection.selectedCount}
                itemLabel="buyer"
                onClear={customerSelection.clearSelection}
                actions={[
                  {
                    id: 'export-cus-csv',
                    label: 'Export Terpilih CSV',
                    icon: <Download className="h-3.5 w-3.5" />,
                    variant: 'outline',
                    onClick: () => {
                      const picked = filteredCustomers.filter((c) => customerSelection.isSelected(c.id));
                      exportTableToCsv(
                        'Master_Buyer_Terpilih',
                        ['Kode', 'Nama Buyer', 'Skema Bayar', 'Limit Kredit (IDR)', 'Status', 'NPWP', 'NIB', 'Alamat Kirim'],
                        picked.map((c) => [
                          c.code,
                          c.name,
                          c.paymentScheme || `TOP ${c.paymentTermDays} Hari`,
                          c.creditLimit || 0,
                          getPartnerVerificationStatus(c),
                          c.npwp || '-',
                          c.nib || '-',
                          c.shippingAddress || c.address || '-',
                        ])
                      );
                      toast.success(`${picked.length} buyer diekspor ke CSV.`);
                    },
                  },
                  ...(canDeleteMaster
                    ? [
                        {
                          id: 'delete-cus',
                          label: 'Hapus Terpilih',
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          variant: 'destructive' as const,
                          requiresConfirm: true,
                          confirmLabel: 'Konfirmasi Hapus',
                          onClick: async () => {
                            const ids = Array.from(customerSelection.selectedIds);
                            const ok = await erp.bulkDeleteCustomers(ids);
                            if (ok) customerSelection.clearSelection();
                          },
                        },
                      ]
                    : []),
                ]}
              />

              {/* Mobile Customers Select All + Bounded Scroll Cards */}
              {cusPagination.items.length > 0 && (
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:hidden">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <SelectCheckbox
                      checked={customerSelection.allVisibleSelected}
                      indeterminate={customerSelection.someVisibleSelected}
                      onChange={customerSelection.toggleAllVisible}
                      ariaLabel="Pilih semua buyer"
                    />
                    <span>Pilih Semua ({cusPagination.items.length})</span>
                  </label>
                  {customerSelection.selectedCount > 0 && (
                    <span className="font-semibold text-[#1B5E99]">
                      {customerSelection.selectedCount} dipilih
                    </span>
                  )}
                </div>
              )}

              <div className="space-y-3 md:hidden">
                {cusPagination.items.length === 0 ? (
                  <Card>
                    <CardContent className="py-8 text-center text-xs text-slate-500">
                      Belum ada data buyer.
                    </CardContent>
                  </Card>
                ) : (
                  cusPagination.items.map((c) => {
                    const vStatus = getPartnerVerificationStatus(c);
                    const schemeLabel =
                      c.paymentScheme ||
                      (c.paymentTermDays >= 30
                        ? 'TOP 30 Hari'
                        : c.paymentTermDays >= 14
                          ? 'TOP 14 Hari'
                          : 'CBD');
                    return (
                      <Card
                        key={`m_cus_${c.id}`}
                        className={customerSelection.isSelected(c.id) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD]' : ''}
                      >
                        <CardContent className="p-4 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <SelectCheckbox
                                checked={customerSelection.isSelected(c.id)}
                                onChange={() => customerSelection.toggleOne(c.id)}
                                ariaLabel={`Pilih buyer ${c.name}`}
                                className="mt-0.5"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-[#0B1B3A] text-sm">{c.name}</div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {c.code} · {c.taxStatus || 'PKP'} · {schemeLabel}
                                </div>
                              </div>
                            </div>
                            <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                          </div>
                          <div className="rounded-lg bg-[#F4F7FB] p-2.5 space-y-1 text-[11px]">
                            <div>
                              <span className="text-slate-500">Purchasing:</span>{' '}
                              <span className="font-medium text-slate-800">
                                {c.picPurchasingName || c.contactPerson || '-'}
                              </span>{' '}
                              ({c.picPurchasingPhone || c.phone || '-'})
                            </div>
                            <div>
                              <span className="text-slate-500">Gudang:</span>{' '}
                              {c.picWarehouseName || '-'} ({c.picWarehousePhone || '-'})
                            </div>
                            <div>
                              <span className="text-slate-500">Finance:</span>{' '}
                              {c.picFinanceName || '-'} ({c.picFinancePhone || '-'})
                            </div>
                            <div className="text-slate-600 pt-0.5">
                              Alamat Kirim: {c.shippingAddress || c.address || '-'}
                            </div>
                            <div className="font-mono text-slate-500">
                              NIB: {c.nib || '-'} · NPWP: {c.npwp || '-'}
                            </div>
                            <div className="flex justify-between pt-1">
                              <span className="text-slate-500">Credit Limit (Admin)</span>
                              <span className="font-mono font-bold text-[#0B1B3A]">
                                {formatCurrency(c.creditLimit, 'IDR')}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Detail customer ${c.name}`}
                              onClick={() => openDetailDrawer({ entityType: 'customer', id: c.id })}
                            >
                              Detail
                            </Button>
                            {vStatus === 'Verified' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  openPrintPreview(
                                    buildBuyerRegistrationPrintDoc(c, state.settings),
                                    () => exportBuyerRegistrationPdf(c, state.settings)
                                  )
                                }
                                className="border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Cetak Preview
                              </Button>
                            )}
                            {canApprovePartner && (
                              <Button
                                type="button"
                                variant="accent"
                                size="sm"
                                onClick={() => openApproveBuyerModal(c)}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {vStatus === 'Verified' ? 'Atur Limit' : 'Approve & Limit'}
                              </Button>
                            )}
                            {canWriteBuyer && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="flex-1"
                                onClick={() => openCustomerForm(c)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                            )}
                            {canDeleteMaster && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Buyer?',
                                    description: 'Data buyer B2B yang dipilih akan dihapus permanen.',
                                    detail: `${c.code} — ${c.name}`,
                                    onConfirm: async () => {
                                      await erp.deleteCustomer(c.id);
                                    },
                                  })
                                }
                                className="text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Hapus
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })
                )}
                <TablePaginationBar
                  totalItems={cusPagination.totalItems}
                  currentPage={cusPagination.currentPage}
                  totalPages={cusPagination.totalPages}
                  pageSize={cusPagination.pageSize}
                  startIndex={cusPagination.startIndex}
                  endIndex={cusPagination.endIndex}
                  onPageChange={setCusPage}
                  onPageSizeChange={(size) => {
                    setCusPageSize(size);
                    setCusPage(1);
                  }}
                />
              </div>

              {/* Desktop Customers Table */}
              <Card className="hidden md:block">
                <div className="erp-table-scroll max-h-[540px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                      <tr>
                        <th className="py-3 pl-4 pr-2 w-10">
                          <SelectCheckbox
                            checked={customerSelection.allVisibleSelected}
                            indeterminate={customerSelection.someVisibleSelected}
                            onChange={customerSelection.toggleAllVisible}
                            ariaLabel="Pilih semua buyer"
                          />
                        </th>
                        <th className="py-3 px-3 font-semibold">Buyer &amp; Alamat</th>
                        <th className="py-3 px-3 font-semibold">3 Kontak PIC (Purch/Gudang/Fin)</th>
                        <th className="py-3 px-3 font-semibold">NPWP &amp; NIB</th>
                        <th className="py-3 px-3 font-semibold text-right">Skema &amp; Credit Limit</th>
                        <th className="py-3 px-3 font-semibold">Status</th>
                        <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cusPagination.items.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            Belum ada data buyer.
                          </td>
                        </tr>
                      ) : (
                        cusPagination.items.map((c) => {
                          const vStatus = getPartnerVerificationStatus(c);
                          const schemeLabel =
                            c.paymentScheme ||
                            (c.paymentTermDays >= 30
                              ? 'TOP 30 Hari'
                              : c.paymentTermDays >= 14
                                ? 'TOP 14 Hari'
                                : 'CBD');
                          return (
                            <tr
                              key={c.id}
                              className={`align-top ${customerSelection.isSelected(c.id) ? 'bg-[#EFF5FB]/70' : 'hover:bg-slate-50/70'}`}
                            >
                              <td className="py-3 pl-4 pr-2">
                                <SelectCheckbox
                                  checked={customerSelection.isSelected(c.id)}
                                  onChange={() => customerSelection.toggleOne(c.id)}
                                  ariaLabel={`Pilih buyer ${c.name}`}
                                />
                              </td>
                              <td className="py-3 px-3 max-w-[260px]">
                                <div className="font-medium text-slate-900">{c.name}</div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {c.code} · {c.taxStatus || 'PKP'}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                                  <span className="font-medium text-slate-700">Kirim:</span>{' '}
                                  {c.shippingAddress || c.address || '-'}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-slate-600 space-y-0.5 text-[11px]">
                                <div>
                                  <span className="font-semibold text-slate-800">Purch:</span>{' '}
                                  {c.picPurchasingName || c.contactPerson || '-'} · {c.picPurchasingPhone || c.phone || '-'}
                                </div>
                                <div>
                                  <span className="font-semibold text-slate-800">Gudang:</span>{' '}
                                  {c.picWarehouseName || '-'} · {c.picWarehousePhone || '-'}
                                </div>
                                <div>
                                  <span className="font-semibold text-slate-800">Finance:</span>{' '}
                                  {c.picFinanceName || '-'} · {c.picFinancePhone || '-'}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-[11px] text-slate-600 space-y-1">
                                <div className="font-mono">NPWP: {c.npwp || '-'}</div>
                                <div className="font-mono text-slate-500">NIB: {c.nib || '-'}</div>
                              </td>
                              <td className="py-3 px-3 text-right">
                                <div className="font-semibold text-[#0B1B3A]">{schemeLabel}</div>
                                <div className="text-[11px] font-mono tabular-nums font-bold text-slate-800 mt-0.5">
                                  {c.creditLimit > 0
                                    ? formatCurrency(c.creditLimit, 'IDR')
                                    : isBuyerTopScheme(c)
                                      ? 'Menunggu Admin'
                                      : formatCurrency(0, 'IDR')}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <StatusLabel status={vStatus} tone={getVerificationTone(vStatus)} />
                              </td>
                              <td className="sticky-action-col py-3 px-4 text-right space-x-1 whitespace-nowrap">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  aria-label={`Detail customer ${c.name}`}
                                  onClick={() => openDetailDrawer({ entityType: 'customer', id: c.id })}
                                >
                                  Detail
                                </Button>
                                {vStatus === 'Verified' && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      openPrintPreview(
                                        buildBuyerRegistrationPrintDoc(c, state.settings),
                                        () => exportBuyerRegistrationPdf(c, state.settings)
                                      )
                                    }
                                    aria-label={`Cetak bukti registrasi buyer ${c.name}`}
                                    className="border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                                  >
                                    <Printer className="h-3.5 w-3.5" />
                                    Cetak Preview
                                  </Button>
                                )}
                                {canApprovePartner && (
                                  <Button
                                    type="button"
                                    variant="accent"
                                    size="sm"
                                    onClick={() => openApproveBuyerModal(c)}
                                    aria-label={`Approve dan atur credit limit ${c.name}`}
                                  >
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                    {vStatus === 'Verified' ? 'Limit' : 'Approve'}
                                  </Button>
                                )}
                                {canWriteBuyer && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Edit customer ${c.name}`}
                                    onClick={() => openCustomerForm(c)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                                {canDeleteMaster && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Hapus customer ${c.name}`}
                                    onClick={() =>
                                      setConfirmDelete({
                                        title: 'Hapus Buyer?',
                                        description: 'Data buyer B2B yang dipilih akan dihapus permanen.',
                                        detail: `${c.code} — ${c.name}`,
                                        onConfirm: async () => {
                                          await erp.deleteCustomer(c.id);
                                        },
                                      })
                                    }
                                    className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationBar
                  totalItems={cusPagination.totalItems}
                  currentPage={cusPagination.currentPage}
                  totalPages={cusPagination.totalPages}
                  pageSize={cusPagination.pageSize}
                  startIndex={cusPagination.startIndex}
                  endIndex={cusPagination.endIndex}
                  onPageChange={setCusPage}
                  onPageSizeChange={(size) => {
                    setCusPageSize(size);
                    setCusPage(1);
                  }}
                />
              </Card>
            </>
          )}
        </TabsContent>

        {/* WAREHOUSES TAB */}
        <TabsContent value="warehouses">
          <Card>
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-[#0B1B3A]">
                Lokasi Gudang ({state.warehouses.length})
              </span>
              {canWrite && (
                <Button type="button" size="sm" onClick={() => openWarehouseForm()}>
                  <Plus className="h-4 w-4" />
                  Tambah Gudang
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4">
              {state.warehouses.length === 0 ? (
                <div className="col-span-full py-8 text-center text-xs text-slate-500">
                  Belum ada data gudang.
                </div>
              ) : (
                state.warehouses.map((w) => (
                  <div key={w.id} className="rounded-xl border border-slate-200 p-4 space-y-2 bg-white">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-[#1B5E99]">{w.code}</span>
                      {showMasterActions && (
                        <div className="flex items-center gap-1">
                          {canWrite && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit gudang ${w.name}`}
                              onClick={() => openWarehouseForm(w)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {canDeleteMaster && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus gudang ${w.name}`}
                              onClick={() =>
                                setConfirmDelete({
                                  title: 'Hapus Gudang?',
                                  description: 'Data gudang yang dipilih akan dihapus permanen.',
                                  detail: `${w.code} — ${w.name}`,
                                  onConfirm: async () => {
                                    await erp.deleteWarehouse(w.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-[#0B1B3A]">{w.name}</div>
                    <p className="text-xs text-slate-500">{w.address}</p>
                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
                      PIC: {w.picName || '-'} · {w.phone || '-'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </TabsContent>

        {/* CATEGORIES, BRANDS, SUPPLIER CATEGORIES & UOMS TAB */}
        <TabsContent value="refs" className="space-y-5">
          {/* Row 1: Single Unified Product Category Hierarchy (L1 -> L2 -> L3) + Master Brands */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
            <Card className="lg:col-span-7">
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-[#0B1B3A] flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#1B5E99]" />
                    Kategori Barang (Level 1 → Sub-Kategori L2 → Sub-Sub L3)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Satu pusat pengkategorian barang untuk Form Produk Master Data, E-Katalog Admin, dan Filter Katalog Publik.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500">
                  {state.catalogCategories.length} kategori
                </span>
              </div>
              <CardContent className="space-y-4">
                {canWrite && missingLegacyCats.length > 0 && (
                  <div className="rounded-xl border border-[#1B5E99]/30 bg-[#EBF3FA] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-bold text-[#0B1B3A]">
                        Ditemukan {missingLegacyCats.length} Kategori Barang Sebelumnya
                      </div>
                      <p className="text-[11px] text-slate-700 truncate">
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
                          await erp.migrateLegacyCategoriesToHierarchy();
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
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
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
                          ? state.catalogCategories.find((c) => c.id === hEditingId)
                          : undefined;
                        const saved = await erp.saveCatalogCategory({
                          id: hEditingId || undefined,
                          name: hName.trim(),
                          description: hDesc.trim(),
                          parentId,
                          level: hLevel,
                          sortOrder: existing?.sortOrder || state.catalogCategories.length + 1,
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
                      <span className="text-xs font-bold text-[#0B1B3A]">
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
                          className="text-xs font-semibold text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
                        >
                          Batal Edit
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Tip: Klik <strong>+ Sub</strong> pada daftar di bawah untuk langsung tambah sub-kategori
                        </span>
                      )}
                    </div>

                    {/* Segmented Level Selector */}
                    <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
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
                                  getCategoriesByLevel(state.catalogCategories, 2, firstL1)[0]?.id || '';
                                setHParentL2Id(firstL2);
                              }
                            } else if (opt.lvl === 3 && hParentL1Id && !hParentL2Id) {
                              const firstL2 =
                                getCategoriesByLevel(state.catalogCategories, 2, hParentL1Id)[0]?.id || '';
                              setHParentL2Id(firstL2);
                            }
                          }}
                          className={`py-1.5 px-2 rounded-md text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
                            hLevel === opt.lvl
                              ? 'bg-[#0B1B3A] text-white shadow-sm'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-[#0B1B3A]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {hLevel >= 2 && (
                      <div className={`grid grid-cols-1 ${hLevel === 3 ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                        <div>
                          <Label className="text-[11px] text-slate-600">Induk Kategori Utama (Level 1)</Label>
                          <NativeSelect
                            aria-label="Induk Level 1"
                            value={hParentL1Id}
                            onChange={(e) => {
                              const l1 = e.target.value;
                              setHParentL1Id(l1);
                              const nextL2 =
                                getCategoriesByLevel(state.catalogCategories, 2, l1)[0]?.id || '';
                              setHParentL2Id(nextL2);
                            }}
                            className="mt-1 bg-white"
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
                            <Label className="text-[11px] text-slate-600">Induk Sub-Kategori (Level 2)</Label>
                            <NativeSelect
                              aria-label="Induk Level 2"
                              value={hParentL2Id}
                              onChange={(e) => setHParentL2Id(e.target.value)}
                              className="mt-1 bg-white"
                            >
                              <option value="">-- Pilih Sub-Kategori Level 2 --</option>
                              {getCategoriesByLevel(state.catalogCategories, 2, hParentL1Id).map((c) => (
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
                        className="sm:col-span-5 bg-white"
                        required
                      />
                      <Input
                        placeholder="Deskripsi singkat (opsional)"
                        value={hDesc}
                        onChange={(e) => setHDesc(e.target.value)}
                        className="sm:col-span-5 bg-white"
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

                <div className="border border-slate-200 rounded-lg max-h-96 overflow-y-auto divide-y divide-slate-100">
                  {l1Categories.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-slate-500">
                      Belum ada kategori barang. Tambahkan Kategori Level 1 di atas.
                    </div>
                  ) : (
                    l1Categories.map((l1) => {
                      const l2List = getCategoriesByLevel(state.catalogCategories, 2, l1.id);
                      return (
                        <div key={l1.id} className="bg-white">
                          <div className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/70">
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="px-1.5 py-0.5 rounded bg-[#0B1B3A] text-white text-[10px] font-bold">
                                L1
                              </span>
                              <span className="text-xs font-bold text-[#0B1B3A] truncate">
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
                                  className="px-2 py-1 rounded text-[11px] font-semibold text-[#1B5E99] hover:bg-[#EBF3FA] cursor-pointer"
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
                                    setConfirmDelete({
                                      title: 'Hapus Kategori Utama (L1)?',
                                      description: 'Hapus kategori utama dari daftar kategori barang.',
                                      detail: l1.name,
                                      onConfirm: async () => {
                                        await erp.deleteCatalogCategory(l1.id);
                                      },
                                    })
                                  }
                                  className="text-red-600 hover:bg-red-50"
                                  aria-label={`Hapus ${l1.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                          {l2List.map((l2) => {
                            const l3List = getCategoriesByLevel(state.catalogCategories, 3, l2.id);
                            return (
                              <div key={l2.id} className="border-t border-slate-100">
                                <div className="pl-7 pr-3 py-1.5 flex items-center justify-between gap-2">
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className="px-1.5 py-0.5 rounded bg-[#1B5E99]/15 text-[#1B5E99] text-[10px] font-bold">
                                      L2
                                    </span>
                                    <span className="text-xs font-medium text-slate-800 truncate">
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
                                        className="px-2 py-0.5 rounded text-[11px] font-semibold text-[#1B5E99] hover:bg-[#EBF3FA] cursor-pointer"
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
                                          setConfirmDelete({
                                            title: 'Hapus Sub-Kategori (L2)?',
                                            description: 'Hapus sub-kategori ini dari hierarki.',
                                            detail: `${l1.name} › ${l2.name}`,
                                            onConfirm: async () => {
                                              await erp.deleteCatalogCategory(l2.id);
                                            },
                                          })
                                        }
                                        className="text-red-600 hover:bg-red-50"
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
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                        L3
                                      </span>
                                      <span className="text-slate-700 truncate">{l3.name}</span>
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
                                            setConfirmDelete({
                                              title: 'Hapus Sub-Sub-Kategori (L3)?',
                                              description: 'Hapus sub-sub-kategori ini.',
                                              detail: `${l1.name} › ${l2.name} › ${l3.name}`,
                                              onConfirm: async () => {
                                                await erp.deleteCatalogCategory(l3.id);
                                              },
                                            })
                                          }
                                          className="text-red-600 hover:bg-red-50"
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
              <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-[#0B1B3A] flex items-center gap-2">
                    <Tag className="h-4 w-4 text-[#1B5E99]" />
                    Master Brand / Merek ({effectiveBrands.length})
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Dipakai di form Produk Master Data, E-Katalog &amp; Filter Katalog Publik.
                  </p>
                </div>
              </div>
              <CardContent className="space-y-4">
                {canWrite && (
                  <form
                    className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newBrandName.trim() || savingBrand) return;
                      setSavingBrand(true);
                      try {
                        const created = await erp.saveCatalogBrand({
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
                        className="bg-white"
                        required
                      />
                      <Input
                        placeholder="Keterangan singkat (opsional)"
                        value={newBrandDesc}
                        onChange={(e) => setNewBrandDesc(e.target.value)}
                        className="bg-white"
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

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-96 overflow-y-auto">
                  {effectiveBrands.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-slate-500">
                      Belum ada brand terdaftar.
                    </div>
                  ) : (
                    effectiveBrands.map((b) => {
                      const savedInSettings = (state.settings.catalogBrands || []).some(
                        (sb) => sb.id === b.id
                      );
                      const usageCount =
                        state.products.filter(
                          (p) => (p.brand || '').toLowerCase() === b.name.toLowerCase()
                        ).length +
                        state.catalogItems.filter(
                          (i) => (i.brand || '').toLowerCase() === b.name.toLowerCase()
                        ).length;
                      return (
                        <div
                          key={b.id}
                          className="px-3 py-2.5 text-xs flex items-center justify-between gap-2 bg-white"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0B1B3A] truncate">
                              {b.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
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
                                setConfirmDelete({
                                  title: 'Hapus Brand / Merek?',
                                  description: 'Brand akan dihapus dari master daftar merek.',
                                  detail: b.name,
                                  onConfirm: async () => {
                                    await erp.deleteCatalogBrand(b.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:bg-red-50 shrink-0"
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
              <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-[#0B1B3A]">
                  Kategori Supplier ({supplierCategories.length})
                </span>
                <span className="text-[11px] text-slate-500">Dropdown Registrasi Vendor</span>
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
                        const ok = await erp.saveSupplierCategories([...supplierCategories, clean]);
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
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                  {supplierCategories.map((cat) => {
                    const isEditing = editingSupCat?.original === cat;
                    const usageCount = state.suppliers.filter(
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
                                  const ok = await erp.saveSupplierCategories(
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
                              <span className="font-medium text-slate-900">{cat}</span>
                              {usageCount > 0 && (
                                <span className="ml-2 text-[10px] font-mono text-slate-500">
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
                                    setConfirmDelete({
                                      title: 'Hapus Kategori Supplier?',
                                      description:
                                        usageCount > 0
                                          ? `Kategori ini masih digunakan oleh ${usageCount} supplier. Kategori akan dihapus dari pilihan registrasi baru.`
                                          : 'Kategori akan dihapus dari pilihan registrasi supplier.',
                                      detail: cat,
                                      onConfirm: async () => {
                                        await erp.saveSupplierCategories(
                                          supplierCategories.filter((item) => item !== cat)
                                        );
                                      },
                                    })
                                  }
                                  className="text-red-600 hover:text-red-700 hover:bg-red-50 disabled:opacity-40"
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
              <div className="p-4 border-b border-slate-100 font-semibold text-sm text-[#0B1B3A]">
                Unit of Measure / Satuan ({state.uoms.length})
              </div>
              <CardContent className="space-y-4">
                {canWrite && (
                  <form
                    className="flex flex-col sm:flex-row gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newUomCode.trim() || !newUomName.trim()) return;
                      void erp.saveUom({ code: newUomCode, name: newUomName });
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
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                  {state.uoms.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-slate-500">
                      Belum ada satuan UoM.
                    </div>
                  ) : (
                    state.uoms.map((u) => (
                      <div key={u.id} className="px-3 py-2.5 text-xs flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">{u.code}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-600">{u.name}</span>
                          {canDeleteMaster && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus satuan ${u.code}`}
                              onClick={() =>
                                setConfirmDelete({
                                  title: 'Hapus Satuan (UoM)?',
                                  description: 'Satuan UoM yang dipilih akan dihapus permanen.',
                                  detail: `${u.code} — ${u.name}`,
                                  onConfirm: async () => {
                                    await erp.deleteUom(u.id);
                                  },
                                })
                              }
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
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

        {/* USER & ROLE MANAGEMENT TAB */}
        <TabsContent value="users" className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[#0B1B3A]">
                Manajemen User &amp; Assign Role RBAC ({state.users.length})
              </div>
              <p className="text-xs text-slate-500">
                {canManageUsers || currentUser?.role === 'Manager'
                  ? 'Tambahkan email Google karyawan dan tentukan role aksesnya. Pengguna otomatis memperoleh role tersebut saat masuk.'
                  : 'Anda melihat profil akun Anda sendiri. Daftar seluruh user & pengaturan role hanya dapat diakses oleh Direktur atau Manager.'}
              </p>
            </div>
            {canManageUsers && (
              <Button type="button" size="sm" onClick={() => openUserForm()} className="w-full sm:w-auto shrink-0">
                <UserPlus className="h-4 w-4" />
                Tambah User
              </Button>
            )}
          </div>

          <BulkActionBar
            selectedCount={userSelection.selectedCount}
            itemLabel="pengguna"
            onClear={userSelection.clearSelection}
            actions={[
              {
                id: 'export-usr-csv',
                label: 'Export Terpilih CSV',
                icon: <Download className="h-3.5 w-3.5" />,
                variant: 'outline',
                onClick: () => {
                  const picked = filteredUsers.filter((u) => userSelection.isSelected(u.uid));
                  exportTableToCsv(
                    'Master_User_Terpilih',
                    ['Nama Lengkap', 'Email', 'Departemen', 'Role', 'Status'],
                    picked.map((u) => [u.displayName, u.email, u.department || '-', u.role, u.active ? 'Aktif' : 'Nonaktif'])
                  );
                  toast.success(`${picked.length} user diekspor ke CSV.`);
                },
              },
              ...(canManageUsers
                ? [
                    {
                      id: 'delete-usr',
                      label: 'Hapus Terpilih',
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      variant: 'destructive' as const,
                      requiresConfirm: true,
                      confirmLabel: 'Konfirmasi Hapus',
                      onClick: async () => {
                        const ids = Array.from(userSelection.selectedIds);
                        const ok = await erp.bulkDeleteUsers(ids);
                        if (ok) userSelection.clearSelection();
                      },
                    },
                  ]
                : []),
            ]}
          />

          {/* Mobile User Select All + Bounded Scroll Cards */}
          {canManageUsers && selectableUserIds.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:hidden">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <SelectCheckbox
                  checked={userSelection.allVisibleSelected}
                  indeterminate={userSelection.someVisibleSelected}
                  onChange={userSelection.toggleAllVisible}
                  ariaLabel="Pilih semua pengguna"
                />
                <span>Pilih Semua ({selectableUserIds.length})</span>
              </label>
              {userSelection.selectedCount > 0 && (
                <span className="font-semibold text-[#1B5E99]">
                  {userSelection.selectedCount} dipilih
                </span>
              )}
            </div>
          )}

          <div className="space-y-3 md:hidden max-h-[540px] overflow-y-auto pr-1">
            {filteredUsers.map((u) => {
              const isSelf = currentUser?.uid === u.uid;
              return (
                <Card
                  key={`m_usr_${u.uid}`}
                  className={userSelection.isSelected(u.uid) ? 'ring-2 ring-[#1B5E99]/40 bg-[#F4F8FD]' : ''}
                >
                  <CardContent className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canManageUsers && !isSelf && (
                          <SelectCheckbox
                            checked={userSelection.isSelected(u.uid)}
                            onChange={() => userSelection.toggleOne(u.uid)}
                            ariaLabel={`Pilih user ${u.displayName}`}
                            className="mt-0.5"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0B1B3A] truncate">
                            {u.displayName}
                            {isSelf && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#1B5E99]">
                                (Akun Anda)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{u.email}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Dept: {u.department || '-'}
                          </div>
                        </div>
                      </div>
                      {canManageUsers && !isSelf ? (
                        <button
                          type="button"
                          onClick={() => void erp.updateUserRole(u.uid, u.role, !u.active)}
                          className="cursor-pointer shrink-0"
                        >
                          <StatusLabel
                            status={u.active ? 'Aktif' : 'Nonaktif'}
                            tone={u.active ? 'success' : 'neutral'}
                          />
                        </button>
                      ) : (
                        <StatusLabel
                          status={u.active ? 'Aktif' : 'Nonaktif'}
                          tone={u.active ? 'success' : 'neutral'}
                        />
                      )}
                    </div>

                    {canManageUsers ? (
                      <div className="space-y-1">
                        <Label className="text-[11px] text-slate-500">Role RBAC</Label>
                        <NativeSelect
                          aria-label={`Ubah role mobile untuk ${u.displayName}`}
                          value={u.role}
                          disabled={isSelf}
                          onChange={(e) =>
                            void erp.updateUserRole(u.uid, e.target.value as UserRole, u.active)
                          }
                        >
                          {ALL_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    ) : (
                      <StatusLabel status={u.role} tone="info" />
                    )}

                    {canManageUsers && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Kirim link atur password ${u.email}`}
                          onClick={() => void erp.sendEmployeeInviteLink(u.email)}
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Kirim Link Atur Password
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => openUserForm(u)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit User
                        </Button>
                        {!isSelf && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Hapus Akun Pengguna?',
                                description: 'Akses pengguna ini akan dihapus permanen dari sistem ERP.',
                                detail: `${u.displayName} (${u.email}) — ${u.role}`,
                                onConfirm: async () => {
                                  await erp.deleteUserAccount(u.uid);
                                },
                              })
                            }
                            className="text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Desktop User Table */}
          <Card className="hidden md:block">
            <div className="erp-table-scroll max-h-[540px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600 border-b border-slate-200 shadow-[0_1px_0_0_rgba(226,232,240,1)]">
                  <tr>
                    {canManageUsers && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <SelectCheckbox
                          checked={userSelection.allVisibleSelected}
                          indeterminate={userSelection.someVisibleSelected}
                          onChange={userSelection.toggleAllVisible}
                          ariaLabel="Pilih semua pengguna"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4 font-semibold">Nama &amp; Email</th>
                    <th className="py-3 px-3 font-semibold">Departemen</th>
                    <th className="py-3 px-3 font-semibold">Role</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    {canManageUsers && <th className="sticky-action-col py-3 px-4 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isSelf = currentUser?.uid === u.uid;
                    return (
                      <tr
                        key={u.uid}
                        className={userSelection.isSelected(u.uid) ? 'bg-[#EFF5FB]/70' : 'hover:bg-slate-50/70'}
                      >
                        {canManageUsers && (
                          <td className="py-3 pl-4 pr-2">
                            {!isSelf && (
                              <SelectCheckbox
                                checked={userSelection.isSelected(u.uid)}
                                onChange={() => userSelection.toggleOne(u.uid)}
                                ariaLabel={`Pilih user ${u.displayName}`}
                              />
                            )}
                          </td>
                        )}
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {u.displayName}
                            {isSelf && (
                              <span className="ml-2 text-[10px] font-semibold text-[#1B5E99]">
                                (Akun Anda)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-3 px-3 text-slate-600">{u.department || '-'}</td>
                        <td className="py-3 px-3">
                          {canManageUsers ? (
                            <NativeSelect
                              aria-label={`Ubah role untuk ${u.displayName}`}
                              value={u.role}
                              disabled={isSelf}
                              onChange={(e) =>
                                void erp.updateUserRole(u.uid, e.target.value as UserRole, u.active)
                              }
                              className="min-h-[34px] h-9 w-44 text-xs"
                            >
                              {ALL_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </NativeSelect>
                          ) : (
                            <StatusLabel status={u.role} tone="info" />
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {canManageUsers && !isSelf ? (
                            <button
                              type="button"
                              aria-label={`Toggle status aktif untuk ${u.displayName}`}
                              onClick={() => void erp.updateUserRole(u.uid, u.role, !u.active)}
                              className="cursor-pointer"
                              title="Klik untuk ubah status aktif/nonaktif"
                            >
                              <StatusLabel
                                status={u.active ? 'Aktif' : 'Nonaktif'}
                                tone={u.active ? 'success' : 'neutral'}
                              />
                            </button>
                          ) : (
                            <StatusLabel
                              status={u.active ? 'Aktif' : 'Nonaktif'}
                              tone={u.active ? 'success' : 'neutral'}
                            />
                          )}
                        </td>
                        {canManageUsers && (
                          <td className="sticky-action-col py-3 px-4 text-right space-x-1 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Kirim link atur password ${u.email}`}
                              title="Kirim Link Atur Password / Undangan"
                              onClick={() => void erp.sendEmployeeInviteLink(u.email)}
                            >
                              <Mail className="h-3.5 w-3.5" />
                              Link Password
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Edit user ${u.displayName}`}
                              onClick={() => openUserForm(u)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            {!isSelf && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus user ${u.displayName}`}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Akun Pengguna?',
                                    description: 'Akses pengguna ini akan dihapus permanen dari sistem ERP.',
                                    detail: `${u.displayName} (${u.email}) — ${u.role}`,
                                    onConfirm: async () => {
                                      await erp.deleteUserAccount(u.uid);
                                    },
                                  })
                                }
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* PRODUCT MODAL (Rich Hierarchy, Brand, Multi-Photo Auto-Compression, Rich Text, Variants) */}
      <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>{editingProduct ? 'Edit Produk / Layanan Master Data' : 'Tambah Produk / Layanan Master Data'}</DialogTitle>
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
                  state.warehouses.forEach((w) => {
                    defaultStocks[w.id] = editingProduct?.warehouseStocks[w.id] ?? 0;
                  });
                }
                const coverEntry = pGalleryEntries[0];
                const restEntries = pGalleryEntries.slice(1);
                const plainFromHtml = pDescHtml ? richHtmlToPlainText(pDescHtml) : '';
                const ok = await erp.saveProduct({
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
                  minStock: pIsService ? 0 : Number(pMin),
                  maxStock: pIsService ? 0 : Number(pMax),
                  isService: pIsService,
                  description: plainFromHtml || pDesc,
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
                  setProductModalOpen(false);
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
                    onClick={() => setPIsService(false)}
                    className={`text-left rounded-xl border px-3.5 py-2.5 transition cursor-pointer ${
                      !pIsService
                        ? 'border-[#1B5E99] bg-[#EBF3FA]/70 ring-1 ring-[#1B5E99]/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#0B1B3A]">Barang Stok (Inventory)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Menambah &amp; mengurangi stok gudang + siap masuk E-Katalog
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPIsService(true);
                      setPMin('0');
                      setPMax('0');
                    }}
                    className={`text-left rounded-xl border px-3.5 py-2.5 transition cursor-pointer ${
                      pIsService
                        ? 'border-[#1B5E99] bg-[#EBF3FA]/70 ring-1 ring-[#1B5E99]/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#0B1B3A]">Service / Non-Stok</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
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
                      setPMin('0');
                      setPMax('0');
                    }
                  }}
                >
                  <option value="stock">Barang Stok (Inventory — Memengaruhi Stok Gudang)</option>
                  <option value="service">Service / Non-Stok (Ongkir, Packing, Jasa — Tidak Masuk Stok)</option>
                </NativeSelect>
              </div>

              {/* Section 1: Hierarki Pengkategorian & Brand */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B5E99] flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5" />
                    Hierarki Kategori &amp; Brand Produk
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Klik + Buat Baru bila kategori/brand belum tersedia
                  </span>
                </div>

                {quickCreateTarget && (
                  <div className="rounded-xl border border-[#1B5E99]/30 bg-[#EBF3FA]/60 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                    <span className="text-xs font-semibold text-[#0B1B3A] shrink-0">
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
                      className="bg-white flex-1"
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
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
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
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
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
              <div className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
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
                    {state.uoms.map((u) => (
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
                  <div className="grid grid-cols-2 gap-3 lg:col-span-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="prd-min">Stok Min</Label>
                      <Input
                        id="prd-min"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={pMin}
                        onChange={(e) => setPMin(sanitizeDigits(e.target.value))}
                        className="font-mono tabular-nums"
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
                        className="font-mono tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Section 3: Multi-Photo Gallery with Auto-Compression */}
              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Label className="text-xs font-semibold text-[#0B1B3A] flex items-center gap-1.5">
                      <ImagePlus className="h-3.5 w-3.5 text-[#1B5E99]" />
                      Galeri Foto Produk (Auto-Compress ke ~95 KB WebP/JPEG)
                    </Label>
                    <p className="text-[11px] text-slate-500">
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
                              setPGalleryEntries((prev) =>
                                prev.filter((item) => item.id !== entry.id)
                              )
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
                              onClick={() =>
                                setPGalleryEntries((prev) => {
                                  const target = prev[idx];
                                  return [target, ...prev.filter((_, i) => i !== idx)];
                                })
                              }
                              className="text-[#1B5E99] font-semibold hover:underline shrink-0 cursor-pointer"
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
              <div className="border-t border-slate-100 pt-4 space-y-3">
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
                    onChange={(html) => {
                      setPDescHtml(html);
                      const plain = richHtmlToPlainText(html);
                      if (plain) setPDesc(plain);
                    }}
                    ariaLabel="Deskripsi lengkap produk Master Data"
                  />
                </div>
              </div>

              {/* Section 5: Variasi Produk (Warna, Ukuran, Tipe) */}
              <div className="border-t border-slate-100 pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <Label className="text-xs font-semibold text-[#0B1B3A]">
                      Variasi / Tipe Produk (Opsional)
                    </Label>
                    <p className="text-[11px] text-slate-500">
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
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 bg-slate-50 p-2"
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
                          className="sm:col-span-3 bg-white text-xs"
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
                          className="sm:col-span-5 bg-white text-xs"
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
                          className="sm:col-span-3 bg-white text-xs font-mono"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setPVariants((prev) => prev.filter((_, idx) => idx !== vIdx))
                          }
                          aria-label={`Hapus variasi ${vIdx + 1}`}
                          className="sm:col-span-1 text-rose-600 hover:bg-rose-50"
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
                  onClick={() => setProductModalOpen(false)}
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

      {/* SUPPLIER REGISTRATION MODAL */}
      <Dialog open={supplierModalOpen} onOpenChange={setSupplierModalOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>
              {editingSupplier ? 'Edit Data Supplier' : 'Form Registrasi Supplier Baru'}
            </DialogTitle>
            <DialogDescription>
              Lengkapi identitas perusahaan, kategori vendor, legalitas NIB/NPWP, rekening bank, dan syarat pembayaran.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              setIsSavingSupplier(true);
              try {
                const ok = await erp.saveSupplier({
                  isNew: !editingSupplier,
                  id: editingSupplier?.id || '',
                  code: sCode,
                  name: sName,
                  vendorCategory: sCategory,
                  nib: sNib,
                  npwp: sNpwp,
                  taxStatus: sTaxStatus,
                  address: sAddress,
                  contactPerson: sPic,
                  phone: sPhone,
                  email: sEmail,
                  bankName: sBank,
                  bankAccount: sAccount,
                  paymentScheme: sPaymentScheme,
                  paymentTermDays: resolveSupplierTermDays(sPaymentScheme, Number(sTerm)),
                  defaultCurrency: sCurr,
                  verificationStatus: sVerificationStatus,
                  active: sVerificationStatus !== 'Blacklisted',
                });
                if (ok) {
                  setSupplierModalOpen(false);
                }
              } finally {
                setIsSavingSupplier(false);
              }
            }}
          >
            <DialogBody>
              {!canApprovePartner && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  Status awal pendaftaran supplier oleh Staff Purchasing/Manager adalah <strong>Pending</strong>. Transaksi tempo (TOP) atau nilai besar (&gt; Rp 10 jt) memerlukan klik <strong>Approve (Verified)</strong> dari role Admin.
                </div>
              )}

              {/* Section 1: Identitas & Legalitas */}
              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Identitas &amp; Legalitas Perusahaan
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-code">Kode Supplier *</Label>
                    <Input id="sup-code" required value={sCode} onChange={(e) => setSCode(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="sup-name">Nama PT / CV *</Label>
                    <Input
                      id="sup-name"
                      required
                      placeholder="Contoh: PT Baja Perkasa Industri"
                      value={sName}
                      onChange={(e) => setSName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-cat">Kategori Vendor</Label>
                    <NativeSelect
                      id="sup-cat"
                      value={sCategory}
                      onChange={(e) => setSCategory(e.target.value as SupplierCategory)}
                    >
                      {(sCategory && !supplierCategories.includes(sCategory)
                        ? [...supplierCategories, sCategory]
                        : supplierCategories
                      ).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-tax">Status Pajak</Label>
                    <NativeSelect
                      id="sup-tax"
                      value={sTaxStatus}
                      onChange={(e) => setSTaxStatus(e.target.value as TaxPkpStatus)}
                    >
                      {TAX_PKP_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-curr">Currency Default</Label>
                    <NativeSelect
                      id="sup-curr"
                      value={sCurr}
                      onChange={(e) => setSCurr(e.target.value as CurrencyCode)}
                    >
                      <option value="IDR">IDR</option>
                      <option value="USD">USD</option>
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-nib">Nomor NIB</Label>
                    <Input id="sup-nib" placeholder="13 digit NIB" value={sNib} onChange={(e) => setSNib(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="sup-npwp">Nomor NPWP</Label>
                    <Input
                      id="sup-npwp"
                      placeholder="XX.XXX.XXX.X-XXX.XXX"
                      value={sNpwp}
                      onChange={(e) => setSNpwp(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Alamat & Kontak PIC */}
              <div className="border-t border-slate-100 pt-5 space-y-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Alamat &amp; Kontak PIC
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-addr">Alamat Perusahaan</Label>
                  <Textarea id="sup-addr" rows={2} value={sAddress} onChange={(e) => setSAddress(e.target.value)} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-pic">Kontak PIC</Label>
                    <Input id="sup-pic" value={sPic} onChange={(e) => setSPic(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-phone">Telepon / WhatsApp</Label>
                    <Input id="sup-phone" type="tel" value={sPhone} onChange={(e) => setSPhone(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-email">Email</Label>
                    <Input id="sup-email" type="email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} />
                  </div>
                </div>
              </div>

              {/* Section 3: Rekening Bank & Syarat Pembayaran */}
              <div className="border-t border-slate-100 pt-5 space-y-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Rekening Bank &amp; Syarat Pembayaran
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-bank">Nama Bank</Label>
                    <Input id="sup-bank" placeholder="Contoh: Bank Mandiri" value={sBank} onChange={(e) => setSBank(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="sup-acc">Nomor Rekening &amp; Atas Nama</Label>
                    <Input
                      id="sup-acc"
                      placeholder="Contoh: 1200099118822 a.n PT ..."
                      value={sAccount}
                      onChange={(e) => setSAccount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-scheme">Syarat Pembayaran</Label>
                    <NativeSelect
                      id="sup-scheme"
                      value={sPaymentScheme}
                      onChange={(e) => {
                        const next = e.target.value as SupplierPaymentScheme;
                        setSPaymentScheme(next);
                        if (next === 'CBD' || next === 'COD') setSTerm('0');
                        else if (Number(sTerm) <= 0) setSTerm('30');
                      }}
                    >
                      {SUPPLIER_PAYMENT_SCHEMES.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc} {sc === 'TOP' ? '(Tempo)' : sc === 'CBD' ? '(Cash Before Delivery)' : '(Cash On Delivery)'}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  {sPaymentScheme === 'TOP' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="sup-term">Term Tempo (Hari)</Label>
                      <Input
                        id="sup-term"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={sTerm}
                        onChange={(e) => setSTerm(sanitizeDigits(e.target.value))}
                      />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label>Term Tempo</Label>
                      <div className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 flex items-center text-xs text-slate-600">
                        0 Hari ({sPaymentScheme})
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="sup-verify">Status Verifikasi</Label>
                    {canApprovePartner ? (
                      <NativeSelect
                        id="sup-verify"
                        value={sVerificationStatus}
                        onChange={(e) => setSVerificationStatus(e.target.value as PartnerVerificationStatus)}
                      >
                        <option value="Pending">Pending</option>
                        <option value="Verified">Verified (Disetujui Admin)</option>
                        <option value="Blacklisted">Blacklisted</option>
                      </NativeSelect>
                    ) : (
                      <div className="h-10 rounded-lg border border-amber-200 bg-amber-50 px-3 flex items-center text-xs font-semibold text-amber-800">
                        {sVerificationStatus} (Dikontrol Admin)
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSavingSupplier}
                  onClick={() => setSupplierModalOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" variant="accent" disabled={isSavingSupplier}>
                  {isSavingSupplier ? 'Menyimpan...' : 'Simpan Registrasi Supplier'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* BUYER (CUSTOMER) REGISTRATION MODAL */}
      <Dialog open={customerModalOpen} onOpenChange={setCustomerModalOpen}>
        <DialogContent size="xl" structured>
          <DialogHeader structured>
            <DialogTitle>
              {editingCustomer ? 'Edit Data Buyer (Klien)' : 'Form Registrasi Buyer (Klien) Baru'}
            </DialogTitle>
            <DialogDescription>
              Lengkapi alamat penagihan, alamat pengiriman, kontak PIC (Purchasing, Gudang, Finance), serta pengajuan skema bayar.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              setIsSavingCustomer(true);
              try {
                const ok = await erp.saveCustomer({
                  isNew: !editingCustomer,
                  id: editingCustomer?.id || '',
                  code: cCode,
                  name: cName,
                  nib: cNib,
                  npwp: cNpwp,
                  taxStatus: cTaxStatus,
                  address: cBillingAddress,
                  billingAddress: cBillingAddress,
                  shippingAddress: cShippingAddress || cBillingAddress,
                  contactPerson: cPicPurchasingName,
                  phone: cPicPurchasingPhone,
                  email: cEmail,
                  picPurchasingName: cPicPurchasingName,
                  picPurchasingPhone: cPicPurchasingPhone,
                  picWarehouseName: cPicWarehouseName,
                  picWarehousePhone: cPicWarehousePhone,
                  picFinanceName: cPicFinanceName,
                  picFinancePhone: cPicFinancePhone,
                  paymentScheme: cPaymentScheme,
                  creditLimit: canApprovePartner ? Number(cLimit) || 0 : editingCustomer?.creditLimit ?? 0,
                  paymentTermDays: resolveBuyerTermDays(cPaymentScheme),
                  verificationStatus: cVerificationStatus,
                  active: cVerificationStatus !== 'Blacklisted',
                });
                if (ok) {
                  setCustomerModalOpen(false);
                }
              } finally {
                setIsSavingCustomer(false);
              }
            }}
          >
            <DialogBody>
              {/* Section 1: Identitas & Skema Bayar */}
              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Identitas Perusahaan &amp; Skema Pembayaran
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-code">Kode Buyer *</Label>
                    <Input id="cus-code" required value={cCode} onChange={(e) => setCCode(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="cus-name">Nama Perusahaan Buyer *</Label>
                    <Input
                      id="cus-name"
                      required
                      placeholder="Contoh: PT Nusantara Manufaktur"
                      value={cName}
                      onChange={(e) => setCName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-scheme">Pengajuan Skema Bayar</Label>
                    <NativeSelect
                      id="cus-scheme"
                      value={cPaymentScheme}
                      onChange={(e) => setCPaymentScheme(e.target.value as BuyerPaymentScheme)}
                    >
                      {BUYER_PAYMENT_SCHEMES.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc} {sc === 'CBD' ? '(Cash Before Delivery)' : '(Tempo)'}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-pkp">Status PKP</Label>
                    <NativeSelect
                      id="cus-pkp"
                      value={cTaxStatus}
                      onChange={(e) => setCTaxStatus(e.target.value as TaxPkpStatus)}
                    >
                      {TAX_PKP_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-email">Email Perusahaan</Label>
                    <Input id="cus-email" type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-nib">
                      Nomor NIB {cPaymentScheme !== 'CBD' && <span className="text-red-600">* (Wajib TOP)</span>}
                    </Label>
                    <Input
                      id="cus-nib"
                      required={cPaymentScheme !== 'CBD'}
                      placeholder="13 digit NIB"
                      value={cNib}
                      onChange={(e) => setCNib(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="cus-npwp">
                      Nomor NPWP {cPaymentScheme !== 'CBD' && <span className="text-red-600">* (Wajib TOP)</span>}
                    </Label>
                    <Input
                      id="cus-npwp"
                      required={cPaymentScheme !== 'CBD'}
                      placeholder="XX.XXX.XXX.X-XXX.XXX"
                      value={cNpwp}
                      onChange={(e) => setCNpwp(e.target.value)}
                    />
                  </div>
                </div>

                {cPaymentScheme !== 'CBD' && (
                  <div className="rounded-lg border border-[#BFD9EF] bg-[#EBF3FA]/60 px-3.5 py-2.5 text-xs text-[#0B1B3A] space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-[#1B5E99]" />
                      Ketentuan Pengajuan Skema Tempo ({cPaymentScheme})
                    </div>
                    <p className="text-[11px] text-slate-700">
                      Buyer skema tempo (TOP) wajib mengisi NIB &amp; NPWP. Persetujuan <strong>Credit Limit</strong> dilakukan oleh role <strong>Admin (Direktur)</strong> sebelum transaksi diproses.
                    </p>
                  </div>
                )}
              </div>

              {/* Section 2: Alamat */}
              <div className="border-t border-slate-100 pt-5 space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Alamat Tagihan &amp; Pengiriman
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-bill-addr">Alamat Tagihan (Billing) *</Label>
                    <Textarea
                      id="cus-bill-addr"
                      required
                      rows={2}
                      value={cBillingAddress}
                      onChange={(e) => setCBillingAddress(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="cus-ship-addr">Alamat Kirim (Gudang) *</Label>
                      <button
                        type="button"
                        onClick={() => setCShippingAddress(cBillingAddress)}
                        className="text-[11px] font-semibold text-[#1B5E99] hover:underline cursor-pointer"
                      >
                        Samakan alamat tagihan
                      </button>
                    </div>
                    <Textarea
                      id="cus-ship-addr"
                      required
                      rows={2}
                      value={cShippingAddress}
                      onChange={(e) => setCShippingAddress(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Kontak PIC */}
              <div className="border-t border-slate-100 pt-5 space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Kontak PIC Buyer (Purchasing, Gudang &amp; Finance)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#1B5E99]">PIC Purchasing</div>
                    <Input
                      aria-label="Nama PIC Purchasing"
                      placeholder="Nama PIC Purchasing"
                      value={cPicPurchasingName}
                      onChange={(e) => setCPicPurchasingName(e.target.value)}
                    />
                    <Input
                      aria-label="Telepon PIC Purchasing"
                      type="tel"
                      placeholder="No. Telp / WA Purchasing"
                      value={cPicPurchasingPhone}
                      onChange={(e) => setCPicPurchasingPhone(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#1B5E99]">PIC Gudang (Surat Jalan)</div>
                    <Input
                      aria-label="Nama PIC Gudang"
                      placeholder="Nama PIC Gudang / Penerima"
                      value={cPicWarehouseName}
                      onChange={(e) => setCPicWarehouseName(e.target.value)}
                    />
                    <Input
                      aria-label="Telepon PIC Gudang"
                      type="tel"
                      placeholder="No. Telp / WA Lapangan"
                      value={cPicWarehousePhone}
                      onChange={(e) => setCPicWarehousePhone(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#1B5E99]">PIC Finance (Penagihan)</div>
                    <Input
                      aria-label="Nama PIC Finance"
                      placeholder="Nama PIC Finance / AP"
                      value={cPicFinanceName}
                      onChange={(e) => setCPicFinanceName(e.target.value)}
                    />
                    <Input
                      aria-label="Telepon PIC Finance"
                      type="tel"
                      placeholder="No. Telp / WA Finance"
                      value={cPicFinancePhone}
                      onChange={(e) => setCPicFinancePhone(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Credit Limit & Verifikasi */}
              <div className="border-t border-slate-100 pt-5 space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Limit Kredit &amp; Verifikasi Admin
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="cus-limit" className="flex items-center gap-1.5">
                      Credit Limit (IDR)
                      {!canApprovePartner && <Lock className="h-3.5 w-3.5 text-amber-700" />}
                    </Label>
                    {canApprovePartner ? (
                      <Input
                        id="cus-limit"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={cLimit}
                        onChange={(e) => setCLimit(sanitizeDigits(e.target.value))}
                        className="font-mono tabular-nums"
                      />
                    ) : (
                      <div
                        id="cus-limit-locked"
                        className="h-10 rounded-lg border border-amber-200 bg-amber-50 px-3 flex items-center justify-between text-xs text-amber-900"
                      >
                        <span className="font-mono font-semibold">
                          {formatCurrency(editingCustomer?.creditLimit ?? 0, 'IDR')}
                        </span>
                        <span className="text-[11px]">Diisi &amp; disetujui oleh Admin</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cus-verify">Status Verifikasi</Label>
                    {canApprovePartner ? (
                      <NativeSelect
                        id="cus-verify"
                        value={cVerificationStatus}
                        onChange={(e) => setCVerificationStatus(e.target.value as PartnerVerificationStatus)}
                      >
                        <option value="Pending">Pending</option>
                        <option value="Verified">Verified (Disetujui Admin)</option>
                        <option value="Blacklisted">Blacklisted</option>
                      </NativeSelect>
                    ) : (
                      <div className="h-10 rounded-lg border border-amber-200 bg-amber-50 px-3 flex items-center text-xs font-semibold text-amber-800">
                        {cVerificationStatus} (Menunggu Approve Admin)
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSavingCustomer}
                  onClick={() => setCustomerModalOpen(false)}
                >
                  Batal
                </Button>
                <Button type="submit" variant="accent" disabled={isSavingCustomer}>
                  {isSavingCustomer ? 'Menyimpan...' : 'Simpan Registrasi Buyer'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ADMIN APPROVE & CREDIT LIMIT BUYER MODAL */}
      <Dialog
        open={!!approveBuyerModalCustomer}
        onOpenChange={(open) => !open && setApproveBuyerModalCustomer(null)}
      >
        <DialogContent size="md" structured>
          <DialogHeader structured>
            <DialogTitle>Persetujuan Admin &amp; Credit Limit Buyer</DialogTitle>
            <DialogDescription>
              Khusus Role Admin (Direktur) untuk menyetujui (Verified) / memblokir Buyer dan menetapkan Credit Limit skema TOP.
            </DialogDescription>
          </DialogHeader>
          {approveBuyerModalCustomer && (
            <form
              className="flex flex-col flex-1 min-h-0"
              onSubmit={async (e) => {
                e.preventDefault();
                setIsApprovingBuyer(true);
                try {
                  const ok = await erp.approveBuyerWithCreditLimit(approveBuyerModalCustomer.id, {
                    verificationStatus: approveBuyerStatus,
                    creditLimit: Number(approveBuyerCreditLimit) || 0,
                  });
                  if (ok) {
                    setApproveBuyerModalCustomer(null);
                  }
                } finally {
                  setIsApprovingBuyer(false);
                }
              }}
            >
              <DialogBody>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs space-y-1">
                  <div className="font-semibold text-[#0B1B3A] text-sm">
                    {approveBuyerModalCustomer.name}
                  </div>
                  <div className="font-mono text-slate-500">
                    {approveBuyerModalCustomer.code} · Skema:{' '}
                    <strong className="text-[#0B1B3A]">
                      {approveBuyerModalCustomer.paymentScheme ||
                        `NET ${approveBuyerModalCustomer.paymentTermDays} Hari`}
                    </strong>
                  </div>
                  <div className="font-mono text-slate-600">
                    NIB: {approveBuyerModalCustomer.nib || '-'} · NPWP: {approveBuyerModalCustomer.npwp || '-'}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adm-buyer-status">Status Verifikasi Admin</Label>
                  <NativeSelect
                    id="adm-buyer-status"
                    value={approveBuyerStatus}
                    onChange={(e) => setApproveBuyerStatus(e.target.value as PartnerVerificationStatus)}
                  >
                    <option value="Verified">Verified (Disetujui untuk Transaksi)</option>
                    <option value="Pending">Pending (Tahan Transaksi Tempo)</option>
                    <option value="Blacklisted">Blacklisted (Blokir Total)</option>
                  </NativeSelect>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adm-buyer-limit">Credit Limit Disetujui (IDR)</Label>
                  <Input
                    id="adm-buyer-limit"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={approveBuyerCreditLimit}
                    onChange={(e) => setApproveBuyerCreditLimit(sanitizeDigits(e.target.value))}
                    className="font-mono tabular-nums"
                  />
                  <p className="text-[11px] text-slate-500">
                    Preview:{' '}
                    <strong className="text-[#0B1B3A] font-mono">
                      {formatCurrency(Number(approveBuyerCreditLimit) || 0, 'IDR')}
                    </strong>
                  </p>
                </div>
              </DialogBody>

              <DialogFooter className="sm:justify-end">
                <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isApprovingBuyer}
                    onClick={() => setApproveBuyerModalCustomer(null)}
                  >
                    Batal
                  </Button>
                  <Button type="submit" variant="accent" disabled={isApprovingBuyer}>
                    <ShieldCheck className="h-4 w-4" />
                    {isApprovingBuyer ? 'Menyimpan...' : 'Simpan Keputusan Admin'}
                  </Button>
                </div>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* WAREHOUSE MODAL */}
      <Dialog open={warehouseModalOpen} onOpenChange={setWarehouseModalOpen}>
        <DialogContent size="md" structured>
          <DialogHeader structured>
            <DialogTitle>{editingWarehouse ? 'Edit Gudang' : 'Tambah Gudang Baru'}</DialogTitle>
            <DialogDescription>
              Atur kode gudang, nama lokasi, PIC gudang, dan alamat lengkap.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              await erp.saveWarehouse({
                isNew: !editingWarehouse,
                id: editingWarehouse?.id || '',
                code: wCode,
                name: wName,
                address: wAddress,
                picName: wPic,
                phone: wPhone,
                active: true,
              });
              setWarehouseModalOpen(false);
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="wh-code">Kode Gudang *</Label>
                  <Input id="wh-code" required value={wCode} onChange={(e) => setWCode(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wh-name">Nama Gudang *</Label>
                  <Input id="wh-name" required value={wName} onChange={(e) => setWName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wh-pic">PIC Gudang</Label>
                  <Input id="wh-pic" value={wPic} onChange={(e) => setWPic(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wh-phone">Telepon</Label>
                  <Input id="wh-phone" type="tel" value={wPhone} onChange={(e) => setWPhone(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-addr">Alamat Lengkap</Label>
                <Textarea id="wh-addr" rows={3} value={wAddress} onChange={(e) => setWAddress(e.target.value)} />
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button type="button" variant="outline" onClick={() => setWarehouseModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Gudang
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* USER MODAL */}
      <Dialog open={userModalOpen} onOpenChange={setUserModalOpen}>
        <DialogContent size="md" structured>
          <DialogHeader structured>
            <DialogTitle>{editingUser ? 'Edit Pengguna' : 'Tambah User Baru'}</DialogTitle>
            <DialogDescription>
              Daftarkan akun Google karyawan beserta departemen dan hak akses RBAC.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await erp.saveUserAccount({
                isNew: !editingUser,
                uid: editingUser?.uid,
                displayName: uDisplayName,
                email: uEmail,
                department: uDepartment,
                role: uRole,
                active: uActive,
              });
              if (ok) {
                setUserModalOpen(false);
              }
            }}
          >
            <DialogBody>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="usr-name">Nama Lengkap *</Label>
                  <Input
                    id="usr-name"
                    required
                    placeholder="Contoh: Budi Santoso"
                    value={uDisplayName}
                    onChange={(e) => setUDisplayName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="usr-email">Email Google *</Label>
                  <Input
                    id="usr-email"
                    type="email"
                    required
                    disabled={Boolean(editingUser)}
                    placeholder="nama@domestiqhub.com"
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="usr-dept">Departemen</Label>
                  <Input
                    id="usr-dept"
                    placeholder="Contoh: Procurement / Warehouse"
                    value={uDepartment}
                    onChange={(e) => setUDepartment(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="usr-role">Role RBAC</Label>
                  <NativeSelect
                    id="usr-role"
                    value={uRole}
                    disabled={editingUser?.uid === currentUser?.uid}
                    onChange={(e) => setURole(e.target.value as UserRole)}
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                {getRoleDescription(uRole)}
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="usr-active">Status Akun</Label>
                <NativeSelect
                  id="usr-active"
                  value={uActive ? 'true' : 'false'}
                  disabled={editingUser?.uid === currentUser?.uid}
                  onChange={(e) => setUActive(e.target.value === 'true')}
                >
                  <option value="true">Aktif</option>
                  <option value="false">Nonaktif</option>
                </NativeSelect>
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button type="button" variant="outline" onClick={() => setUserModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan User
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CONFIRM CLEAR DUMMY DATA MODAL */}
      <Dialog open={confirmDummyOpen} onOpenChange={setConfirmDummyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Semua Data Dummy Master?</DialogTitle>
            <DialogDescription>
              Tindakan ini hanya menghapus data bawaan/dummy sistem. Data produk, supplier, customer, atau gudang baru yang Anda buat sendiri tetap aman dan tidak terhapus.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1.5">
            <div className="font-semibold text-slate-900">
              Total data dummy yang akan dihapus: {dummyTargets.totalCount} entri
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              <div>Produk: <span className="font-mono font-semibold">{dummyTargets.productIds.length}</span></div>
              <div>Supplier: <span className="font-mono font-semibold">{dummyTargets.supplierIds.length}</span></div>
              <div>Customer: <span className="font-mono font-semibold">{dummyTargets.customerIds.length}</span></div>
              <div>Gudang: <span className="font-mono font-semibold">{dummyTargets.warehouseIds.length}</span></div>
              <div>Kategori: <span className="font-mono font-semibold">{dummyTargets.categoryIds.length}</span></div>
              <div>Satuan: <span className="font-mono font-semibold">{dummyTargets.uomIds.length}</span></div>
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              Data dummy yang sudah dihapus tidak akan muncul kembali saat Anda login berikutnya.
            </p>
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isClearingDummy}
              onClick={() => setConfirmDummyOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isClearingDummy}
              onClick={async () => {
                setIsClearingDummy(true);
                try {
                  await erp.clearDummyMasterData();
                  setConfirmDummyOpen(false);
                } finally {
                  setIsClearingDummy(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isClearingDummy ? 'Menghapus...' : 'Ya, Hapus Data Dummy'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CONFIRM DELETE MASTER RECORD DIALOG */}
      <Dialog open={!!confirmDelete} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmDelete?.title}</DialogTitle>
            <DialogDescription>{confirmDelete?.description}</DialogDescription>
          </DialogHeader>
          {confirmDelete && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800">
              {confirmDelete.detail}
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isConfirmDeleting}
              onClick={() => setConfirmDelete(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={isConfirmDeleting}
              onClick={async () => {
                if (!confirmDelete) return;
                setIsConfirmDeleting(true);
                try {
                  await confirmDelete.onConfirm();
                  setConfirmDelete(null);
                } finally {
                  setIsConfirmDeleting(false);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {isConfirmDeleting ? 'Menghapus...' : 'Ya, Hapus Permanen'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* BULK CSV IMPORT MODAL (PRODUCTS / SUPPLIERS) */}
      <Dialog
        open={importKind !== null}
        onOpenChange={(open) => {
          if (!open) setImportKind(null);
        }}
      >
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>
              {importKind === 'products'
                ? 'Import Massal Katalog Produk (CSV)'
                : 'Import Massal Supplier (CSV)'}
            </DialogTitle>
            <DialogDescription>
              Unggah file CSV atau tempel baris CSV sesuai template kolom standar ERP untuk menambahkan banyak data sekaligus.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1 flex-1 min-w-[200px]">
                <Label htmlFor="master-csv-file">Pilih File CSV (.csv)</Label>
                <Input
                  id="master-csv-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setImportCsvText(await file.text());
                  }}
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (importKind === 'products') {
                      exportTableToCsv(
                        'Template_Import_Produk',
                        ['SKU', 'Nama', 'Kategori', 'Satuan', 'Harga Beli', 'Harga Jual', 'Min Stok', 'Jasa'],
                        [['PRD-NEW-01', 'Helm Proyek SNI Biru', 'Safety & PPE', 'PCS', 65000, 95000, 10, 'false']]
                      );
                    } else {
                      exportTableToCsv(
                        'Template_Import_Supplier',
                        ['Kode', 'Nama', 'Kategori', 'NPWP', 'PIC', 'Telepon', 'Email', 'Skema', 'Term'],
                        [['SUP-NEW-01', 'PT Mitra Logam Jaya', 'Safety/MRO', '01.234.567.8-012.000', 'Budi Santoso', '081234567890', 'sales@mitralogam.id', 'TOP', 30]]
                      );
                    }
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Template CSV
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (importKind === 'products') {
                      setImportCsvText(
                        'SKU,Nama,Kategori,Satuan,Harga Beli,Harga Jual,Min Stok,Jasa\nPRD-CSV-001,Sarung Tangan Safety Nitril,Safety & PPE,PASANG,18000,28500,20,false'
                      );
                    } else {
                      setImportCsvText(
                        'Kode,Nama,Kategori,NPWP,PIC,Telepon,Email,Skema,Term\nSUP-CSV-001,PT Baja Nusantara Industri,Raw Material,02.111.222.3-444.000,Hendra Wijaya,081398765432,vendor@bajanusantara.co.id,TOP,30'
                      );
                    }
                  }}
                >
                  Muat Contoh CSV
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="master-csv-text">Isi CSV</Label>
              <Textarea
                id="master-csv-text"
                rows={5}
                value={importCsvText}
                onChange={(e) => setImportCsvText(e.target.value)}
                placeholder={
                  importKind === 'products'
                    ? 'SKU,Nama,Kategori,Satuan,Harga Beli,Harga Jual,Min Stok,Jasa'
                    : 'Kode,Nama,Kategori,NPWP,PIC,Telepon,Email,Skema,Term'
                }
                className="font-mono text-xs"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-semibold text-[#0B1B3A]">
                Pratinjau Import:{' '}
                {importKind === 'products'
                  ? `${importPreview.products.length} produk valid siap diimport`
                  : `${importPreview.suppliers.length} supplier valid siap diimport`}
              </div>
              {importPreview.errors.length > 0 && (
                <ul className="list-disc pl-4 text-red-700 space-y-0.5 text-[11px]">
                  {importPreview.errors.slice(0, 4).map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={importBusy}
              onClick={() => setImportKind(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="accent"
              disabled={
                importBusy ||
                (importKind === 'products'
                  ? importPreview.products.length === 0
                  : importPreview.suppliers.length === 0)
              }
              onClick={async () => {
                if (!importKind) return;
                setImportBusy(true);
                try {
                  if (importKind === 'products') {
                    await erp.bulkImportProducts(importPreview.products);
                  } else {
                    await erp.bulkImportSuppliers(importPreview.suppliers);
                  }
                  setImportKind(null);
                  setImportCsvText('');
                } finally {
                  setImportBusy(false);
                }
              }}
            >
              {importBusy ? 'Mengimport...' : 'Import Sekarang'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
