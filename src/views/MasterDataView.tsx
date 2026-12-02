import {
  Ban,
  Check,
  CheckCircle2,
  Download,
  Lock,
  Mail,
  MapPin,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { usePrintDocument } from '../components/PrintableDocumentModal';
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
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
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
import { RichTextDescriptionEditor } from '../components/RichTextDescriptionEditor';
import { getCategoriesByLevel, getEffectiveCatalogBrands } from '../models/catalogModel';
import {
  paginateItems,
  parseMasterImportCsv,
} from '../models/erpUpgrades';
import {
  buildBuyerRegistrationPrintDoc,
  buildSupplierRegistrationPrintDoc,
  buildSuratJalanPrintDoc,
} from '../models/printDocumentModel';
import { ALL_ROLES, getRoleDescription, hasPermission } from '../models/rbac';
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
import {
  exportBuyerRegistrationPdf,
  exportSupplierRegistrationPdf,
  exportSuratJalanPdf,
  exportTableToCsv,
} from '../services/exportService';
import { compressCatalogPhotoWithStats, formatFileSizeLabel } from '../utils/mediaUtils';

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
  const { state, currentUser } = erp;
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

  // Product form state
  const [pSku, setPSku] = useState('');
  const [pName, setPName] = useState('');
  const [pIsService, setPIsService] = useState(false);
  const [pCatId, setPCatId] = useState(state.categories[0]?.id || 'cat_ppe');
  const [pSubCatId, setPSubCatId] = useState('');
  const [pSubSubCatId, setPSubSubCatId] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pUom, setPUom] = useState(state.uoms[0]?.code || 'PCS');
  const [pCurr, setPCurr] = useState<CurrencyCode>('IDR');
  const [pBuy, setPBuy] = useState('0');
  const [pSell, setPSell] = useState('0');
  const [pMin, setPMin] = useState('10');
  const [pMax, setPMax] = useState('200');
  const [pDesc, setPDesc] = useState('');
  const [pDescHtml, setPDescHtml] = useState('');
  const [pGalleryImages, setPGalleryImages] = useState<string[]>([]);
  const [pVariants, setPVariants] = useState<CatalogVariation[]>([]);
  const [variantAttrDraft, setVariantAttrDraft] = useState('Warna');
  const [variantNameDraft, setVariantNameDraft] = useState('');
  const [variantSkuDraft, setVariantSkuDraft] = useState('');
  const [compressionStatsLabel, setCompressionStatsLabel] = useState('');
  const [pPhotoFile, setPPhotoFile] = useState<File | null>(null);

  const masterL1Categories = useMemo(() => {
    return getCategoriesByLevel(state.catalogCategories, 1, undefined, { onlyActive: false });
  }, [state.catalogCategories]);

  const masterL2Categories = useMemo(() => {
    if (!pCatId) return [];
    return getCategoriesByLevel(state.catalogCategories, 2, pCatId, { onlyActive: false });
  }, [state.catalogCategories, pCatId]);

  const masterL3Categories = useMemo(() => {
    if (!pSubCatId) return [];
    return getCategoriesByLevel(state.catalogCategories, 3, pSubCatId, { onlyActive: false });
  }, [state.catalogCategories, pSubCatId]);

  const effectiveMasterBrands = useMemo(
    () => getEffectiveCatalogBrands(state.settings.catalogBrands || [], state.catalogItems),
    [state.settings.catalogBrands, state.catalogItems]
  );

  // Quick Category & Brand state for Product modal
  const [showQuickL1Box, setShowQuickL1Box] = useState(false);
  const [quickL1Name, setQuickL1Name] = useState('');
  const [showQuickL2Box, setShowQuickL2Box] = useState(false);
  const [quickL2Name, setQuickL2Name] = useState('');
  const [showQuickL3Box, setShowQuickL3Box] = useState(false);
  const [quickL3Name, setQuickL3Name] = useState('');
  const [showQuickBrandBox, setShowQuickBrandBox] = useState(false);
  const [quickBrandName, setQuickBrandName] = useState('');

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

  // Master hierarchy & brand management state
  const [masterHierarchyTab, setMasterHierarchyTab] = useState<'l1' | 'l2' | 'l3' | 'brand'>('l1');
  const [masterCatFormId, setMasterCatFormId] = useState<string | null>(null);
  const [masterCatParentId, setMasterCatParentId] = useState('');
  const [masterCatName, setMasterCatName] = useState('');
  const [masterCatDesc, setMasterCatDesc] = useState('');
  const [savingMasterCat, setSavingMasterCat] = useState(false);
  const [masterBrandFormId, setMasterBrandFormId] = useState<string | null>(null);
  const [masterBrandName, setMasterBrandName] = useState('');
  const [masterBrandDesc, setMasterBrandDesc] = useState('');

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

  // Quick Category, Supplier Category & UOM forms
  const [newCatCode, setNewCatCode] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newUomCode, setNewUomCode] = useState('');
  const [newUomName, setNewUomName] = useState('');
  const [newSupCat, setNewSupCat] = useState('');
  const [editingSupCat, setEditingSupCat] = useState<{ original: string; value: string } | null>(null);
  const [isSavingSupCats, setIsSavingSupCats] = useState(false);

  // User form state
  const [uDisplayName, setUDisplayName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uDepartment, setUDepartment] = useState('');
  const [uRole, setURole] = useState<UserRole>('Purchasing');
  const [uActive, setUActive] = useState(true);

  const q = search.trim().toLowerCase();

  const openProductForm = (prod?: Product) => {
    setEditingProduct(prod || null);
    setPSku(prod?.sku || `PRD-${String(state.products.length + 1).padStart(3, '0')}`);
    setPName(prod?.name || '');
    setPIsService(Boolean(prod?.isService));
    setPCatId(prod?.categoryId || masterL1Categories[0]?.id || state.categories[0]?.id || '');
    setPSubCatId(prod?.subCategoryId || '');
    setPSubSubCatId(prod?.subSubCategoryId || '');
    setPBrand(prod?.brand || '');
    setPUom(prod?.uomCode || state.uoms[0]?.code || 'PCS');
    setPCurr(prod?.currency || 'IDR');
    setPBuy(String(prod?.buyPrice ?? 0));
    setPSell(String(prod?.sellPrice ?? 0));
    setPMin(String(prod?.isService ? 0 : (prod?.minStock ?? 10)));
    setPMax(String(prod?.isService ? 0 : (prod?.maxStock ?? 200)));
    setPDesc(prod?.description || '');
    setPDescHtml(prod?.descriptionHtml || '');
    setPGalleryImages(prod?.galleryImages?.length ? prod.galleryImages : (prod?.imageUrl ? [prod.imageUrl] : []));
    setPVariants(prod?.variants || []);
    setPPhotoFile(null);
    setCompressionStatsLabel('');
    setShowQuickL1Box(false);
    setQuickL1Name('');
    setShowQuickL2Box(false);
    setQuickL2Name('');
    setShowQuickL3Box(false);
    setQuickL3Name('');
    setShowQuickBrandBox(false);
    setQuickBrandName('');
    setProductModalOpen(true);
  };

  const handleAddMasterVariant = () => {
    if (!variantNameDraft.trim()) return;
    const newVar: CatalogVariation = {
      id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      attributeType: variantAttrDraft.trim() || 'Warna',
      name: variantNameDraft.trim(),
      ...(variantSkuDraft.trim() ? { sku: variantSkuDraft.trim().toUpperCase() } : {}),
    };
    setPVariants([...pVariants, newVar]);
    setVariantNameDraft('');
    setVariantSkuDraft('');
  };

  const handleQuickCreateL1 = async () => {
    if (!quickL1Name.trim()) return;
    const created = await erp.saveCatalogCategory({
      name: quickL1Name.trim(),
      description: '',
      level: 1,
      parentId: null,
      sortOrder: masterL1Categories.length + 1,
      active: true,
      isNew: true,
    });
    if (created) {
      setPCatId(created.id);
      setPSubCatId('');
      setPSubSubCatId('');
      setQuickL1Name('');
      setShowQuickL1Box(false);
      toast.success(`Kategori Utama "${created.name}" berhasil ditambahkan.`);
    }
  };

  const handleQuickCreateL2 = async () => {
    if (!quickL2Name.trim() || !pCatId) {
      toast.error('Pilih Kategori Utama (Level 1) terlebih dahulu.');
      return;
    }
    const created = await erp.saveCatalogCategory({
      name: quickL2Name.trim(),
      description: '',
      level: 2,
      parentId: pCatId,
      sortOrder: masterL2Categories.length + 1,
      active: true,
      isNew: true,
    });
    if (created) {
      setPSubCatId(created.id);
      setPSubSubCatId('');
      setQuickL2Name('');
      setShowQuickL2Box(false);
      toast.success(`Sub-kategori "${created.name}" berhasil ditambahkan.`);
    }
  };

  const handleQuickCreateL3 = async () => {
    if (!quickL3Name.trim() || !pSubCatId) {
      toast.error('Pilih Sub-kategori (Level 2) terlebih dahulu.');
      return;
    }
    const created = await erp.saveCatalogCategory({
      name: quickL3Name.trim(),
      description: '',
      level: 3,
      parentId: pSubCatId,
      sortOrder: masterL3Categories.length + 1,
      active: true,
      isNew: true,
    });
    if (created) {
      setPSubSubCatId(created.id);
      setQuickL3Name('');
      setShowQuickL3Box(false);
      toast.success(`Sub-sub-kategori "${created.name}" berhasil ditambahkan.`);
    }
  };

  const handleQuickCreateBrand = async () => {
    if (!quickBrandName.trim()) return;
    const ok = await erp.saveCatalogBrand({
      name: quickBrandName.trim(),
      active: true,
      isNew: true,
    });
    if (ok) {
      setPBrand(quickBrandName.trim());
      setQuickBrandName('');
      setShowQuickBrandBox(false);
      toast.success(`Brand "${quickBrandName.trim()}" berhasil ditambahkan.`);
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
      (p.categoryName || '').toLowerCase().includes(q)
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

  const prodPagination = useMemo(
    () => paginateItems(filteredProducts, prodPage, prodPageSize),
    [filteredProducts, prodPage, prodPageSize]
  );
  const supPagination = useMemo(
    () => paginateItems(filteredSuppliers, supPage, supPageSize),
    [filteredSuppliers, supPage, supPageSize]
  );
  const cusPagination = useMemo(
    () => paginateItems(filteredCustomers, cusPage, cusPageSize),
    [filteredCustomers, cusPage, cusPageSize]
  );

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
          <TabsTrigger value="refs">{tr('Kategori & Satuan', 'Categories & UoM')}</TabsTrigger>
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
                            <div className="font-semibold text-[#0B1B3A] truncate">{p.name}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {p.sku} · {p.categoryName}
                            </div>
                          </div>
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
                            <div className="flex items-center gap-3">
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
                                <div className="font-medium text-slate-900 flex items-center gap-1.5 flex-wrap">
                                  <span>{p.name}</span>
                                  {p.isService && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#EBF3FA] text-[#154C7E] text-[10px] font-semibold">
                                      Service / Non-Stok
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {p.sku} · {p.uomCode}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{p.categoryName}</td>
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

        {/* CATEGORIES & UOMS TAB */}
        <TabsContent value="refs">
          <div className="space-y-6">
            <Card>
              <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-50/70">
                <div>
                  <div className="text-sm font-bold text-[#0B1B3A]">Manajemen Hierarki Kategori Produk &amp; Brand</div>
                  <div className="text-xs text-slate-500">Kelola Kategori Utama (Lv 1), Sub-kategori (Lv 2), Sub-sub-kategori (Lv 3), dan Brand.</div>
                </div>
                <div className="flex border border-slate-200 rounded-lg bg-white overflow-hidden">
                  {[
                    { key: 'l1', label: 'Lv 1 (Utama)' },
                    { key: 'l2', label: 'Lv 2 (Sub)' },
                    { key: 'l3', label: 'Lv 3 (Sub-Sub)' },
                    { key: 'brand', label: 'Brand / Merek' },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setMasterHierarchyTab(tab.key as any)}
                      className={cn(
                        'px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                        masterHierarchyTab === tab.key
                          ? 'bg-[#1B5E99] text-white'
                          : 'bg-white text-slate-700 hover:bg-slate-50'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              <CardContent className="p-4">
                {masterHierarchyTab !== 'brand' ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!masterCatName.trim()) return;
                        setSavingMasterCat(true);
                        try {
                          const level = masterHierarchyTab === 'l3' ? 3 : masterHierarchyTab === 'l2' ? 2 : 1;
                          const ok = await erp.saveCatalogCategory({
                            id: masterCatFormId || undefined,
                            name: masterCatName.trim(),
                            description: masterCatDesc.trim(),
                            parentId: masterHierarchyTab === 'l1' ? null : masterCatParentId || null,
                            level: level as any,
                            sortOrder: 0,
                            active: true,
                            isNew: !masterCatFormId,
                          });
                          if (ok) {
                            setMasterCatFormId(null);
                            setMasterCatName('');
                            setMasterCatDesc('');
                            setMasterCatParentId('');
                            toast.success(masterCatFormId ? 'Kategori berhasil diperbarui.' : 'Kategori berhasil ditambahkan.');
                          }
                        } finally {
                          setSavingMasterCat(false);
                        }
                      }}
                      className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200"
                    >
                      <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                        {masterCatFormId ? 'Edit Kategori' : `Tambah ${masterHierarchyTab === 'l3' ? 'Sub-sub-kategori (Lv 3)' : masterHierarchyTab === 'l2' ? 'Sub-kategori (Lv 2)' : 'Kategori Utama (Lv 1)'}`}
                      </div>

                      {masterHierarchyTab === 'l2' && (
                        <div className="space-y-1">
                          <Label>Pilih Kategori Utama (Lv 1) *</Label>
                          <NativeSelect
                            value={masterCatParentId}
                            onChange={(e) => setMasterCatParentId(e.target.value)}
                          >
                            <option value="">-- Pilih Kategori Utama --</option>
                            {getCategoriesByLevel(state.catalogCategories, 1, undefined, { onlyActive: false }).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>
                      )}

                      {masterHierarchyTab === 'l3' && (
                        <div className="space-y-1">
                          <Label>Pilih Sub-kategori (Lv 2) *</Label>
                          <NativeSelect
                            value={masterCatParentId}
                            onChange={(e) => setMasterCatParentId(e.target.value)}
                          >
                            <option value="">-- Pilih Sub-kategori --</option>
                            {getCategoriesByLevel(state.catalogCategories, 2, undefined, { onlyActive: false }).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label>Nama Kategori *</Label>
                        <Input
                          value={masterCatName}
                          onChange={(e) => setMasterCatName(e.target.value)}
                          placeholder="Nama kategori..."
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Deskripsi</Label>
                        <Input
                          value={masterCatDesc}
                          onChange={(e) => setMasterCatDesc(e.target.value)}
                          placeholder="Deskripsi singkat..."
                        />
                      </div>
                      <div className="flex gap-2 pt-2">
                        <Button type="submit" size="sm" disabled={savingMasterCat}>
                          {savingMasterCat ? 'Menyimpan...' : masterCatFormId ? 'Perbarui' : 'Simpan'}
                        </Button>
                        {masterCatFormId && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setMasterCatFormId(null);
                              setMasterCatName('');
                              setMasterCatDesc('');
                              setMasterCatParentId('');
                            }}
                          >
                            Batal
                          </Button>
                        )}
                      </div>
                    </form>

                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                        Daftar {masterHierarchyTab === 'l3' ? 'Level 3' : masterHierarchyTab === 'l2' ? 'Level 2' : 'Level 1'} ({getCategoriesByLevel(state.catalogCategories, masterHierarchyTab === 'l3' ? 3 : masterHierarchyTab === 'l2' ? 2 : 1, undefined, { onlyActive: false }).length})
                      </div>
                      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                        {getCategoriesByLevel(
                          state.catalogCategories,
                          masterHierarchyTab === 'l3' ? 3 : masterHierarchyTab === 'l2' ? 2 : 1,
                          undefined,
                          { onlyActive: false }
                        ).map((cat) => (
                          <div key={cat.id} className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-xs font-bold text-[#0B1B3A]">{cat.name}</div>
                              {cat.description && <div className="text-[11px] text-slate-500">{cat.description}</div>}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setMasterCatFormId(cat.id);
                                  setMasterCatName(cat.name);
                                  setMasterCatDesc(cat.description || '');
                                  setMasterCatParentId(cat.parentId || '');
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Kategori?',
                                    description: 'Kategori ini akan dihapus permanen dari sistem.',
                                    detail: cat.name,
                                    onConfirm: async () => {
                                      await erp.deleteCatalogCategory(cat.id);
                                    },
                                  })
                                }
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Brand Tab */
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!masterBrandName.trim()) return;
                        setSavingMasterCat(true);
                        try {
                          const ok = await erp.saveCatalogBrand({
                            id: masterBrandFormId || undefined,
                            name: masterBrandName.trim(),
                            description: masterBrandDesc.trim(),
                            active: true,
                            isNew: !masterBrandFormId,
                          });
                          if (ok) {
                            setMasterBrandFormId(null);
                            setMasterBrandName('');
                            setMasterBrandDesc('');
                            toast.success(masterBrandFormId ? 'Brand berhasil diperbarui.' : 'Brand berhasil ditambahkan.');
                          }
                        } finally {
                          setSavingMasterCat(false);
                        }
                      }}
                      className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200"
                    >
                      <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                        {masterBrandFormId ? 'Edit Brand' : 'Tambah Brand / Merek Baru'}
                      </div>
                      <div className="space-y-1">
                        <Label>Nama Brand *</Label>
                        <Input
                          value={masterBrandName}
                          onChange={(e) => setMasterBrandName(e.target.value)}
                          placeholder="Cth: 3M, MSA Safety..."
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Deskripsi / Asal</Label>
                        <Input
                          value={masterBrandDesc}
                          onChange={(e) => setMasterBrandDesc(e.target.value)}
                          placeholder="Cth: Standar USA..."
                        />
                      </div>
                      <div className="flex gap-2 pt-2">
                        <Button type="submit" size="sm" disabled={savingMasterCat}>
                          {savingMasterCat ? 'Menyimpan...' : masterBrandFormId ? 'Perbarui Brand' : 'Simpan Brand'}
                        </Button>
                        {masterBrandFormId && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setMasterBrandFormId(null);
                              setMasterBrandName('');
                              setMasterBrandDesc('');
                            }}
                          >
                            Batal
                          </Button>
                        )}
                      </div>
                    </form>

                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#0B1B3A] uppercase tracking-wider">
                        Daftar Brand Terdaftar ({(state.settings.catalogBrands || []).length})
                      </div>
                      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                        {(state.settings.catalogBrands || []).map((brand) => (
                          <div key={brand.id} className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-xs font-bold text-[#0B1B3A]">{brand.name}</div>
                              {brand.description && <div className="text-[11px] text-slate-500">{brand.description}</div>}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setMasterBrandFormId(brand.id);
                                  setMasterBrandName(brand.name);
                                  setMasterBrandDesc(brand.description || '');
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Brand?',
                                    description: 'Brand ini akan dihapus permanen.',
                                    detail: brand.name,
                                    onConfirm: async () => {
                                      await erp.deleteCatalogBrand(brand.id);
                                    },
                                  })
                                }
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
              <Card>
                <div className="p-4 border-b border-slate-100 font-semibold text-sm text-[#0B1B3A]">
                  Kategori Produk ({state.categories.length})
                </div>
                <CardContent className="space-y-4">
                  {canWrite && (
                    <form
                      className="flex flex-col sm:flex-row gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newCatCode.trim() || !newCatName.trim()) return;
                        void erp.saveCategory({ code: newCatCode, name: newCatName });
                        setNewCatCode('');
                        setNewCatName('');
                      }}
                    >
                      <Input
                        placeholder="Kode (ex: SAF)"
                        value={newCatCode}
                        onChange={(e) => setNewCatCode(e.target.value)}
                        className="w-full sm:w-28"
                      />
                      <Input
                        placeholder="Nama Kategori"
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                      />
                      <Button type="submit" size="sm" className="w-full sm:w-auto shrink-0">
                        Tambah
                      </Button>
                    </form>
                  )}
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                    {state.categories.length === 0 ? (
                      <div className="px-3 py-6 text-center text-xs text-slate-500">
                        Belum ada kategori produk.
                      </div>
                    ) : (
                      state.categories.map((c) => (
                        <div key={c.id} className="px-3 py-2.5 text-xs flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">{c.name}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-slate-500">{c.code}</span>
                            {canDeleteMaster && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={`Hapus kategori ${c.name}`}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Hapus Kategori Produk?',
                                    description: 'Kategori yang dipilih akan dihapus permanen.',
                                    detail: `${c.code} — ${c.name}`,
                                    onConfirm: async () => {
                                      await erp.deleteCategory(c.id);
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

      {/* PRODUCT MODAL */}
      <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
        <DialogContent size="lg" structured>
          <DialogHeader structured>
            <DialogTitle>{editingProduct ? 'Edit Produk / Layanan' : 'Tambah Produk / Layanan Baru'}</DialogTitle>
            <DialogDescription>
              Lengkapi tipe item, kode SKU, harga beli/jual, stok minimum, dan foto produk.
            </DialogDescription>
          </DialogHeader>
           <form
            className="flex flex-col flex-1 min-h-0"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pSku.trim() || !pName.trim()) return;
              const defaultStocks: Record<string, number> = {};
              if (!pIsService) {
                state.warehouses.forEach((w) => {
                  defaultStocks[w.id] = editingProduct?.warehouseStocks[w.id] ?? 0;
                });
              }
              const ok = await erp.saveProduct({
                isNew: !editingProduct,
                id: editingProduct?.id || '',
                sku: pSku,
                name: pName,
                categoryId: pCatId,
                subCategoryId: pSubCatId || null,
                subSubCategoryId: pSubSubCatId || null,
                brand: pBrand,
                uomCode: pUom,
                currency: pCurr,
                buyPrice: Number(pBuy),
                sellPrice: Number(pSell),
                minStock: pIsService ? 0 : Number(pMin),
                maxStock: pIsService ? 0 : Number(pMax),
                isService: pIsService,
                description: pDesc,
                descriptionHtml: pDescHtml,
                imageUrl: pGalleryImages[0] || editingProduct?.imageUrl || '',
                galleryImages: pGalleryImages,
                variants: pVariants,
                warehouseStocks: defaultStocks,
                active: true,
                photoFile: pPhotoFile,
              });
              if (ok) {
                setProductModalOpen(false);
              }
            }}
          >
            <DialogBody className="space-y-6">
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
                      Menambah &amp; mengurangi stok gudang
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
              </div>

              {/* Multi-level Category Hierarchy & Brand */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-3">
                {/* Level 1 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="m-cat-l1">Kategori Utama (Lv 1) *</Label>
                    <button
                      type="button"
                      onClick={() => setShowQuickL1Box((p) => !p)}
                      className="text-[11px] font-medium text-[#1B5E99] hover:underline cursor-pointer"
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
                        className="text-xs"
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateL1()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      id="m-cat-l1"
                      value={pCatId}
                      onChange={(e) => {
                        setPCatId(e.target.value);
                        setPSubCatId('');
                        setPSubSubCatId('');
                      }}
                    >
                      <option value="">-- Pilih Kategori Utama --</option>
                      {(masterL1Categories.length > 0 ? masterL1Categories : state.categories).map((c) => (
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
                    <Label htmlFor="m-cat-l2">Sub-kategori (Lv 2)</Label>
                    {pCatId && (
                      <button
                        type="button"
                        onClick={() => setShowQuickL2Box((p) => !p)}
                        className="text-[11px] font-medium text-[#1B5E99] hover:underline cursor-pointer"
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
                        className="text-xs"
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateL2()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      id="m-cat-l2"
                      value={pSubCatId}
                      onChange={(e) => {
                        setPSubCatId(e.target.value);
                        setPSubSubCatId('');
                      }}
                      disabled={!pCatId}
                    >
                      <option value="">-- Pilih Sub-kategori --</option>
                      {masterL2Categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </div>

                {/* Level 3 Sub-sub-category */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="m-cat-l3">Sub-sub-kategori (Lv 3)</Label>
                    {pSubCatId && (
                      <button
                        type="button"
                        onClick={() => setShowQuickL3Box((p) => !p)}
                        className="text-[11px] font-medium text-[#1B5E99] hover:underline cursor-pointer"
                      >
                        + Buat Baru
                      </button>
                    )}
                  </div>
                  {showQuickL3Box ? (
                    <div className="flex gap-1.5">
                      <Input
                        value={quickL3Name}
                        onChange={(e) => setQuickL3Name(e.target.value)}
                        placeholder="Nama Level 3..."
                        className="text-xs"
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateL3()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      id="m-cat-l3"
                      value={pSubSubCatId}
                      onChange={(e) => setPSubSubCatId(e.target.value)}
                      disabled={!pSubCatId}
                    >
                      <option value="">-- Opsional (Lv 3) --</option>
                      {masterL3Categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </div>

                {/* Brand */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="m-brand">Brand / Merek</Label>
                    <button
                      type="button"
                      onClick={() => setShowQuickBrandBox((p) => !p)}
                      className="text-[11px] font-medium text-[#1B5E99] hover:underline cursor-pointer"
                    >
                      + Buat Baru
                    </button>
                  </div>
                  {showQuickBrandBox ? (
                    <div className="flex gap-1.5">
                      <Input
                        value={quickBrandName}
                        onChange={(e) => setQuickBrandName(e.target.value)}
                        placeholder="Nama Brand..."
                        className="text-xs"
                      />
                      <Button type="button" size="sm" onClick={() => void handleQuickCreateBrand()}>
                        Simpan
                      </Button>
                    </div>
                  ) : (
                    <NativeSelect
                      id="m-brand"
                      value={pBrand}
                      onChange={(e) => setPBrand(e.target.value)}
                    >
                      <option value="">-- Pilih Brand --</option>
                      {effectiveMasterBrands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="prd-sku">Kode SKU *</Label>
                  <Input id="prd-sku" required value={pSku} onChange={(e) => setPSku(e.target.value)} />
                </div>
                <div className="space-y-1.5">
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
                  <div className="grid grid-cols-2 gap-3 sm:col-span-2">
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

              {/* Rich Text Description Editor */}
              <div className="border-t border-slate-100 pt-4 space-y-2">
                <Label>Deskripsi Rich Text (Bergaya MS-Word)</Label>
                <RichTextDescriptionEditor
                  value={pDescHtml}
                  onChange={(html) => setPDescHtml(html)}
                  placeholder="Tuliskan spesifikasi teknis, keunggulan, &amp; informasi produk secara terformat..."
                />
                <input
                  type="hidden"
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                />
              </div>

              {/* Multi-Photo Gallery & Compression */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Galeri Foto Produk (Multi-upload &amp; Kompresi Otomatis)</Label>
                  {compressionStatsLabel && (
                    <span className="text-[11px] font-medium text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                      {compressionStatsLabel}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {pGalleryImages.map((imgUrl, idx) => {
                    const isPrimary = pGalleryImages[0] === imgUrl;
                    return (
                      <div key={idx} className="relative group rounded-xl border border-slate-200 overflow-hidden bg-slate-50 aspect-square flex items-center justify-center">
                        <img src={imgUrl} alt={`Foto ${idx + 1}`} className="w-full h-full object-cover" />
                        {isPrimary && (
                          <span className="absolute top-1.5 left-1.5 bg-[#1B5E99] text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow">
                            Utama
                          </span>
                        )}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5">
                          {!isPrimary && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [imgUrl, ...pGalleryImages.filter((_, i) => i !== idx)];
                                setPGalleryImages(next);
                              }}
                              className="px-2 py-1 bg-white text-slate-800 text-[10px] font-semibold rounded shadow hover:bg-slate-100"
                            >
                              Jadikan Utama
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPGalleryImages(pGalleryImages.filter((_, i) => i !== idx))}
                            className="p-1 bg-red-600 text-white rounded shadow hover:bg-red-700"
                            aria-label="Hapus foto"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  <label className="border border-dashed border-slate-300 rounded-xl aspect-square flex flex-col items-center justify-center p-2 text-center cursor-pointer hover:bg-slate-50 transition text-slate-500">
                    <Upload className="h-5 w-5 text-[#1B5E99] mb-1" />
                    <span className="text-[11px] font-semibold text-[#0B1B3A]">Tambah Foto</span>
                    <span className="text-[9px] text-slate-400">Otomatis kompres</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={async (e) => {
                        const files = e.target.files;
                        if (!files || files.length === 0) return;
                        const next = [...pGalleryImages];
                        for (let i = 0; i < files.length; i++) {
                          try {
                            const res = await compressCatalogPhotoWithStats(files[i]);
                            next.push(res.dataUrl);
                            setCompressionStatsLabel(`Kompresi: ${formatFileSizeLabel(res.originalBytes)} → ${formatFileSizeLabel(res.compressedBytes)} (${res.savedPercent}% lebih kecil, ${res.width}x${res.height}px)`);
                          } catch {
                            next.push(URL.createObjectURL(files[i]));
                          }
                        }
                        setPGalleryImages(next);
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Variations Builder */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <Label>Variasi Produk (Contoh: Warna, Ukuran, Kapasitas)</Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input
                    value={variantAttrDraft}
                    onChange={(e) => setVariantAttrDraft(e.target.value)}
                    placeholder="Tipe Atribut (Cth: Warna)"
                  />
                  <Input
                    value={variantNameDraft}
                    onChange={(e) => setVariantNameDraft(e.target.value)}
                    placeholder="Nama Varian (Cth: Merah / XL)"
                  />
                  <div className="flex gap-2">
                    <Input
                      value={variantSkuDraft}
                      onChange={(e) => setVariantSkuDraft(e.target.value)}
                      placeholder="SKU Varian (Opsional)"
                    />
                    <Button type="button" onClick={handleAddMasterVariant} variant="outline">
                      + Tambah
                    </Button>
                  </div>
                </div>
                {pVariants.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {pVariants.map((v) => (
                      <div key={v.id} className="flex items-center gap-1.5 bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1 text-xs">
                        <span className="font-semibold text-[#0B1B3A]">{v.attributeType}:</span>
                        <span>{v.name}</span>
                        {v.sku && <span className="text-[10px] text-slate-500 font-mono">({v.sku})</span>}
                        <button
                          type="button"
                          onClick={() => setPVariants(pVariants.filter((item) => item.id !== v.id))}
                          className="text-red-500 hover:text-red-700 ml-1"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </DialogBody>

            <DialogFooter className="sm:justify-end">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <Button type="button" variant="outline" onClick={() => setProductModalOpen(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="accent">
                  Simpan Produk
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
