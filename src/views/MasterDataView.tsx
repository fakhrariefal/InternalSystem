import {
  Package,
  Search,
  Tags,
  Trash2,
  Users,
  UserCog,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { ModuleTabBar, SegmentedSubToggle } from '../components/SubMenuNav';
import { DensityToggleButton } from '../components/ui/DataTableEnhancements';
import {
  Button,
  Input,
  Tabs,
} from '../components/ui/primitives';
import { resolvePrimarySubTab } from '../models/navigationModel';
import type { ErpController } from '../controllers/useErpController';
import {
  BuyerApproveLimitDialog,
  CustomerFormDrawer,
} from '../features/master-data/components/CustomerFormDrawer';
import { CustomerTable } from '../features/master-data/components/CustomerTable';
import type { ConfirmDeletePayload } from '../features/master-data/components/masterDataShared';
import { MasterRefsTabSection } from '../features/master-data/components/MasterRefsTabSection';
import {
  ConfirmClearDummyDialog,
  ConfirmDeleteMasterDialog,
  MasterBulkCsvImportDialog,
} from '../features/master-data/components/MasterUtilityDialogs';
import { ProductFormDrawer } from '../features/master-data/components/ProductFormDrawer';
import { ProductTable } from '../features/master-data/components/ProductTable';
import { SupplierFormDrawer } from '../features/master-data/components/SupplierFormDrawer';
import { SupplierTable } from '../features/master-data/components/SupplierTable';
import {
  UserFormDialog,
  UsersTabSection,
} from '../features/master-data/components/UsersTabSection';
import {
  WarehouseFormDialog,
  WarehouseTabSection,
} from '../features/master-data/components/WarehouseTabSection';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  computeMissingLegacyL1Categories,
  getCategoriesByLevel,
  getEffectiveCatalogBrands,
} from '../models/catalogModel';
import {
  findSeededDummyMasterTargets,
  isLowStockProduct,
  normalizeSupplierCategories,
} from '../models/erpLogic';
import { hasPermission } from '../models/rbac';
import { createInitialSeedState } from '../models/seedData';
import type { Customer, Product, Supplier, UserProfile, Warehouse } from '../models/types';

export function MasterDataView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const { openDetailDrawer, getModuleTab, setModuleTab, quickCreateIntent, clearQuickCreate } =
    useUiPreferences();

  const canWrite = hasPermission(currentUser?.role, 'master:write');
  const canWriteSupplier = hasPermission(currentUser?.role, 'supplier:write');
  const canWriteBuyer = hasPermission(currentUser?.role, 'buyer:write');
  const canApprovePartner = hasPermission(currentUser?.role, 'partner:approve');
  const isWarehouseFieldView = currentUser?.role === 'Warehouse';
  const canManageUsers = hasPermission(currentUser?.role, 'master:users');
  const canDeleteMaster = hasPermission(currentUser?.role, 'master:users');
  const showMasterActions = canWrite || canDeleteMaster;
  const canManageSupplierCats = canWrite || canWriteSupplier;

  const masterTab = getModuleTab('master', 'products');
  const setMasterTab = (tab: string) => setModuleTab('master', tab);
  const [search, setSearch] = useState('');
  const [prodPage, setProdPage] = useState(1);
  const [prodPageSize, setProdPageSize] = useState(25);
  const [supPage, setSupPage] = useState(1);
  const [supPageSize, setSupPageSize] = useState(25);
  const [cusPage, setCusPage] = useState(1);
  const [cusPageSize, setCusPageSize] = useState(25);
  const [importKind, setImportKind] = useState<'products' | 'suppliers' | null>(null);

  const [confirmDummyOpen, setConfirmDummyOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDeletePayload | null>(null);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [approveBuyerModalCustomer, setApproveBuyerModalCustomer] = useState<Customer | null>(null);
  const [warehouseModalOpen, setWarehouseModalOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (!quickCreateIntent || quickCreateIntent.kind !== 'create_product') return;
    clearQuickCreate();
    setModuleTab('master', 'products');
    setEditingProduct(null);
    setProductModalOpen(true);
  }, [clearQuickCreate, quickCreateIntent, setModuleTab]);

  const supplierCategories = useMemo(
    () => normalizeSupplierCategories(state.settings.supplierCategories),
    [state.settings.supplierCategories]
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
  const missingLegacyCats = useMemo(
    () => computeMissingLegacyL1Categories(state.categories, state.catalogCategories),
    [state.categories, state.catalogCategories]
  );

  const debouncedSearch = useDebouncedValue(search, 300);
  const q = debouncedSearch.trim().toLowerCase();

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
  });
  const supPagination = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'suppliers',
    localItems: filteredSuppliers,
    page: supPage,
    pageSize: supPageSize,
    search,
  });
  const cusPagination = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'customers',
    localItems: filteredCustomers,
    page: cusPage,
    pageSize: cusPageSize,
    search,
  });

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
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100">
            {tr('Master Data Korporat', 'Corporate Master Data')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {tr(
              'Pengelolaan katalog produk, supplier, customer, lokasi gudang, dan otoritas pengguna.',
              'Manage product catalog, suppliers, customers, warehouse locations, and user access.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {masterTab !== 'products' && (
            <>
              <div className="relative w-full sm:w-64">
                <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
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
            </>
          )}
          {canDeleteMaster && dummyTargets.totalCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDummyOpen(true)}
              className="border-red-200 dark:border-rose-500/25 text-red-700 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 hover:text-red-800 dark:hover:text-rose-200 whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" />
              {tr('Hapus Data Dummy', 'Remove Sample Data')} ({dummyTargets.totalCount})
            </Button>
          )}
        </div>
      </div>

      <Tabs value={masterTab} onValueChange={setMasterTab} className="space-y-4">
        {(() => {
          const primaryTab = resolvePrimarySubTab('master', masterTab) || 'products';
          return (
            <>
              <ModuleTabBar
                lang={lang}
                activeValue={primaryTab}
                onSelect={(val) => {
                  if (val === 'partners') setMasterTab('suppliers');
                  else setMasterTab(val);
                }}
                items={[
                  { value: 'products', label: tr('Produk', 'Products'), icon: Package },
                  { value: 'partners', label: tr('Relasi', 'Partners'), icon: Users },
                  { value: 'warehouses', label: tr('Gudang', 'Warehouses'), icon: WarehouseIcon },
                  { value: 'refs', label: tr('Referensi', 'References'), icon: Tags },
                  { value: 'users', label: tr('User & Role', 'Users & Roles'), icon: UserCog },
                ]}
              />

              {primaryTab === 'partners' && (
                <SegmentedSubToggle
                  lang={lang}
                  value={masterTab === 'customers' ? 'customers' : 'suppliers'}
                  onChange={setMasterTab}
                  options={[
                    { value: 'suppliers', label: tr('Supplier', 'Suppliers') },
                    { value: 'customers', label: tr('Customer', 'Customers') },
                  ]}
                />
              )}
            </>
          );
        })()}

        <ProductTable
          products={prodPagination.items}
          totalFilteredCount={filteredProducts.length}
          lowStockCount={filteredProducts.filter(isLowStockProduct).length}
          catalogCategories={state.catalogCategories}
          canWrite={canWrite}
          canDeleteMaster={canDeleteMaster}
          hasActiveFilter={Boolean(search.trim())}
          searchQuery={search}
          onSearchChange={(val) => {
            setSearch(val);
            setProdPage(1);
            setSupPage(1);
            setCusPage(1);
          }}
          selection={productSelection}
          pagination={prodPagination}
          onPageChange={setProdPage}
          onPageSizeChange={(size) => {
            setProdPageSize(size);
            setProdPage(1);
          }}
          onOpenCreate={() => {
            setEditingProduct(null);
            setProductModalOpen(true);
          }}
          onOpenEdit={(prod) => {
            setEditingProduct(prod);
            setProductModalOpen(true);
          }}
          onOpenImportCsv={() => setImportKind('products')}
          onResetFilter={() => {
            setSearch('');
            setProdPage(1);
          }}
          onOpenDetailDrawer={(id) => openDetailDrawer({ entityType: 'product', id })}
          onBulkDelete={erp.bulkDeleteProducts}
          onRequestDelete={(p) =>
            setConfirmDelete({
              title: 'Hapus Produk?',
              description: 'Data produk akan dihapus permanen dari katalog master.',
              detail: `${p.sku} — ${p.name}`,
              onConfirm: async () => {
                await erp.deleteProduct(p.id);
              },
            })
          }
        />

        <SupplierTable
          suppliers={supPagination.items}
          filteredSuppliers={filteredSuppliers}
          settings={state.settings}
          canWriteSupplier={canWriteSupplier}
          canApprovePartner={canApprovePartner}
          canDeleteMaster={canDeleteMaster}
          isWarehouseFieldView={isWarehouseFieldView}
          selection={supplierSelection}
          pagination={supPagination}
          onPageChange={setSupPage}
          onPageSizeChange={(size) => {
            setSupPageSize(size);
            setSupPage(1);
          }}
          onOpenCreate={() => {
            setEditingSupplier(null);
            setSupplierModalOpen(true);
          }}
          onOpenEdit={(sup) => {
            setEditingSupplier(sup);
            setSupplierModalOpen(true);
          }}
          onOpenImportCsv={() => setImportKind('suppliers')}
          onOpenDetailDrawer={(id) => openDetailDrawer({ entityType: 'supplier', id })}
          onOpenPrintPreview={openPrintPreview}
          onVerifySupplier={erp.verifySupplier}
          onBulkVerifySuppliers={erp.bulkVerifySuppliers}
          onBulkDeleteSuppliers={erp.bulkDeleteSuppliers}
          onRequestDelete={(s) =>
            setConfirmDelete({
              title: 'Hapus Supplier?',
              description: 'Data supplier yang dipilih akan dihapus permanen.',
              detail: `${s.code} — ${s.name}`,
              onConfirm: async () => {
                await erp.deleteSupplier(s.id);
              },
            })
          }
        />

        <CustomerTable
          customers={cusPagination.items}
          filteredCustomers={filteredCustomers}
          salesOrders={state.salesOrders}
          warehouses={state.warehouses}
          settings={state.settings}
          canWriteBuyer={canWriteBuyer}
          canApprovePartner={canApprovePartner}
          canDeleteMaster={canDeleteMaster}
          isWarehouseFieldView={isWarehouseFieldView}
          selection={customerSelection}
          pagination={cusPagination}
          onPageChange={setCusPage}
          onPageSizeChange={(size) => {
            setCusPageSize(size);
            setCusPage(1);
          }}
          onOpenCreate={() => {
            setEditingCustomer(null);
            setCustomerModalOpen(true);
          }}
          onOpenEdit={(cus) => {
            setEditingCustomer(cus);
            setCustomerModalOpen(true);
          }}
          onOpenApproveLimit={setApproveBuyerModalCustomer}
          onOpenDetailDrawer={(id) => openDetailDrawer({ entityType: 'customer', id })}
          onOpenPrintPreview={openPrintPreview}
          onBulkDeleteCustomers={erp.bulkDeleteCustomers}
          onRequestDelete={(c) =>
            setConfirmDelete({
              title: 'Hapus Buyer?',
              description: 'Data buyer B2B yang dipilih akan dihapus permanen.',
              detail: `${c.code} — ${c.name}`,
              onConfirm: async () => {
                await erp.deleteCustomer(c.id);
              },
            })
          }
        />

        <WarehouseTabSection
          warehouses={state.warehouses}
          canWrite={canWrite}
          canDeleteMaster={canDeleteMaster}
          showMasterActions={showMasterActions}
          onOpenCreate={() => {
            setEditingWarehouse(null);
            setWarehouseModalOpen(true);
          }}
          onOpenEdit={(wh) => {
            setEditingWarehouse(wh);
            setWarehouseModalOpen(true);
          }}
          onRequestDelete={(w) =>
            setConfirmDelete({
              title: 'Hapus Gudang?',
              description: 'Data gudang yang dipilih akan dihapus permanen.',
              detail: `${w.code} — ${w.name}`,
              onConfirm: async () => {
                await erp.deleteWarehouse(w.id);
              },
            })
          }
        />

        <MasterRefsTabSection
          catalogCategories={state.catalogCategories}
          l1Categories={l1Categories}
          missingLegacyCats={missingLegacyCats}
          effectiveBrands={effectiveBrands}
          settingsCatalogBrands={state.settings.catalogBrands}
          products={state.products}
          catalogItems={state.catalogItems}
          suppliers={state.suppliers}
          supplierCategories={supplierCategories}
          uoms={state.uoms}
          canWrite={canWrite}
          canManageSupplierCats={canManageSupplierCats}
          canDeleteMaster={canDeleteMaster}
          onMigrateLegacyCategoriesToHierarchy={erp.migrateLegacyCategoriesToHierarchy}
          onSaveCatalogCategory={erp.saveCatalogCategory}
          onDeleteCatalogCategory={erp.deleteCatalogCategory}
          onSaveCatalogBrand={erp.saveCatalogBrand}
          onDeleteCatalogBrand={erp.deleteCatalogBrand}
          onSaveSupplierCategories={erp.saveSupplierCategories}
          onSaveUom={erp.saveUom}
          onDeleteUom={erp.deleteUom}
          onRequestDelete={setConfirmDelete}
        />

        <UsersTabSection
          totalUsersCount={state.users.length}
          filteredUsers={filteredUsers}
          selectableUserIds={selectableUserIds}
          currentUser={currentUser}
          canManageUsers={canManageUsers}
          selection={userSelection}
          onOpenCreate={() => {
            setEditingUser(null);
            setUserModalOpen(true);
          }}
          onOpenEdit={(usr) => {
            setEditingUser(usr);
            setUserModalOpen(true);
          }}
          onUpdateUserRole={erp.updateUserRole}
          onSendEmployeeInviteLink={erp.sendEmployeeInviteLink}
          onBulkDeleteUsers={erp.bulkDeleteUsers}
          onRequestDelete={(u) =>
            setConfirmDelete({
              title: 'Hapus Akun Pengguna?',
              description: 'Akses pengguna ini akan dihapus permanen dari sistem ERP.',
              detail: `${u.displayName} (${u.email}) — ${u.role}`,
              onConfirm: async () => {
                await erp.deleteUserAccount(u.uid);
              },
            })
          }
        />
      </Tabs>

      <ProductFormDrawer
        open={productModalOpen}
        onOpenChange={setProductModalOpen}
        editingProduct={editingProduct}
        productsCount={state.products.length}
        warehouses={state.warehouses}
        uoms={state.uoms}
        catalogCategories={state.catalogCategories}
        l1Categories={l1Categories}
        effectiveBrands={effectiveBrands}
        onSaveProduct={erp.saveProduct}
        onSaveCatalogBrand={erp.saveCatalogBrand}
        onSaveCatalogCategory={erp.saveCatalogCategory}
      />

      <SupplierFormDrawer
        open={supplierModalOpen}
        onOpenChange={setSupplierModalOpen}
        editingSupplier={editingSupplier}
        suppliersCount={state.suppliers.length}
        supplierCategories={supplierCategories}
        canApprovePartner={canApprovePartner}
        onSaveSupplier={erp.saveSupplier}
      />

      <CustomerFormDrawer
        open={customerModalOpen}
        onOpenChange={setCustomerModalOpen}
        editingCustomer={editingCustomer}
        customersCount={state.customers.length}
        canApprovePartner={canApprovePartner}
        onSaveCustomer={erp.saveCustomer}
      />

      <BuyerApproveLimitDialog
        customer={approveBuyerModalCustomer}
        onClose={() => setApproveBuyerModalCustomer(null)}
        onApproveBuyerWithCreditLimit={erp.approveBuyerWithCreditLimit}
      />

      <WarehouseFormDialog
        open={warehouseModalOpen}
        onOpenChange={setWarehouseModalOpen}
        editingWarehouse={editingWarehouse}
        warehousesCount={state.warehouses.length}
        onSaveWarehouse={erp.saveWarehouse}
      />

      <UserFormDialog
        open={userModalOpen}
        onOpenChange={setUserModalOpen}
        editingUser={editingUser}
        currentUserUid={currentUser?.uid}
        onSaveUserAccount={erp.saveUserAccount}
      />

      <ConfirmClearDummyDialog
        open={confirmDummyOpen}
        onOpenChange={setConfirmDummyOpen}
        dummyTargets={dummyTargets}
        onClearDummyMasterData={erp.clearDummyMasterData}
      />

      <ConfirmDeleteMasterDialog
        confirmDelete={confirmDelete}
        onClose={() => setConfirmDelete(null)}
      />

      <MasterBulkCsvImportDialog
        importKind={importKind}
        onClose={() => setImportKind(null)}
        onBulkImportProducts={erp.bulkImportProducts}
        onBulkImportSuppliers={erp.bulkImportSuppliers}
      />
    </div>
  );
}
