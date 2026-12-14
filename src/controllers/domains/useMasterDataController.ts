import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  buildCatalogItemPayloadFromProduct,
  computeMissingLegacyL1Categories,
  findMatchingCatalogItemForProduct,
  isCatalogItemOutOfSyncWithProduct,
  resolveUnifiedProductCategoryFields,
  validateCatalogCategoryInput,
  validateCatalogItemInput,
} from '../../models/catalogModel';
import {
  computeChangedFieldsDiff,
  findSeededDummyMasterTargets,
  isBuyerTopScheme,
  isEmailRegistered,
  isValidEmailFormat,
  normalizeSupplierCategories,
  normalizeUserEmail,
  resolveBuyerTermDays,
  resolveSupplierTermDays,
  sanitizeString,
} from '../../models/erpLogic';
import {
  computeAuditDiffEntries,
  formatAuditDiffDetails,
  type ProductImportRow,
  type SupplierImportRow,
} from '../../models/erpUpgrades';
import {
  evaluateStockAlertNotifications,
  removeProductStockAlertNotifications,
} from '../../models/notificationModel';
import { hasPermission } from '../../models/rbac';
import { richHtmlToPlainText, sanitizeRichHtml } from '../../models/richTextSanitizer';
import { createInitialSeedState } from '../../models/seedData';
import { remapSeedStateForCompany } from '../../models/seedRemapper';
import {
  BLUEPRINT_CONSTRAINTS,
  type CatalogBrand,
  type CatalogCategory,
  type CatalogItem,
  type CatalogVariation,
  type Category,
  type CompanySettings,
  type Customer,
  type CustomerPriceTier,
  type PartnerVerificationStatus,
  type Product,
  type Supplier,
  type Uom,
  type UserProfile,
  type UserRole,
  type Warehouse,
} from '../../models/types';
import {
  createImmutableRecord,
  deleteStorageFilesByUrls,
  deleteSupabaseMixedEntries,
  deleteSupabaseRecord,
  requestPasswordReset,
  saveSupabaseRecord,
  uploadCatalogImage,
  uploadFileToStorage,
  uploadPartnerDocument,
  type LogicalCollectionKey,
} from '../../services/supabaseService';
import { logger } from '../../utils/logger';
import { compressCatalogPhotoWithStats } from '../../utils/mediaUtils';
import type { DomainControllerDeps } from './controllerTypes';

export function useMasterDataController(deps: DomainControllerDeps) {
  const {
    authMode,
    activeCompanyId,
    currentUser,
    state,
    setState,
    makeId,
    recordAudit,
    ensureSeedLocked,
    bulkDeleteFlatCollection,
  } = deps;

  const markPreviewCatalogCustomized = useCallback(() => {
    if (authMode === 'preview' && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('domestiq_preview_catalog_customized', '1');
      } catch {
        // Ignore storage errors
      }
    }
  }, [authMode]);

  const saveSupplier = useCallback(
    async (
      input: Omit<Supplier, 'createdBy' | 'createdAt' | 'updatedAt'> & {
        isNew: boolean;
        nibFile?: File | null;
        npwpFile?: File | null;
        ktpDirectorFile?: File | null;
      }
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'supplier:write')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin mendaftarkan atau mengubah Supplier.');
        return false;
      }
      const cleanCode = sanitizeString(input.code, 32);
      const cleanName = sanitizeString(input.name, BLUEPRINT_CONSTRAINTS.NAME_MAX_LENGTH);
      if (cleanCode.length < 2 || cleanName.length < 2) {
        toast.error('Kode dan Nama Perusahaan Supplier wajib diisi minimal 2 karakter.');
        return false;
      }

      const now = new Date().toISOString();
      const existing = state.suppliers.find((s) => s.id === input.id);
      const isAdmin = hasPermission(currentUser.role, 'partner:approve');
      const uploadMode = authMode === 'supabase' ? 'supabase' : 'preview';

      let nibDocUrl = input.nibDocUrl ?? existing?.nibDocUrl;
      let nibFileName = input.nibFileName ?? existing?.nibFileName;
      let npwpDocUrl = input.npwpDocUrl ?? existing?.npwpDocUrl;
      let npwpFileName = input.npwpFileName ?? existing?.npwpFileName;
      let ktpDirectorDocUrl = input.ktpDirectorDocUrl ?? existing?.ktpDirectorDocUrl;
      let ktpDirectorFileName = input.ktpDirectorFileName ?? existing?.ktpDirectorFileName;

      try {
        if (input.nibFile) {
          const uploaded = await uploadPartnerDocument(input.nibFile, uploadMode, 'partner-docs', activeCompanyId);
          nibDocUrl = uploaded.url;
          nibFileName = uploaded.fileName;
        }
        if (input.npwpFile) {
          const uploaded = await uploadPartnerDocument(input.npwpFile, uploadMode, 'partner-docs', activeCompanyId);
          npwpDocUrl = uploaded.url;
          npwpFileName = uploaded.fileName;
        }
        if (input.ktpDirectorFile) {
          const uploaded = await uploadPartnerDocument(input.ktpDirectorFile, uploadMode, 'partner-docs', activeCompanyId);
          ktpDirectorDocUrl = uploaded.url;
          ktpDirectorFileName = uploaded.fileName;
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal mengunggah dokumen supplier.');
        return false;
      }

      const paymentScheme = input.paymentScheme || existing?.paymentScheme || 'TOP';
      const paymentTermDays = resolveSupplierTermDays(paymentScheme, input.paymentTermDays);
      const nextStatus: PartnerVerificationStatus = isAdmin
        ? input.verificationStatus || existing?.verificationStatus || 'Verified'
        : input.isNew
          ? 'Pending'
          : existing?.verificationStatus || 'Pending';

      const supplierId = input.id || makeId('sup');
      const availableCategories = normalizeSupplierCategories(state.settings.supplierCategories);
      const supplier: Supplier = {
        id: supplierId,
        code: cleanCode,
        name: cleanName,
        vendorCategory: input.vendorCategory || existing?.vendorCategory || availableCategories[0] || 'Safety/MRO',
        nib: sanitizeString(input.nib, 40),
        npwp: sanitizeString(input.npwp, 32),
        taxStatus: input.taxStatus || existing?.taxStatus || 'PKP',
        address: sanitizeString(input.address, BLUEPRINT_CONSTRAINTS.ADDRESS_MAX_LENGTH),
        contactPerson: sanitizeString(input.contactPerson, 120),
        phone: sanitizeString(input.phone, 40),
        email: sanitizeString(input.email, 254),
        bankName: sanitizeString(input.bankName, 80),
        bankAccount: sanitizeString(input.bankAccount, 64),
        paymentScheme,
        paymentTermDays,
        defaultCurrency: input.defaultCurrency,
        ...(nibDocUrl ? { nibDocUrl, nibFileName: sanitizeString(nibFileName, 160) } : {}),
        ...(npwpDocUrl ? { npwpDocUrl, npwpFileName: sanitizeString(npwpFileName, 160) } : {}),
        ...(ktpDirectorDocUrl
          ? { ktpDirectorDocUrl, ktpDirectorFileName: sanitizeString(ktpDirectorFileName, 160) }
          : {}),
        verificationStatus: nextStatus,
        ...(isAdmin && nextStatus === 'Verified'
          ? {
              verifiedBy: existing?.verifiedBy || currentUser.uid,
              verifiedAt: existing?.verifiedAt || now,
            }
          : isAdmin && existing?.verifiedBy
            ? { verifiedBy: existing.verifiedBy, verifiedAt: existing.verifiedAt }
            : {}),
        active: nextStatus !== 'Blacklisted' && input.active,
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevSnapshot = state.suppliers;
      setState((prev) => ({
        ...prev,
        suppliers: input.isNew
          ? [supplier, ...prev.suppliers]
          : prev.suppliers.map((s) => (s.id === supplier.id ? { ...s, ...supplier, createdAt: s.createdAt } : s)),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const payload: Record<string, unknown> = { ...supplier };
          if (!isAdmin && !input.isNew) {
            delete payload.verificationStatus;
            delete payload.verifiedBy;
            delete payload.verifiedAt;
          }
          await saveSupabaseRecord('suppliers', supplier.id, payload, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, suppliers: prevSnapshot }));
          toast.error(`Gagal menyimpan supplier: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      const supplierDiffs = !input.isNew
        ? computeAuditDiffEntries(
            existing as unknown as Record<string, unknown>,
            supplier as unknown as Record<string, unknown>,
            {
              name: 'Nama',
              vendorCategory: 'Kategori',
              paymentScheme: 'Skema Bayar',
              paymentTermDays: 'Termin (Hari)',
              verificationStatus: 'Verifikasi',
            }
          )
        : [];
      const changedFields = computeChangedFieldsDiff(
        input.isNew ? null : (existing as unknown as Record<string, unknown>),
        supplier as unknown as Record<string, unknown>,
        ['name', 'vendorCategory', 'paymentScheme', 'paymentTermDays', 'verificationStatus', 'active']
      );
      await recordAudit(
        'Master Data',
        input.isNew ? 'Registrasi Supplier' : 'Update Supplier',
        supplier.id,
        supplier.name,
        formatAuditDiffDetails(
          `Kategori: ${supplier.vendorCategory || '-'}, Status: ${supplier.verificationStatus}`,
          supplierDiffs
        ),
        {
          tableName: 'suppliers',
          recordId: supplier.id,
          changedFields,
        }
      );
      toast.success(
        isAdmin
          ? `Supplier ${supplier.name} tersimpan (${supplier.verificationStatus}).`
          : `Supplier ${supplier.name} tersimpan dengan status Pending. Menunggu Approve Admin.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.settings.supplierCategories, state.suppliers]
  );

  const saveSupplierCategories = useCallback(
    async (
      nextCategories: string[],
      renameMap?: { from: string; to: string }
    ): Promise<boolean> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'master:write') &&
          !hasPermission(currentUser.role, 'supplier:write') &&
          !hasPermission(currentUser.role, 'system:settings'))
      ) {
        toast.error('Akses ditolak untuk mengubah Kategori Supplier.');
        return false;
      }
      const cleaned = nextCategories
        .map((c) => sanitizeString(c, 60).trim())
        .filter((c) => c.length >= 1);
      const deduped: string[] = [];
      const seen = new Set<string>();
      for (const c of cleaned) {
        const k = c.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          deduped.push(c);
        }
      }
      if (deduped.length === 0) {
        toast.error('Minimal harus tersisa 1 Kategori Supplier.');
        return false;
      }
      if (deduped.length > 50) {
        toast.error('Maksimal 50 Kategori Supplier.');
        return false;
      }

      const now = new Date().toISOString();
      const prevSettings = state.settings;
      const prevSuppliers = state.suppliers;
      const targetCompanyId = activeCompanyId || state.settings.id || 'company';
      const updatedSettings: CompanySettings = {
        ...state.settings,
        id: targetCompanyId,
        supplierCategories: deduped,
        updatedBy: currentUser.uid,
        updatedAt: now,
      };
      const affectedSuppliers =
        renameMap?.from && renameMap?.to && renameMap.from !== renameMap.to
          ? state.suppliers.filter((s) => (s.vendorCategory || '') === renameMap.from)
          : [];
      const nextSuppliers =
        affectedSuppliers.length > 0
          ? state.suppliers.map((s) =>
              (s.vendorCategory || '') === renameMap!.from
                ? { ...s, vendorCategory: renameMap!.to, updatedAt: now }
                : s
            )
          : state.suppliers;

      setState((prev) => ({
        ...prev,
        settings: updatedSettings,
        suppliers: nextSuppliers,
      }));
      try {
        if (authMode === 'supabase' && activeCompanyId) {
          await saveSupabaseRecord(
            'settings',
            activeCompanyId,
            { supplierCategories: deduped, updatedBy: currentUser.uid },
            false,
            activeCompanyId
          );
          for (const sup of affectedSuppliers) {
            await saveSupabaseRecord(
              'suppliers',
              sup.id,
              { vendorCategory: renameMap!.to },
              false,
              activeCompanyId
            );
          }
        }
        await recordAudit(
          'Master Data',
          renameMap
            ? `Ubah Kategori Supplier (${renameMap.from} -> ${renameMap.to})`
            : 'Update Kategori Supplier',
          targetCompanyId,
          'Kategori Supplier',
          `${deduped.length} kategori aktif`
        );
        toast.success('Kategori Supplier diperbarui.');
        return true;
      } catch (err) {
        setState((prev) => ({ ...prev, settings: prevSettings, suppliers: prevSuppliers }));
        toast.error(err instanceof Error ? err.message : 'Gagal menyimpan Kategori Supplier.');
        return false;
      }
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.settings, state.suppliers]
  );

  const verifySupplier = useCallback(
    async (supplierId: string, status: PartnerVerificationStatus): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'partner:approve')) {
        toast.error('Hanya Admin (Direktur) yang berhak melakukan Approve / Blacklist Supplier.');
        return false;
      }
      const target = state.suppliers.find((s) => s.id === supplierId);
      if (!target) return false;
      const now = new Date().toISOString();
      const active = status !== 'Blacklisted';
      const prevSnapshot = state.suppliers;
      setState((prev) => ({
        ...prev,
        suppliers: prev.suppliers.map((s) =>
          s.id === supplierId
            ? {
                ...s,
                verificationStatus: status,
                verifiedBy: currentUser.uid,
                verifiedAt: now,
                active,
                updatedAt: now,
              }
            : s
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'suppliers',
            supplierId,
            {
              verificationStatus: status,
              verifiedBy: currentUser.uid,
              verifiedAt: now,
              active,
            },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, suppliers: prevSnapshot }));
          toast.error(`Gagal verifikasi supplier: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit('Master Data', `Verifikasi Supplier -> ${status}`, supplierId, target.name);
      toast.success(`Status Supplier ${target.name} diperbarui menjadi ${status}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.suppliers]
  );

  const saveCustomer = useCallback(
    async (
      input: Omit<Customer, 'createdBy' | 'createdAt' | 'updatedAt'> & {
        isNew: boolean;
        nibFile?: File | null;
        npwpFile?: File | null;
      }
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'buyer:write')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin mendaftarkan atau mengubah Buyer.');
        return false;
      }
      const cleanCode = sanitizeString(input.code, 32);
      const cleanName = sanitizeString(input.name, BLUEPRINT_CONSTRAINTS.NAME_MAX_LENGTH);
      if (cleanCode.length < 2 || cleanName.length < 2) {
        toast.error('Kode dan Nama Perusahaan Buyer wajib diisi minimal 2 karakter.');
        return false;
      }

      const now = new Date().toISOString();
      const existing = state.customers.find((c) => c.id === input.id);
      const isAdmin = hasPermission(currentUser.role, 'partner:approve');
      const uploadMode = authMode === 'supabase' ? 'supabase' : 'preview';

      let nibDocUrl = input.nibDocUrl ?? existing?.nibDocUrl;
      let nibFileName = input.nibFileName ?? existing?.nibFileName;
      let npwpDocUrl = input.npwpDocUrl ?? existing?.npwpDocUrl;
      let npwpFileName = input.npwpFileName ?? existing?.npwpFileName;

      try {
        if (input.nibFile) {
          const uploaded = await uploadPartnerDocument(input.nibFile, uploadMode, 'partner-docs', activeCompanyId);
          nibDocUrl = uploaded.url;
          nibFileName = uploaded.fileName;
        }
        if (input.npwpFile) {
          const uploaded = await uploadPartnerDocument(input.npwpFile, uploadMode, 'partner-docs', activeCompanyId);
          npwpDocUrl = uploaded.url;
          npwpFileName = uploaded.fileName;
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal mengunggah dokumen Buyer.');
        return false;
      }

      const paymentScheme = input.paymentScheme || existing?.paymentScheme || 'CBD';
      const paymentTermDays = resolveBuyerTermDays(paymentScheme);
      const cleanNib = sanitizeString(input.nib, 40);
      const cleanNpwp = sanitizeString(input.npwp, 32);

      if (isBuyerTopScheme({ paymentScheme, paymentTermDays })) {
        if (cleanNib.length < 3 || cleanNpwp.length < 3) {
          toast.error('Untuk skema TOP (tempo), nomor NIB dan NPWP Buyer wajib diisi.');
          return false;
        }
      }

      const billingAddr = sanitizeString(input.billingAddress || input.address, BLUEPRINT_CONSTRAINTS.ADDRESS_MAX_LENGTH);
      const shippingAddr = sanitizeString(input.shippingAddress || billingAddr, BLUEPRINT_CONSTRAINTS.ADDRESS_MAX_LENGTH);
      const picPurchasingName = sanitizeString(input.picPurchasingName || input.contactPerson, 120);
      const picPurchasingPhone = sanitizeString(input.picPurchasingPhone || input.phone, 40);

      const nextStatus: PartnerVerificationStatus = isAdmin
        ? input.verificationStatus || existing?.verificationStatus || 'Verified'
        : input.isNew
          ? 'Pending'
          : existing?.verificationStatus || 'Pending';

      const nextCreditLimit = isAdmin
        ? Math.max(0, Number(input.creditLimit) || 0)
        : input.isNew
          ? 0
          : existing?.creditLimit ?? 0;

      const customerId = input.id || makeId('cus');
      const customer: Customer = {
        id: customerId,
        code: cleanCode,
        name: cleanName,
        nib: cleanNib,
        npwp: cleanNpwp,
        taxStatus: input.taxStatus || existing?.taxStatus || 'PKP',
        address: billingAddr,
        billingAddress: billingAddr,
        shippingAddress: shippingAddr,
        contactPerson: picPurchasingName,
        phone: picPurchasingPhone,
        email: sanitizeString(input.email, 254),
        picPurchasingName,
        picPurchasingPhone,
        picWarehouseName: sanitizeString(input.picWarehouseName, 120),
        picWarehousePhone: sanitizeString(input.picWarehousePhone, 40),
        picFinanceName: sanitizeString(input.picFinanceName, 120),
        picFinancePhone: sanitizeString(input.picFinancePhone, 40),
        paymentScheme,
        creditLimit: nextCreditLimit,
        paymentTermDays,
        ...(nibDocUrl ? { nibDocUrl, nibFileName: sanitizeString(nibFileName, 160) } : {}),
        ...(npwpDocUrl ? { npwpDocUrl, npwpFileName: sanitizeString(npwpFileName, 160) } : {}),
        verificationStatus: nextStatus,
        ...(isAdmin && nextStatus === 'Verified'
          ? {
              verifiedBy: existing?.verifiedBy || currentUser.uid,
              verifiedAt: existing?.verifiedAt || now,
            }
          : isAdmin && existing?.verifiedBy
            ? { verifiedBy: existing.verifiedBy, verifiedAt: existing.verifiedAt }
            : {}),
        active: nextStatus !== 'Blacklisted' && input.active,
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevSnapshot = state.customers;
      setState((prev) => ({
        ...prev,
        customers: input.isNew
          ? [customer, ...prev.customers]
          : prev.customers.map((c) => (c.id === customer.id ? { ...c, ...customer, createdAt: c.createdAt } : c)),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const payload: Record<string, unknown> = { ...customer };
          if (!isAdmin && !input.isNew) {
            delete payload.creditLimit;
            delete payload.verificationStatus;
            delete payload.verifiedBy;
            delete payload.verifiedAt;
          }
          await saveSupabaseRecord('customers', customer.id, payload, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, customers: prevSnapshot }));
          toast.error(`Gagal menyimpan Buyer: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }

      const buyerDiffs = !input.isNew
        ? computeAuditDiffEntries(
            existing as unknown as Record<string, unknown>,
            customer as unknown as Record<string, unknown>,
            {
              name: 'Nama',
              paymentScheme: 'Skema Bayar',
              creditLimit: 'Credit Limit',
              verificationStatus: 'Verifikasi',
            }
          )
        : [];
      const changedFields = computeChangedFieldsDiff(
        input.isNew ? null : (existing as unknown as Record<string, unknown>),
        customer as unknown as Record<string, unknown>,
        ['name', 'paymentScheme', 'creditLimit', 'paymentTermDays', 'verificationStatus', 'active']
      );
      await recordAudit(
        'Master Data',
        input.isNew ? 'Registrasi Buyer' : 'Update Buyer',
        customer.id,
        customer.name,
        formatAuditDiffDetails(
          `Skema: ${paymentScheme}, Status: ${customer.verificationStatus}, Limit: ${customer.creditLimit}`,
          buyerDiffs
        ),
        {
          tableName: 'customers',
          recordId: customer.id,
          changedFields,
        }
      );
      toast.success(
        isAdmin
          ? `Buyer ${customer.name} tersimpan (${customer.verificationStatus}).`
          : `Buyer ${customer.name} tersimpan (Status: Pending). Credit Limit menunggu persetujuan Admin.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.customers]
  );

  const approveBuyerWithCreditLimit = useCallback(
    async (
      customerId: string,
      input: { verificationStatus: PartnerVerificationStatus; creditLimit: number }
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'partner:approve')) {
        toast.error('Hanya Admin (Direktur) yang berhak menyetujui Buyer dan menetapkan Credit Limit.');
        return false;
      }
      const target = state.customers.find((c) => c.id === customerId);
      if (!target) return false;
      const limit = Math.max(0, Math.round(Number(input.creditLimit) || 0));
      if (input.verificationStatus === 'Verified' && isBuyerTopScheme(target) && limit <= 0) {
        toast.error('Buyer skema TOP wajib memiliki Credit Limit > Rp 0 saat di-Approve.');
        return false;
      }
      const now = new Date().toISOString();
      const active = input.verificationStatus !== 'Blacklisted';
      const prevSnapshot = state.customers;
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId
            ? {
                ...c,
                creditLimit: limit,
                verificationStatus: input.verificationStatus,
                verifiedBy: currentUser.uid,
                verifiedAt: now,
                active,
                updatedAt: now,
              }
            : c
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'customers',
            customerId,
            {
              creditLimit: limit,
              verificationStatus: input.verificationStatus,
              verifiedBy: currentUser.uid,
              verifiedAt: now,
              active,
            },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, customers: prevSnapshot }));
          toast.error(`Gagal menyetujui Buyer: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Master Data',
        `Approve Buyer -> ${input.verificationStatus}`,
        customerId,
        target.name,
        `Credit Limit: Rp ${limit.toLocaleString('id-ID')}`
      );
      toast.success(`Buyer ${target.name} diperbarui (${input.verificationStatus}, Limit Rp ${limit.toLocaleString('id-ID')}).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.customers]
  );

  const saveCustomerContractPrices = useCallback(
    async (customerId: string, contractPrices: CustomerPriceTier[]): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'buyer:write')) {
        toast.error('Role Anda tidak memiliki izin mengelola Harga Kontrak Buyer.');
        return false;
      }
      const target = state.customers.find((c) => c.id === customerId);
      if (!target) return false;
      const cleanTiers: CustomerPriceTier[] = contractPrices
        .filter((t) => t.productId && Number(t.unitPrice) >= 0)
        .slice(0, 100)
        .map((t) => ({
          productId: t.productId,
          unitPrice: Math.max(0, Number(t.unitPrice) || 0),
          ...(t.currency ? { currency: t.currency } : {}),
          ...(t.minQty && Number(t.minQty) > 0 ? { minQty: Math.round(Number(t.minQty)) } : {}),
          ...(t.validUntil ? { validUntil: sanitizeString(t.validUntil, 32) } : {}),
        }));
      const now = new Date().toISOString();
      const prevSnap = state.customers;
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) =>
          c.id === customerId ? { ...c, contractPrices: cleanTiers, updatedAt: now } : c
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('customers', customerId, { contractPrices: cleanTiers }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, customers: prevSnap }));
          toast.error(`Gagal menyimpan harga kontrak: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Sales',
        'Update Harga Kontrak Buyer',
        customerId,
        target.name,
        `${cleanTiers.length} item kontrak`
      );
      toast.success(`Harga kontrak untuk ${target.name} tersimpan (${cleanTiers.length} item).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.customers]
  );

  const saveWarehouse = useCallback(
    async (input: Omit<Warehouse, 'createdAt' | 'updatedAt'> & { isNew: boolean }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const now = new Date().toISOString();
      const wh: Warehouse = {
        id: input.id || makeId('wh'),
        code: sanitizeString(input.code, 24),
        name: sanitizeString(input.name, 120),
        address: sanitizeString(input.address, 300),
        picName: sanitizeString(input.picName, 120),
        phone: sanitizeString(input.phone, 40),
        active: input.active,
        createdAt: now,
        updatedAt: now,
      };
      const prevSnapshot = state.warehouses;
      setState((prev) => ({
        ...prev,
        warehouses: input.isNew
          ? [...prev.warehouses, wh]
          : prev.warehouses.map((w) => (w.id === wh.id ? { ...w, ...wh, createdAt: w.createdAt } : w)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('warehouses', wh.id, { ...wh }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, warehouses: prevSnapshot }));
          toast.error(`Gagal menyimpan gudang: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit('Master Data', input.isNew ? 'Tambah Gudang' : 'Update Gudang', wh.id, wh.name);
      toast.success(`Gudang ${wh.name} tersimpan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.warehouses]
  );

  const saveCategory = useCallback(
    async (input: { code: string; name: string; description?: string }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const cat: Category = {
        id: makeId('cat'),
        code: sanitizeString(input.code, 24).toUpperCase(),
        name: sanitizeString(input.name, 80),
        description: sanitizeString(input.description, 240),
        createdAt: new Date().toISOString(),
      };
      const prevSnapshot = state.categories;
      setState((prev) => ({ ...prev, categories: [...prev.categories, cat] }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await createImmutableRecord('categories', cat.id, { ...cat }, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, categories: prevSnapshot }));
          toast.error(`Gagal menyimpan kategori: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      toast.success(`Kategori ${cat.name} ditambahkan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, setState, state.categories]
  );

  const saveUom = useCallback(
    async (input: { code: string; name: string }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const uom: Uom = {
        id: makeId('uom'),
        code: sanitizeString(input.code, 16).toUpperCase(),
        name: sanitizeString(input.name, 64),
        createdAt: new Date().toISOString(),
      };
      const prevSnapshot = state.uoms;
      setState((prev) => ({ ...prev, uoms: [...prev.uoms, uom] }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await createImmutableRecord('uoms', uom.id, { ...uom }, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, uoms: prevSnapshot }));
          toast.error(`Gagal menyimpan satuan: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      toast.success(`Satuan ${uom.code} ditambahkan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, setState, state.uoms]
  );

  const saveProduct = useCallback(
    async (
      input: Omit<Product, 'createdBy' | 'createdAt' | 'updatedAt'> & {
        isNew: boolean;
        photoFile?: File | null;
        galleryFiles?: File[];
      }
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:write')) {
        toast.error('Akses ditolak.');
        return false;
      }

      const mode: 'supabase' | 'preview' = authMode === 'supabase' ? 'supabase' : 'preview';
      let imageUrl = (input.imageUrl || '').trim();
      if (input.photoFile) {
        try {
          if (mode === 'supabase') {
            imageUrl = await uploadFileToStorage('products', input.photoFile, activeCompanyId);
          } else {
            const compressed = await compressCatalogPhotoWithStats(input.photoFile);
            imageUrl = compressed.dataUrl;
          }
        } catch (err) {
          toast.error(`Gagal mengunggah foto produk: ${err instanceof Error ? err.message : 'Kesalahan storage'}`);
          return false;
        }
      }

      const resolvedGallery: string[] = [];
      const seenGallery = new Set<string>();
      const pushGalleryUrl = (url?: string) => {
        const clean = (url || '').trim();
        if (!clean || seenGallery.has(clean)) return;
        seenGallery.add(clean);
        resolvedGallery.push(clean);
      };
      for (const existingUrl of input.galleryImages || []) {
        pushGalleryUrl(existingUrl);
      }
      if (input.galleryFiles && input.galleryFiles.length > 0) {
        try {
          for (const gFile of input.galleryFiles) {
            if (mode === 'supabase') {
              const uploadedUrl = await uploadFileToStorage('products', gFile, activeCompanyId);
              pushGalleryUrl(uploadedUrl);
            } else {
              const compressed = await compressCatalogPhotoWithStats(gFile);
              pushGalleryUrl(compressed.dataUrl);
            }
          }
        } catch (err) {
          toast.error(`Gagal mengunggah galeri foto produk: ${err instanceof Error ? err.message : 'Kesalahan storage'}`);
          return false;
        }
      }
      if (!imageUrl && resolvedGallery.length > 0) {
        imageUrl = resolvedGallery[0];
      }

      const unifiedCat = resolveUnifiedProductCategoryFields({
        catalogCategoryId: input.catalogCategoryId,
        subCategoryId: input.subCategoryId,
        subSubCategoryId: input.subSubCategoryId,
        legacyCategoryId: input.categoryId,
        legacyCategoryName: input.categoryName,
        catalogCategories: state.catalogCategories,
        legacyCategories: state.categories,
      });

      const cleanHtml = input.descriptionHtml ? sanitizeRichHtml(input.descriptionHtml) : '';
      const fallbackPlainDesc = cleanHtml ? richHtmlToPlainText(cleanHtml) : '';
      const cleanDescription = sanitizeString(
        (input.description || '').trim() || fallbackPlainDesc,
        BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH
      );

      const cleanVariants: CatalogVariation[] = (input.variants || [])
        .map((v) => ({
          id: v.id || makeId('var'),
          attributeType: sanitizeString(v.attributeType || 'Tipe', 40) || 'Tipe',
          name: sanitizeString(v.name, 80),
          ...(v.sku?.trim() ? { sku: sanitizeString(v.sku, 48).toUpperCase() } : {}),
        }))
        .filter((v) => v.name.length > 0);

      const now = new Date().toISOString();
      const existing = state.products.find((p) => p.id === input.id);
      const isService = Boolean(input.isService);
      const stockPolicy: Product['stockPolicy'] = isService
        ? 'NON_STOCK'
        : input.stockPolicy === 'NON_STOCK'
          ? 'NON_STOCK'
          : 'STOCKED';
      const isNonStock = isService || stockPolicy === 'NON_STOCK';
      const leadTimeDays = isService
        ? 0
        : Math.max(0, Math.round(Number(input.leadTimeDays ?? existing?.leadTimeDays ?? 7) || 0));
      const product: Product = {
        id: input.id || makeId('prd'),
        sku: sanitizeString(input.sku, BLUEPRINT_CONSTRAINTS.SKU_MAX_LENGTH),
        name: sanitizeString(input.name, BLUEPRINT_CONSTRAINTS.PRODUCT_NAME_MAX_LENGTH),
        categoryId: unifiedCat.categoryId,
        categoryName: unifiedCat.categoryName,
        ...(unifiedCat.catalogCategoryId ? { catalogCategoryId: unifiedCat.catalogCategoryId } : {}),
        ...(unifiedCat.subCategoryId
          ? {
              subCategoryId: unifiedCat.subCategoryId,
              subCategoryName: unifiedCat.subCategoryName,
            }
          : { subCategoryId: null, subCategoryName: '' }),
        ...(unifiedCat.subSubCategoryId
          ? {
              subSubCategoryId: unifiedCat.subSubCategoryId,
              subSubCategoryName: unifiedCat.subSubCategoryName,
            }
          : { subSubCategoryId: null, subSubCategoryName: '' }),
        ...(input.brand?.trim() ? { brand: sanitizeString(input.brand, 80) } : { brand: '' }),
        uomCode: sanitizeString(input.uomCode, 16),
        description: cleanDescription,
        ...(cleanHtml ? { descriptionHtml: cleanHtml } : { descriptionHtml: '' }),
        ...(input.highlights?.trim()
          ? { highlights: sanitizeString(input.highlights, 260) }
          : { highlights: '' }),
        imageUrl,
        galleryImages: resolvedGallery,
        variants: cleanVariants,
        buyPrice: Math.max(0, Number(input.buyPrice) || 0),
        sellPrice: Math.max(0, Number(input.sellPrice) || 0),
        currency: input.currency,
        minStock: isNonStock ? 0 : Math.max(0, Number(input.minStock) || 0),
        maxStock: isNonStock ? 0 : Math.max(Number(input.minStock) || 0, Number(input.maxStock) || 0),
        leadTimeDays,
        stockPolicy,
        trackSerialOrExpiry: isService ? false : Boolean(input.trackSerialOrExpiry),
        isService,
        warehouseStocks: isService ? {} : input.warehouseStocks,
        active: input.active,
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const matchedCatalog = findMatchingCatalogItemForProduct(product, state.catalogItems);
      let syncedCatalogItem: CatalogItem | null = null;
      if (matchedCatalog) {
        const syncedPayload = buildCatalogItemPayloadFromProduct({
          product,
          catalogCategories: state.catalogCategories,
          existingItem: matchedCatalog,
        });
        const l1Node = state.catalogCategories.find((c) => c.id === syncedPayload.categoryId);
        const l2Node = syncedPayload.subCategoryId
          ? state.catalogCategories.find((c) => c.id === syncedPayload.subCategoryId)
          : undefined;
        const l3Node = syncedPayload.subSubCategoryId
          ? state.catalogCategories.find((c) => c.id === syncedPayload.subSubCategoryId)
          : undefined;
        syncedCatalogItem = {
          ...matchedCatalog,
          categoryId: syncedPayload.categoryId,
          categoryName: l1Node?.name || product.categoryName || matchedCatalog.categoryName || 'Umum',
          subCategoryId: syncedPayload.subCategoryId,
          subCategoryName: l2Node?.name || '',
          subSubCategoryId: syncedPayload.subSubCategoryId,
          subSubCategoryName: l3Node?.name || '',
          brand: syncedPayload.brand,
          sourceProductId: product.id,
          name: syncedPayload.name,
          sku: syncedPayload.sku,
          description: syncedPayload.description,
          descriptionHtml: syncedPayload.descriptionHtml,
          highlights: syncedPayload.highlights,
          unitLabel: syncedPayload.unitLabel,
          priceDisplay: '',
          imageUrl: syncedPayload.imageUrl,
          galleryImages: syncedPayload.galleryImages,
          variants: syncedPayload.variants,
          updatedAt: now,
        };
      }

      const stockAlerts = evaluateStockAlertNotifications({
        subjects: [
          {
            beforeProduct: existing,
            afterProduct: product,
          },
        ],
        existingNotifications: state.notifications,
        makeId,
        nowIso: now,
      });

      const prevSnapshot = state.products;
      const prevCatalogSnapshot = state.catalogItems;
      const prevNotifSnapshot = state.notifications;
      setState((prev) => {
        const cleanedNotifications = isNonStock
          ? removeProductStockAlertNotifications(prev.notifications, product, existing)
          : prev.notifications;
        return {
          ...prev,
          products: input.isNew
            ? [product, ...prev.products]
            : prev.products.map((p) => (p.id === product.id ? { ...p, ...product, createdAt: p.createdAt } : p)),
          ...(syncedCatalogItem
            ? {
                catalogItems: prev.catalogItems.map((ci) =>
                  ci.id === syncedCatalogItem!.id ? syncedCatalogItem! : ci
                ),
              }
            : {}),
          notifications:
            stockAlerts.length > 0
              ? [...stockAlerts, ...cleanedNotifications]
              : cleanedNotifications,
        };
      });
      if (syncedCatalogItem) {
        markPreviewCatalogCustomized();
      }
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('products', product.id, { ...product }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({
            ...prev,
            products: prevSnapshot,
            catalogItems: prevCatalogSnapshot,
            notifications: prevNotifSnapshot,
          }));
          toast.error(`Gagal menyimpan produk: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
        for (const alert of stockAlerts) {
          try {
            await createImmutableRecord('notifications', alert.id, { ...alert }, activeCompanyId);
          } catch (notifErr) {
            logger.warn('[saveProduct] stock alert sync warning:', notifErr);
          }
        }
        if (syncedCatalogItem) {
          try {
            await saveSupabaseRecord(
              'catalogItems',
              syncedCatalogItem.id,
              {
                ...syncedCatalogItem,
                sku: syncedCatalogItem.sku || '',
                highlights: syncedCatalogItem.highlights || '',
                unitLabel: syncedCatalogItem.unitLabel || '',
                priceDisplay: '',
                imageUrl: syncedCatalogItem.imageUrl || '',
              },
              false,
              activeCompanyId
            );
          } catch {
            toast.warning(
              `Produk ${product.sku} tersimpan, namun sinkronisasi ke E-Katalog tertunda.`
            );
          }
        }
      }
      const prodDiffs = !input.isNew
        ? computeAuditDiffEntries(
            existing as unknown as Record<string, unknown>,
            product as unknown as Record<string, unknown>,
            {
              name: 'Nama Produk',
              brand: 'Brand',
              buyPrice: 'Harga Beli',
              sellPrice: 'Harga Jual',
              minStock: 'Stok Min',
              stockPolicy: 'Kebijakan Stok',
              leadTimeDays: 'Lead Time (Hari)',
              active: 'Status Aktif',
            }
          )
        : [];
      const changedFields = computeChangedFieldsDiff(
        input.isNew ? null : (existing as unknown as Record<string, unknown>),
        product as unknown as Record<string, unknown>,
        ['sku', 'name', 'buyPrice', 'sellPrice', 'minStock', 'maxStock', 'stockPolicy', 'leadTimeDays', 'active']
      );
      await recordAudit(
        'Master Data',
        input.isNew ? 'Tambah Produk' : 'Update Produk',
        product.id,
        product.sku,
        formatAuditDiffDetails(
          `${unifiedCat.categoryName ? `Kategori: ${unifiedCat.categoryName} · ` : ''}Harga Beli: ${product.buyPrice}, Harga Jual: ${product.sellPrice}`,
          prodDiffs
        ),
        {
          tableName: 'products',
          recordId: product.id,
          changedFields,
        }
      );
      toast.success(
        syncedCatalogItem
          ? `Produk ${product.sku} tersimpan & disinkronkan ke E-Katalog.`
          : `Produk ${product.sku} tersimpan.`
      );
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      markPreviewCatalogCustomized,
      recordAudit,
      setState,
      state.catalogCategories,
      state.catalogItems,
      state.categories,
      state.notifications,
      state.products,
    ]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus produk.');
        return;
      }
      const target = state.products.find((p) => p.id === id);
      if (!target) return;
      const prevSnap = state.products;
      setState((prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== id),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('products', id, activeCompanyId);
          const mediaToRemove = [target.imageUrl || '', ...(target.galleryImages || [])].filter(Boolean);
          if (mediaToRemove.length > 0) {
            await deleteStorageFilesByUrls(mediaToRemove);
          }
        } catch (err) {
          setState((prev) => ({ ...prev, products: prevSnap }));
          toast.error(`Gagal menghapus produk: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Master Data', 'Hapus Produk', id, target.name, target.sku);
      toast.success(`Produk ${target.name} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.products]
  );

  const deleteSupplier = useCallback(
    async (id: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus supplier.');
        return;
      }
      const target = state.suppliers.find((s) => s.id === id);
      if (!target) return;
      const prevSnap = state.suppliers;
      setState((prev) => ({
        ...prev,
        suppliers: prev.suppliers.filter((s) => s.id !== id),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('suppliers', id, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, suppliers: prevSnap }));
          toast.error(`Gagal menghapus supplier: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Master Data', 'Hapus Supplier', id, target.name, target.code);
      toast.success(`Supplier ${target.name} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.suppliers]
  );

  const deleteCustomer = useCallback(
    async (id: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus customer.');
        return;
      }
      const target = state.customers.find((c) => c.id === id);
      if (!target) return;
      const prevSnap = state.customers;
      setState((prev) => ({
        ...prev,
        customers: prev.customers.filter((c) => c.id !== id),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('customers', id, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, customers: prevSnap }));
          toast.error(`Gagal menghapus customer: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Master Data', 'Hapus Customer', id, target.name, target.code);
      toast.success(`Customer ${target.name} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.customers]
  );

  const deleteWarehouse = useCallback(
    async (id: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus gudang.');
        return;
      }
      const target = state.warehouses.find((w) => w.id === id);
      if (!target) return;
      const prevSnap = state.warehouses;
      setState((prev) => ({
        ...prev,
        warehouses: prev.warehouses.filter((w) => w.id !== id),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('warehouses', id, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, warehouses: prevSnap }));
          toast.error(`Gagal menghapus gudang: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Master Data', 'Hapus Gudang', id, target.name, target.code);
      toast.success(`Gudang ${target.name} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.warehouses]
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus kategori.');
        return;
      }
      const target = state.categories.find((c) => c.id === id);
      if (!target) return;
      const prevSnap = state.categories;
      setState((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== id),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('categories', id, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, categories: prevSnap }));
          toast.error(`Gagal menghapus kategori: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Master Data', 'Hapus Kategori', id, target.name, target.code);
      toast.success(`Kategori ${target.name} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.categories]
  );

  const deleteUom = useCallback(
    async (id: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus satuan.');
        return;
      }
      const target = state.uoms.find((u) => u.id === id);
      if (!target) return;
      const prevSnap = state.uoms;
      setState((prev) => ({
        ...prev,
        uoms: prev.uoms.filter((u) => u.id !== id),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('uoms', id, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, uoms: prevSnap }));
          toast.error(`Gagal menghapus satuan: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Master Data', 'Hapus Satuan', id, target.code, target.name);
      toast.success(`Satuan ${target.code} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.uoms]
  );

  const clearDummyMasterData = useCallback(async () => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat membersihkan data dummy master.');
      return;
    }
    const expectedSeed =
      authMode === 'supabase' && activeCompanyId
        ? remapSeedStateForCompany(createInitialSeedState(), activeCompanyId, currentUser.uid)
        : createInitialSeedState();
    const targets = findSeededDummyMasterTargets(state, expectedSeed);
    if (targets.totalCount === 0) {
      toast.info('Tidak ada data dummy master yang tersisa.');
      return;
    }

    const prdSet = new Set(targets.productIds);
    const supSet = new Set(targets.supplierIds);
    const cusSet = new Set(targets.customerIds);
    const whSet = new Set(targets.warehouseIds);
    const catSet = new Set(targets.categoryIds);
    const uomSet = new Set(targets.uomIds);

    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      products: prev.products.filter((p) => !prdSet.has(p.id)),
      suppliers: prev.suppliers.filter((s) => !supSet.has(s.id)),
      customers: prev.customers.filter((c) => !cusSet.has(c.id)),
      warehouses: prev.warehouses.filter((w) => !whSet.has(w.id)),
      categories: prev.categories.filter((c) => !catSet.has(c.id)),
      uoms: prev.uoms.filter((u) => !uomSet.has(u.id)),
    }));

    if (authMode === 'supabase' && activeCompanyId) {
      try {
        const entries: Array<{ col: LogicalCollectionKey; id: string }> = [
          ...targets.productIds.map((id) => ({ col: 'products' as const, id })),
          ...targets.supplierIds.map((id) => ({ col: 'suppliers' as const, id })),
          ...targets.customerIds.map((id) => ({ col: 'customers' as const, id })),
          ...targets.warehouseIds.map((id) => ({ col: 'warehouses' as const, id })),
          ...targets.categoryIds.map((id) => ({ col: 'categories' as const, id })),
          ...targets.uomIds.map((id) => ({ col: 'uoms' as const, id })),
        ];
        await deleteSupabaseMixedEntries(entries, activeCompanyId);
      } catch (err) {
        setState(prevSnapshot);
        toast.error(`Gagal menghapus data dummy master: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
        return;
      }
    }

    await ensureSeedLocked();
    await recordAudit(
      'Master Data',
      'Hapus Semua Data Dummy Master',
      'seed_cleanup',
      `${targets.totalCount} data dummy`,
      `Produk:${targets.productIds.length}, Supplier:${targets.supplierIds.length}, Customer:${targets.customerIds.length}, Gudang:${targets.warehouseIds.length}, Kategori:${targets.categoryIds.length}, Satuan:${targets.uomIds.length}`
    );
    toast.success(`${targets.totalCount} data dummy master berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state]);

  const updateUserRole = useCallback(
    async (uid: string, role: UserRole, active: boolean) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat mengubah role pengguna.');
        return;
      }
      if (uid === currentUser.uid && (!active || role !== 'Direktur')) {
        toast.error('Tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri.');
        return;
      }
      const prevUser = state.users.find((u) => u.uid === uid);
      const prevSnapshot = state.users;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.uid === uid ? { ...u, role, active, updatedAt: new Date().toISOString() } : u
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('users', uid, { role, active }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, users: prevSnapshot }));
          toast.error(`Gagal memperbarui role user: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      const userDiffs = computeAuditDiffEntries(
        prevUser as unknown as Record<string, unknown>,
        { role, active },
        { role: 'Role', active: 'Status Aktif' }
      );
      await recordAudit(
        'System',
        'Ubah Role User',
        uid,
        prevUser?.email || role,
        formatAuditDiffDetails(`Role: ${role}, Aktif: ${active}`, userDiffs)
      );
      toast.success('Role & status pengguna diperbarui.');
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.users]
  );

  const saveUserAccount = useCallback(
    async (input: {
      isNew: boolean;
      uid?: string;
      displayName: string;
      email: string;
      department?: string;
      role: UserRole;
      active: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat mengelola akun pengguna.');
        return false;
      }
      const cleanName = sanitizeString(input.displayName, 120);
      const cleanEmail = normalizeUserEmail(input.email);
      const cleanDept = sanitizeString(input.department, 80) || 'Umum';
      if (cleanName.length < 2) {
        toast.error('Nama lengkap pengguna minimal 2 karakter.');
        return false;
      }
      if (!isValidEmailFormat(cleanEmail)) {
        toast.error('Format email tidak valid.');
        return false;
      }
      if (isEmailRegistered(state.users, cleanEmail, input.isNew ? undefined : input.uid)) {
        toast.error(`Email ${cleanEmail} sudah terdaftar di sistem.`);
        return false;
      }
      if (!input.isNew && input.uid === currentUser.uid && (!input.active || input.role !== 'Direktur')) {
        toast.error('Tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri.');
        return false;
      }

      const now = new Date().toISOString();
      const targetUid = input.isNew ? makeId('usr') : input.uid || '';
      if (!targetUid) return false;

      const existing = state.users.find((u) => u.uid === targetUid);
      const userRecord: UserProfile = {
        uid: targetUid,
        companyId: activeCompanyId || existing?.companyId,
        email: existing ? existing.email : cleanEmail,
        displayName: cleanName,
        role: input.role,
        department: cleanDept,
        active: input.active,
        photoURL: existing?.photoURL || '',
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevSnapshot = state.users;
      setState((prev) => ({
        ...prev,
        users: input.isNew
          ? [userRecord, ...prev.users]
          : prev.users.map((u) => (u.uid === targetUid ? { ...u, ...userRecord } : u)),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          if (input.isNew) {
            await saveSupabaseRecord('users', targetUid, { ...userRecord }, true, activeCompanyId);
          } else {
            await saveSupabaseRecord(
              'users',
              targetUid,
              {
                displayName: userRecord.displayName,
                department: userRecord.department,
                role: userRecord.role,
                active: userRecord.active,
              },
              false,
              activeCompanyId
            );
          }
        } catch (err) {
          setState((prev) => ({ ...prev, users: prevSnapshot }));
          toast.error(`Gagal menyimpan akun user: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }

      const accDiffs = !input.isNew
        ? computeAuditDiffEntries(
            existing as unknown as Record<string, unknown>,
            userRecord as unknown as Record<string, unknown>,
            {
              displayName: 'Nama',
              department: 'Departemen',
              role: 'Role',
              active: 'Status Aktif',
            }
          )
        : [];
      await recordAudit(
        'System',
        input.isNew ? 'Tambah User' : 'Update User',
        targetUid,
        userRecord.email,
        formatAuditDiffDetails(
          `Role: ${userRecord.role}, Status: ${userRecord.active ? 'Aktif' : 'Nonaktif'}`,
          accDiffs
        )
      );
      toast.success(
        input.isNew
          ? `User ${userRecord.displayName} (${userRecord.role}) berhasil ditambahkan.`
          : `Data user ${userRecord.displayName} diperbarui.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.users]
  );

  const sendEmployeeInviteLink = useCallback(
    async (email: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat mengirim link undangan / atur password.');
        return false;
      }
      const cleanEmail = normalizeUserEmail(email);
      if (!isValidEmailFormat(cleanEmail)) {
        toast.error('Format email karyawan tidak valid.');
        return false;
      }
      if (authMode !== 'supabase') {
        toast.info(`Mode Preview: Simulasi link atur password dikirim ke ${cleanEmail}.`);
        return true;
      }
      try {
        await requestPasswordReset(cleanEmail);
        await recordAudit(
          'System',
          'Kirim Link Undangan / Atur Password',
          cleanEmail,
          cleanEmail,
          'Link aktivasi & set password dikirim via Supabase Auth.'
        );
        toast.success(`Link atur password berhasil dikirim ke ${cleanEmail}.`);
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal mengirim link undangan.');
        return false;
      }
    },
    [authMode, currentUser, recordAudit]
  );

  const bulkImportProducts = useCallback(
    async (rows: ProductImportRow[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:write')) {
        toast.error('Akses ditolak untuk import massal produk.');
        return 0;
      }
      if (rows.length === 0) return 0;

      const now = new Date().toISOString();
      const createdCatalogCategories = [...state.catalogCategories];
      const createdUoms = [...state.uoms];
      const existingSkus = new Set(state.products.map((p) => p.sku.trim().toUpperCase()));
      const newProducts: Product[] = [];

      try {
        for (const row of rows) {
          const cleanSku = sanitizeString(row.sku, BLUEPRINT_CONSTRAINTS.SKU_MAX_LENGTH).toUpperCase();
          if (!cleanSku || existingSkus.has(cleanSku)) continue;
          existingSkus.add(cleanSku);

          const cleanCatName = sanitizeString(row.categoryName, 100) || 'Umum';
          let l1Cat = createdCatalogCategories.find(
            (c) =>
              (c.level ?? (c.parentId ? 2 : 1)) === 1 &&
              c.name.trim().toLowerCase() === cleanCatName.toLowerCase()
          );
          if (!l1Cat) {
            l1Cat = {
              id: makeId('ecat'),
              name: cleanCatName,
              description: '',
              parentId: null,
              level: 1,
              sortOrder: createdCatalogCategories.length + 1,
              active: true,
              createdBy: currentUser.uid,
              createdAt: now,
              updatedAt: now,
            };
            if (authMode === 'supabase' && activeCompanyId) {
              await saveSupabaseRecord('catalogCategories', l1Cat.id, { ...l1Cat }, true, activeCompanyId);
            }
            createdCatalogCategories.push(l1Cat);
          }

          const matchedLegacyCat = state.categories.find(
            (c) => c.name.trim().toLowerCase() === cleanCatName.toLowerCase()
          );

          const uomCode = sanitizeString(row.uomCode, 16).toUpperCase() || 'PCS';
          if (!createdUoms.some((u) => u.code.toUpperCase() === uomCode)) {
            const newUom: Uom = { id: makeId('uom'), code: uomCode, name: uomCode, createdAt: now };
            if (authMode === 'supabase' && activeCompanyId) {
              await createImmutableRecord('uoms', newUom.id, { ...newUom }, activeCompanyId);
            }
            createdUoms.push(newUom);
          }

          const rowNonStock = Boolean(row.isService) || row.stockPolicy === 'NON_STOCK';
          const product: Product = {
            id: makeId('prd'),
            sku: cleanSku,
            name: sanitizeString(row.name, BLUEPRINT_CONSTRAINTS.PRODUCT_NAME_MAX_LENGTH),
            categoryId: matchedLegacyCat?.id || '',
            categoryName: l1Cat.name,
            catalogCategoryId: l1Cat.id,
            uomCode,
            description: '',
            imageUrl: '',
            buyPrice: Math.max(0, Number(row.buyPrice) || 0),
            sellPrice: Math.max(0, Number(row.sellPrice) || 0),
            currency: 'IDR',
            minStock: rowNonStock ? 0 : Math.max(0, Number(row.minStock) || 0),
            maxStock: rowNonStock ? 0 : Math.max(100, Number(row.minStock) * 5 || 100),
            leadTimeDays: row.isService ? 0 : Math.max(0, Number(row.leadTimeDays ?? 7) || 0),
            stockPolicy: rowNonStock ? 'NON_STOCK' : 'STOCKED',
            trackSerialOrExpiry: false,
            isService: Boolean(row.isService),
            warehouseStocks: {},
            active: true,
            createdBy: currentUser.uid,
            createdAt: now,
            updatedAt: now,
          };
          if (authMode === 'supabase' && activeCompanyId) {
            await saveSupabaseRecord('products', product.id, { ...product }, true, activeCompanyId);
          }
          newProducts.push(product);
        }
      } catch (err) {
        if (newProducts.length > 0) {
          setState((prev) => ({
            ...prev,
            catalogCategories: createdCatalogCategories,
            uoms: createdUoms,
            products: [...newProducts, ...prev.products],
          }));
        }
        toast.error(`Import produk terhenti: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
        return newProducts.length;
      }

      if (newProducts.length > 0) {
        setState((prev) => ({
          ...prev,
          catalogCategories: createdCatalogCategories,
          uoms: createdUoms,
          products: [...newProducts, ...prev.products],
        }));
        await recordAudit(
          'Master Data',
          'Import Massal Produk CSV',
          'bulk_import_products',
          `${newProducts.length} SKU`,
          `Berhasil mengimpor ${newProducts.length} produk baru.`
        );
        toast.success(`${newProducts.length} produk baru berhasil diimpor.`);
      } else {
        toast.info('Semua SKU di file sudah terdaftar atau kosong.');
      }
      return newProducts.length;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.catalogCategories, state.categories, state.products, state.uoms]
  );

  const bulkImportSuppliers = useCallback(
    async (rows: SupplierImportRow[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'supplier:write')) {
        toast.error('Akses ditolak untuk import massal supplier.');
        return 0;
      }
      if (rows.length === 0) return 0;

      const now = new Date().toISOString();
      const isAdmin = hasPermission(currentUser.role, 'partner:approve');
      const existingCodes = new Set(state.suppliers.map((s) => s.code.trim().toUpperCase()));
      const newSuppliers: Supplier[] = [];

      try {
        for (const row of rows) {
          const cleanCode = sanitizeString(row.code, 32).toUpperCase();
          if (!cleanCode || existingCodes.has(cleanCode)) continue;
          existingCodes.add(cleanCode);

          const sup: Supplier = {
            id: makeId('sup'),
            code: cleanCode,
            name: sanitizeString(row.name, BLUEPRINT_CONSTRAINTS.NAME_MAX_LENGTH),
            vendorCategory: sanitizeString(row.vendorCategory, 60) || 'Safety/MRO',
            npwp: sanitizeString(row.npwp, 32),
            taxStatus: 'PKP',
            contactPerson: sanitizeString(row.contactPerson, 120),
            phone: sanitizeString(row.phone, 40),
            email: sanitizeString(row.email, 254),
            paymentScheme: row.paymentScheme || 'TOP',
            paymentTermDays: resolveSupplierTermDays(row.paymentScheme || 'TOP', row.paymentTermDays),
            defaultCurrency: 'IDR',
            verificationStatus: isAdmin ? 'Verified' : 'Pending',
            ...(isAdmin ? { verifiedBy: currentUser.uid, verifiedAt: now } : {}),
            active: true,
            createdBy: currentUser.uid,
            createdAt: now,
            updatedAt: now,
          };
          if (authMode === 'supabase' && activeCompanyId) {
            await saveSupabaseRecord('suppliers', sup.id, { ...sup }, true, activeCompanyId);
          }
          newSuppliers.push(sup);
        }
      } catch (err) {
        if (newSuppliers.length > 0) {
          setState((prev) => ({
            ...prev,
            suppliers: [...newSuppliers, ...prev.suppliers],
          }));
        }
        toast.error(`Import supplier terhenti: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
        return newSuppliers.length;
      }

      if (newSuppliers.length > 0) {
        setState((prev) => ({
          ...prev,
          suppliers: [...newSuppliers, ...prev.suppliers],
        }));
        await recordAudit(
          'Master Data',
          'Import Massal Supplier CSV',
          'bulk_import_suppliers',
          `${newSuppliers.length} Supplier`,
          `Status: ${isAdmin ? 'Verified' : 'Pending'}`
        );
        toast.success(`${newSuppliers.length} supplier baru berhasil diimpor.`);
      } else {
        toast.info('Semua kode supplier di file sudah terdaftar.');
      }
      return newSuppliers.length;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.suppliers]
  );

  const deleteUserAccount = useCallback(
    async (uid: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus pengguna.');
        return;
      }
      if (uid === currentUser.uid) {
        toast.error('Tidak dapat menghapus akun yang sedang aktif digunakan.');
        return;
      }
      const target = state.users.find((u) => u.uid === uid);
      const prevSnap = state.users;
      setState((prev) => ({
        ...prev,
        users: prev.users.filter((u) => u.uid !== uid),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('users', uid, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, users: prevSnap }));
          toast.error(`Gagal menghapus user: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await recordAudit('System', 'Hapus User', uid, target?.email || uid);
      toast.success(`User ${target?.displayName || uid} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.users]
  );

  const bulkDeleteProducts = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('products', 'products', ids, 'Master Data', 'Produk'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteSuppliers = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('suppliers', 'suppliers', ids, 'Master Data', 'Supplier'),
    [bulkDeleteFlatCollection]
  );

  const bulkVerifySuppliers = useCallback(
    async (ids: string[], status: PartnerVerificationStatus): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'partner:approve')) {
        toast.error('Hanya Admin (Direktur) yang berhak memverifikasi supplier secara massal.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(ids));
      const now = new Date().toISOString();
      const active = status !== 'Blacklisted';
      const updated = new Set<string>();
      for (const sId of uniqueIds) {
        const target = state.suppliers.find((s) => s.id === sId);
        if (!target) continue;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord(
              'suppliers',
              sId,
              { verificationStatus: status, verifiedBy: currentUser.uid, verifiedAt: now, active },
              false,
              activeCompanyId
            );
          } catch (err) {
            toast.error(`Gagal memverifikasi ${target.name}: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            continue;
          }
        }
        updated.add(sId);
      }
      if (updated.size === 0) return 0;
      setState((prev) => ({
        ...prev,
        suppliers: prev.suppliers.map((s) =>
          updated.has(s.id)
            ? { ...s, verificationStatus: status, verifiedBy: currentUser.uid, verifiedAt: now, active, updatedAt: now }
            : s
        ),
      }));
      await recordAudit('Master Data', `Verifikasi Massal Supplier -> ${status}`, 'bulk_sup_verify', `${updated.size} supplier`);
      toast.success(`${updated.size} supplier diperbarui menjadi ${status}.`);
      return updated.size;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.suppliers]
  );

  const bulkDeleteCustomers = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('customers', 'customers', ids, 'Master Data', 'Buyer / Customer'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteUsers = useCallback(
    async (uids: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus pengguna.');
        return 0;
      }
      const deletable = Array.from(new Set(uids)).filter((uid) => uid && uid !== currentUser.uid);
      if (deletable.length === 0) {
        toast.error('Tidak ada akun selain akun aktif yang dipilih.');
        return 0;
      }
      const idSet = new Set(deletable);
      const prevUsers = state.users;
      setState((prev) => ({
        ...prev,
        users: prev.users.filter((u) => !idSet.has(u.uid)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseMixedEntries(
            deletable.map((id) => ({ col: 'users' as const, id })),
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, users: prevUsers }));
          toast.error(`Gagal menghapus massal user di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return 0;
        }
      }
      await recordAudit('System', 'Hapus Massal User', 'bulk_users', `${deletable.length} user`);
      toast.success(`${deletable.length} user dihapus.`);
      return deletable.length;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.users]
  );

  // =========================================================================
  // E-Catalog Actions
  // =========================================================================
  const saveCatalogCategory = useCallback(
    async (input: {
      id?: string;
      name: string;
      description: string;
      parentId?: string | null;
      level?: 1 | 2 | 3;
      sortOrder?: number;
      active?: boolean;
      isNew: boolean;
    }): Promise<CatalogCategory | null> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'catalog:write') &&
          !hasPermission(currentUser.role, 'master:write'))
      ) {
        toast.error('Anda tidak memiliki izin mengelola kategori produk.');
        return null;
      }
      const errMsg = validateCatalogCategoryInput(input);
      if (errMsg) {
        toast.error(errMsg);
        return null;
      }
      const now = new Date().toISOString();
      const existing = input.id
        ? state.catalogCategories.find((c) => c.id === input.id)
        : undefined;
      const cleanParentId = (input.parentId || '').trim() || null;
      const parentCat = cleanParentId
        ? state.catalogCategories.find((c) => c.id === cleanParentId)
        : undefined;
      const resolvedLevel: 1 | 2 | 3 = cleanParentId
        ? parentCat?.level === 2
          ? 3
          : input.level === 3
            ? 3
            : 2
        : 1;

      const category: CatalogCategory = {
        id: existing?.id || input.id || makeId('ecat'),
        name: sanitizeString(input.name, 100),
        description: sanitizeString(input.description, 320),
        parentId: cleanParentId,
        level: resolvedLevel,
        sortOrder: Math.max(1, Math.round(Number(input.sortOrder) || (state.catalogCategories.length + 1))),
        active: input.active ?? true,
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const prevCats = state.catalogCategories;
      const prevItems = state.catalogItems;
      const prevProducts = state.products;

      const affectedItems = !input.isNew
        ? state.catalogItems.filter(
            (item) =>
              (item.categoryId === category.id && item.categoryName !== category.name) ||
              (item.subCategoryId === category.id && item.subCategoryName !== category.name) ||
              (item.subSubCategoryId === category.id && item.subSubCategoryName !== category.name)
          )
        : [];
      const affectedProducts = !input.isNew
        ? state.products.filter(
            (prd) =>
              (prd.subCategoryId === category.id && prd.subCategoryName !== category.name) ||
              (prd.subSubCategoryId === category.id && prd.subSubCategoryName !== category.name)
          )
        : [];

      setState((prev) => ({
        ...prev,
        catalogCategories: input.isNew
          ? [...prev.catalogCategories, category]
          : prev.catalogCategories.map((c) => (c.id === category.id ? category : c)),
        catalogItems:
          affectedItems.length > 0
            ? prev.catalogItems.map((item) => {
                if (
                  item.categoryId !== category.id &&
                  item.subCategoryId !== category.id &&
                  item.subSubCategoryId !== category.id
                ) {
                  return item;
                }
                return {
                  ...item,
                  ...(item.categoryId === category.id ? { categoryName: category.name } : {}),
                  ...(item.subCategoryId === category.id ? { subCategoryName: category.name } : {}),
                  ...(item.subSubCategoryId === category.id ? { subSubCategoryName: category.name } : {}),
                  updatedAt: now,
                };
              })
            : prev.catalogItems,
        products:
          affectedProducts.length > 0
            ? prev.products.map((prd) => {
                if (prd.subCategoryId !== category.id && prd.subSubCategoryId !== category.id) {
                  return prd;
                }
                return {
                  ...prd,
                  ...(prd.subCategoryId === category.id ? { subCategoryName: category.name } : {}),
                  ...(prd.subSubCategoryId === category.id ? { subSubCategoryName: category.name } : {}),
                  updatedAt: now,
                };
              })
            : prev.products,
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'catalogCategories',
            category.id,
            { ...category },
            input.isNew,
            activeCompanyId
          );
          for (const item of affectedItems) {
            await saveSupabaseRecord(
              'catalogItems',
              item.id,
              {
                ...(item.categoryId === category.id ? { categoryName: category.name } : {}),
                ...(item.subCategoryId === category.id ? { subCategoryName: category.name } : {}),
                ...(item.subSubCategoryId === category.id ? { subSubCategoryName: category.name } : {}),
              },
              false,
              activeCompanyId
            );
          }
          for (const prd of affectedProducts) {
            await saveSupabaseRecord(
              'products',
              prd.id,
              {
                ...(prd.subCategoryId === category.id ? { subCategoryName: category.name } : {}),
                ...(prd.subSubCategoryId === category.id ? { subSubCategoryName: category.name } : {}),
              },
              false,
              activeCompanyId
            );
          }
        } catch (err) {
          setState((prev) => ({
            ...prev,
            catalogCategories: prevCats,
            catalogItems: prevItems,
            products: prevProducts,
          }));
          toast.error(
            `Gagal menyimpan kategori katalog: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return null;
        }
      }

      await recordAudit(
        'E-Katalog',
        input.isNew ? 'Tambah Kategori Katalog' : 'Update Kategori Katalog',
        category.id,
        category.name
      );
      toast.success(`Kategori "${category.name}" (Level ${category.level}) tersimpan.`);
      return category;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      markPreviewCatalogCustomized,
      recordAudit,
      setState,
      state.catalogCategories,
      state.catalogItems,
      state.products,
    ]
  );

  const migrateLegacyCategoriesToHierarchy = useCallback(async (): Promise<number> => {
    if (
      !currentUser ||
      (!hasPermission(currentUser.role, 'catalog:write') &&
        !hasPermission(currentUser.role, 'master:write'))
    ) {
      toast.error('Anda tidak memiliki izin memigrasi kategori barang.');
      return 0;
    }

    const missing = computeMissingLegacyL1Categories(state.categories, state.catalogCategories);
    const now = new Date().toISOString();
    let nextOrder = state.catalogCategories.length + 1;
    const createdNodes: CatalogCategory[] = missing.map((cat) => ({
      id: makeId('ecat'),
      name: sanitizeString(cat.name, 100),
      description: sanitizeString(cat.description || '', 320),
      parentId: null,
      level: 1,
      sortOrder: nextOrder++,
      active: true,
      createdBy: currentUser.uid,
      createdAt: now,
      updatedAt: now,
    }));

    const nextCatalogCats = [...state.catalogCategories, ...createdNodes];
    const l1ByName = new Map(
      nextCatalogCats
        .filter((c) => (c.level ?? (c.parentId ? 2 : 1)) === 1)
        .map((c) => [c.name.trim().toLowerCase(), c])
    );

    const productsToLink = state.products.filter((p) => {
      if (p.catalogCategoryId) return false;
      const targetName = (p.categoryName || '').trim().toLowerCase();
      return Boolean(targetName && l1ByName.has(targetName));
    });

    const prevCats = state.catalogCategories;
    const prevProducts = state.products;

    setState((prev) => ({
      ...prev,
      catalogCategories: nextCatalogCats,
      products:
        productsToLink.length > 0
          ? prev.products.map((p) => {
              if (p.catalogCategoryId) return p;
              const matched = l1ByName.get((p.categoryName || '').trim().toLowerCase());
              return matched ? { ...p, catalogCategoryId: matched.id, updatedAt: now } : p;
            })
          : prev.products,
    }));
    markPreviewCatalogCustomized();

    if (authMode === 'supabase' && activeCompanyId) {
      try {
        for (const node of createdNodes) {
          await saveSupabaseRecord('catalogCategories', node.id, { ...node }, true, activeCompanyId);
        }
        for (const p of productsToLink) {
          const matched = l1ByName.get((p.categoryName || '').trim().toLowerCase());
          if (matched) {
            await saveSupabaseRecord(
              'products',
              p.id,
              { catalogCategoryId: matched.id },
              false,
              activeCompanyId
            );
          }
        }
      } catch (err) {
        setState((prev) => ({
          ...prev,
          catalogCategories: prevCats,
          products: prevProducts,
        }));
        toast.error(
          `Gagal memigrasi kategori ke hierarki: ${err instanceof Error ? err.message : 'Kesalahan database'}`
        );
        return 0;
      }
    }

    if (createdNodes.length > 0 || productsToLink.length > 0) {
      await recordAudit(
        'Master Data',
        'Migrasi Kategori ke Hierarki L1',
        'migrate_categories_l1',
        `${createdNodes.length} kategori`,
        `Memindahkan ${createdNodes.length} kategori lama ke Level 1 dan menautkan ${productsToLink.length} produk.`
      );
      toast.success(
        `${createdNodes.length} kategori barang siap dikelola di Hierarki Level 1–3.`
      );
    }
    return createdNodes.length;
  }, [
    activeCompanyId,
    authMode,
    currentUser,
    makeId,
    markPreviewCatalogCustomized,
    recordAudit,
    setState,
    state.catalogCategories,
    state.categories,
    state.products,
  ]);

  const deleteCatalogCategory = useCallback(
    async (categoryId: string): Promise<boolean> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'catalog:write') &&
          !hasPermission(currentUser.role, 'master:write'))
      ) {
        toast.error('Anda tidak memiliki izin menghapus kategori produk.');
        return false;
      }
      const target = state.catalogCategories.find((c) => c.id === categoryId);
      if (!target) return false;
      const childCount = state.catalogCategories.filter((c) => c.parentId === categoryId).length;
      if (childCount > 0) {
        toast.error(
          `Kategori "${target.name}" memiliki ${childCount} sub-kategori di bawahnya. Hapus sub-kategorinya terlebih dahulu.`
        );
        return false;
      }
      const linkedCatalogCount = state.catalogItems.filter(
        (i) =>
          i.categoryId === categoryId ||
          i.subCategoryId === categoryId ||
          i.subSubCategoryId === categoryId
      ).length;
      const linkedProductCount = state.products.filter(
        (p) =>
          p.catalogCategoryId === categoryId ||
          p.subCategoryId === categoryId ||
          p.subSubCategoryId === categoryId
      ).length;
      const totalLinked = linkedCatalogCount + linkedProductCount;
      if (totalLinked > 0) {
        toast.error(
          `Kategori "${target.name}" masih dipakai oleh ${linkedProductCount} produk Master Data & ${linkedCatalogCount} item E-Katalog.`
        );
        return false;
      }
      const prevCats = state.catalogCategories;
      setState((prev) => ({
        ...prev,
        catalogCategories: prev.catalogCategories.filter((c) => c.id !== categoryId),
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('catalogCategories', categoryId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, catalogCategories: prevCats }));
          toast.error(
            `Gagal menghapus kategori katalog: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit('E-Katalog', 'Hapus Kategori Katalog', target.id, target.name);
      toast.success(`Kategori "${target.name}" dihapus.`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      markPreviewCatalogCustomized,
      recordAudit,
      setState,
      state.catalogCategories,
      state.catalogItems,
      state.products,
    ]
  );

  const saveCatalogBrand = useCallback(
    async (input: {
      id?: string;
      name: string;
      description?: string;
      active?: boolean;
      isNew?: boolean;
    }): Promise<CatalogBrand | null> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'catalog:write') &&
          !hasPermission(currentUser.role, 'master:write'))
      ) {
        toast.error('Anda tidak memiliki izin mengelola brand produk.');
        return null;
      }
      const cleanName = sanitizeString(input.name, 80);
      if (cleanName.length < 2) {
        toast.error('Nama brand/merek minimal 2 karakter.');
        return null;
      }
      const currentBrands = state.settings.catalogBrands || [];
      const duplicateByName = currentBrands.find(
        (b) => b.name.toLowerCase() === cleanName.toLowerCase() && b.id !== input.id
      );
      if (duplicateByName && input.isNew !== false) {
        toast.success(`Brand "${duplicateByName.name}" sudah tersedia.`);
        return duplicateByName;
      }
      const brand: CatalogBrand = {
        id: input.id || makeId('brand'),
        name: cleanName,
        ...(input.description?.trim() ? { description: sanitizeString(input.description, 180) } : {}),
        active: input.active ?? true,
      };
      const existsById = currentBrands.some((b) => b.id === brand.id);
      const nextBrands = existsById
        ? currentBrands.map((b) => (b.id === brand.id ? brand : b))
        : [...currentBrands, brand];
      const prevBrands = state.settings.catalogBrands;
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, catalogBrands: nextBrands },
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'settings',
            activeCompanyId,
            { catalogBrands: nextBrands, updatedBy: currentUser.uid },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({
            ...prev,
            settings: { ...prev.settings, catalogBrands: prevBrands },
          }));
          toast.error(`Gagal menyimpan brand: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return null;
        }
      }

      await recordAudit('Master Data', existsById ? 'Update Brand' : 'Tambah Brand', brand.id, brand.name);
      toast.success(`Brand "${brand.name}" tersimpan.`);
      return brand;
    },
    [activeCompanyId, authMode, currentUser, makeId, markPreviewCatalogCustomized, recordAudit, setState, state.settings.catalogBrands]
  );

  const deleteCatalogBrand = useCallback(
    async (brandId: string): Promise<boolean> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'catalog:write') &&
          !hasPermission(currentUser.role, 'master:write'))
      ) {
        toast.error('Anda tidak memiliki izin menghapus brand produk.');
        return false;
      }
      const currentBrands = state.settings.catalogBrands || [];
      const target = currentBrands.find((b) => b.id === brandId);
      if (!target) return false;
      const nextBrands = currentBrands.filter((b) => b.id !== brandId);
      const prevBrands = state.settings.catalogBrands;
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, catalogBrands: nextBrands },
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'settings',
            activeCompanyId,
            { catalogBrands: nextBrands, updatedBy: currentUser.uid },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({
            ...prev,
            settings: { ...prev.settings, catalogBrands: prevBrands },
          }));
          toast.error(`Gagal menghapus brand: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }

      await recordAudit('Master Data', 'Hapus Brand', target.id, target.name);
      toast.success(`Brand "${target.name}" dihapus.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, recordAudit, setState, state.settings.catalogBrands]
  );

  const saveCatalogItem = useCallback(
    async (input: {
      id?: string;
      categoryId: string;
      subCategoryId?: string | null;
      subSubCategoryId?: string | null;
      brand?: string;
      sourceProductId?: string | null;
      name: string;
      sku?: string;
      description: string;
      descriptionHtml?: string;
      highlights?: string;
      unitLabel?: string;
      priceDisplay?: string;
      imageUrl?: string;
      galleryImages?: string[];
      photoFile?: File | null;
      galleryFiles?: File[];
      variants?: CatalogVariation[];
      isFeatured?: boolean;
      published?: boolean;
      sortOrder?: number;
      isNew: boolean;
    }): Promise<CatalogItem | null> => {
      if (!currentUser || !hasPermission(currentUser.role, 'catalog:write')) {
        toast.error('Anda tidak memiliki izin mengelola produk E-Katalog.');
        return null;
      }
      const cleanHtml = input.descriptionHtml ? sanitizeRichHtml(input.descriptionHtml) : '';
      const plainFromHtml = cleanHtml ? richHtmlToPlainText(cleanHtml) : '';
      const normalizedDescription = (input.description || '').trim() || plainFromHtml;
      const errMsg = validateCatalogItemInput({
        name: input.name,
        categoryId: input.categoryId,
        description: normalizedDescription,
      });
      if (errMsg) {
        toast.error(errMsg);
        return null;
      }

      const mode: 'supabase' | 'preview' = authMode === 'supabase' ? 'supabase' : 'preview';
      let resolvedImageUrl = (input.imageUrl || '').trim();
      if (input.photoFile) {
        try {
          resolvedImageUrl = await uploadCatalogImage(input.photoFile, mode, activeCompanyId);
        } catch (err) {
          toast.error(
            `Gagal memproses foto produk: ${err instanceof Error ? err.message : 'Kesalahan unggah'}`
          );
          return null;
        }
      }

      const resolvedGallery: string[] = [];
      const seenGallery = new Set<string>();
      const pushGalleryUrl = (url?: string) => {
        const clean = (url || '').trim();
        if (!clean || seenGallery.has(clean)) return;
        seenGallery.add(clean);
        resolvedGallery.push(clean);
      };
      for (const existingUrl of input.galleryImages || []) {
        pushGalleryUrl(existingUrl);
      }
      if (input.galleryFiles && input.galleryFiles.length > 0) {
        try {
          for (const gFile of input.galleryFiles) {
            const uploadedUrl = await uploadCatalogImage(gFile, mode, activeCompanyId);
            pushGalleryUrl(uploadedUrl);
          }
        } catch (err) {
          toast.error(
            `Gagal mengunggah galeri foto katalog: ${err instanceof Error ? err.message : 'Kesalahan unggah'}`
          );
          return null;
        }
      }
      if (!resolvedImageUrl && resolvedGallery.length > 0) {
        resolvedImageUrl = resolvedGallery[0];
      }

      const matchedCategory = state.catalogCategories.find((c) => c.id === input.categoryId);
      const matchedSubCat = input.subCategoryId
        ? state.catalogCategories.find((c) => c.id === input.subCategoryId)
        : undefined;
      const matchedSubSubCat = input.subSubCategoryId
        ? state.catalogCategories.find((c) => c.id === input.subSubCategoryId)
        : undefined;

      const cleanVariants: CatalogVariation[] = (input.variants || [])
        .map((v) => ({
          id: v.id || makeId('var'),
          attributeType: sanitizeString(v.attributeType || 'Tipe', 40) || 'Tipe',
          name: sanitizeString(v.name, 80),
          ...(v.sku?.trim() ? { sku: sanitizeString(v.sku, 48).toUpperCase() } : {}),
        }))
        .filter((v) => v.name.length > 0);

      const now = new Date().toISOString();
      const existing = input.id ? state.catalogItems.find((i) => i.id === input.id) : undefined;
      const item: CatalogItem = {
        id: existing?.id || input.id || makeId('ecit'),
        categoryId: input.categoryId,
        categoryName: matchedCategory?.name || existing?.categoryName || 'Umum',
        ...(input.subCategoryId
          ? {
              subCategoryId: input.subCategoryId,
              subCategoryName: matchedSubCat?.name || '',
            }
          : { subCategoryId: null, subCategoryName: '' }),
        ...(input.subSubCategoryId
          ? {
              subSubCategoryId: input.subSubCategoryId,
              subSubCategoryName: matchedSubSubCat?.name || '',
            }
          : { subSubCategoryId: null, subSubCategoryName: '' }),
        ...(input.brand?.trim() ? { brand: sanitizeString(input.brand, 80) } : { brand: '' }),
        ...(input.sourceProductId ? { sourceProductId: input.sourceProductId } : {}),
        name: sanitizeString(input.name, 180),
        ...(input.sku?.trim() ? { sku: sanitizeString(input.sku, 48).toUpperCase() } : {}),
        description: sanitizeString(normalizedDescription, 1400),
        ...(cleanHtml ? { descriptionHtml: cleanHtml } : { descriptionHtml: '' }),
        ...(input.highlights?.trim() ? { highlights: sanitizeString(input.highlights, 260) } : {}),
        ...(input.unitLabel?.trim() ? { unitLabel: sanitizeString(input.unitLabel, 32).toUpperCase() } : {}),
        ...(input.priceDisplay?.trim() ? { priceDisplay: sanitizeString(input.priceDisplay, 80) } : {}),
        ...(resolvedImageUrl ? { imageUrl: resolvedImageUrl } : {}),
        galleryImages: resolvedGallery,
        variants: cleanVariants,
        isFeatured: Boolean(input.isFeatured),
        published: input.published ?? true,
        sortOrder: Math.max(1, Math.round(Number(input.sortOrder) || (state.catalogItems.length + 1))),
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevItems = state.catalogItems;
      setState((prev) => ({
        ...prev,
        catalogItems: input.isNew
          ? [item, ...prev.catalogItems]
          : prev.catalogItems.map((i) => (i.id === item.id ? item : i)),
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'catalogItems',
            item.id,
            {
              ...item,
              sku: item.sku || '',
              highlights: item.highlights || '',
              unitLabel: item.unitLabel || '',
              priceDisplay: item.priceDisplay || '',
              imageUrl: item.imageUrl || '',
            },
            input.isNew,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, catalogItems: prevItems }));
          toast.error(
            `Gagal menyimpan produk katalog: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return null;
        }
      }

      await recordAudit(
        'E-Katalog',
        input.isNew ? 'Tambah Produk Katalog' : 'Update Produk Katalog',
        item.id,
        item.name
      );
      toast.success(`Produk katalog "${item.name}" berhasil disimpan.`);
      return item;
    },
    [activeCompanyId, authMode, currentUser, makeId, markPreviewCatalogCustomized, recordAudit, setState, state.catalogCategories, state.catalogItems]
  );

  const deleteCatalogItem = useCallback(
    async (itemId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'catalog:write')) {
        toast.error('Anda tidak memiliki izin menghapus produk E-Katalog.');
        return false;
      }
      const target = state.catalogItems.find((i) => i.id === itemId);
      if (!target) return false;
      const prevItems = state.catalogItems;
      setState((prev) => ({
        ...prev,
        catalogItems: prev.catalogItems.filter((i) => i.id !== itemId),
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('catalogItems', itemId, activeCompanyId);
          const mediaToRemove = [target.imageUrl || '', ...(target.galleryImages || [])].filter(Boolean);
          if (mediaToRemove.length > 0) {
            await deleteStorageFilesByUrls(mediaToRemove);
          }
        } catch (err) {
          setState((prev) => ({ ...prev, catalogItems: prevItems }));
          toast.error(
            `Gagal menghapus produk katalog: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit('E-Katalog', 'Hapus Produk Katalog', target.id, target.name);
      toast.success(`Produk "${target.name}" dihapus dari E-Katalog.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, recordAudit, setState, state.catalogItems]
  );

  const toggleCatalogItemPublished = useCallback(
    async (itemId: string, published: boolean): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'catalog:write')) {
        toast.error('Anda tidak memiliki izin mengubah visibilitas katalog.');
        return false;
      }
      const target = state.catalogItems.find((i) => i.id === itemId);
      if (!target) return false;
      const now = new Date().toISOString();
      const prevItems = state.catalogItems;
      setState((prev) => ({
        ...prev,
        catalogItems: prev.catalogItems.map((i) =>
          i.id === itemId ? { ...i, published, updatedAt: now } : i
        ),
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('catalogItems', itemId, { published }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, catalogItems: prevItems }));
          toast.error(
            `Gagal mengubah status tayang: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      toast.success(
        published
          ? `"${target.name}" ditayangkan di Katalog Publik & Brosur PDF.`
          : `"${target.name}" disimpan sebagai Draft Internal.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, setState, state.catalogItems]
  );

  const toggleCatalogItemFeatured = useCallback(
    async (itemId: string, isFeatured: boolean): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'catalog:write')) {
        toast.error('Anda tidak memiliki izin mengubah status unggulan E-Katalog.');
        return false;
      }
      const target = state.catalogItems.find((i) => i.id === itemId);
      if (!target) return false;
      const now = new Date().toISOString();
      const prevItems = state.catalogItems;
      setState((prev) => ({
        ...prev,
        catalogItems: prev.catalogItems.map((i) =>
          i.id === itemId ? { ...i, isFeatured, updatedAt: now } : i
        ),
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('catalogItems', itemId, { isFeatured }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, catalogItems: prevItems }));
          toast.error(
            `Gagal mengubah status unggulan: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      toast.success(
        isFeatured
          ? `"${target.name}" ditandai sebagai Produk Unggulan.`
          : `"${target.name}" dihapus dari daftar Produk Unggulan.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, setState, state.catalogItems]
  );

  const addMasterProductsToCatalog = useCallback(
    async (
      productIds: string[],
      options: { published?: boolean; isFeatured?: boolean } = {}
    ): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'catalog:write')) {
        toast.error('Anda tidak memiliki izin menambahkan produk ke E-Katalog.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
      if (uniqueIds.length === 0) {
        toast.error('Pilih minimal 1 produk dari Master Data terlebih dahulu.');
        return 0;
      }

      const now = new Date().toISOString();
      const nextSortBase = state.catalogItems.reduce(
        (maxVal, it) => Math.max(maxVal, Number(it.sortOrder) || 0),
        state.catalogItems.length
      );
      const createdItems: CatalogItem[] = [];
      let skippedExisting = 0;

      uniqueIds.forEach((productId) => {
        const product = state.products.find((p) => p.id === productId && p.active);
        if (!product) return;
        const alreadyInCatalog = findMatchingCatalogItemForProduct(product, [
          ...state.catalogItems,
          ...createdItems,
        ]);
        if (alreadyInCatalog) {
          skippedExisting += 1;
          return;
        }
        const payload = buildCatalogItemPayloadFromProduct({
          product,
          catalogCategories: state.catalogCategories,
          published: options.published ?? true,
          isFeatured: options.isFeatured ?? false,
          sortOrder: nextSortBase + createdItems.length + 1,
        });
        const l1Node = state.catalogCategories.find((c) => c.id === payload.categoryId);
        const l2Node = payload.subCategoryId
          ? state.catalogCategories.find((c) => c.id === payload.subCategoryId)
          : undefined;
        const l3Node = payload.subSubCategoryId
          ? state.catalogCategories.find((c) => c.id === payload.subSubCategoryId)
          : undefined;

        const newItem: CatalogItem = {
          id: makeId('ecit'),
          categoryId: payload.categoryId,
          categoryName: l1Node?.name || product.categoryName || 'Produk Lainnya',
          subCategoryId: payload.subCategoryId,
          subCategoryName: l2Node?.name || '',
          subSubCategoryId: payload.subSubCategoryId,
          subSubCategoryName: l3Node?.name || '',
          brand: payload.brand,
          sourceProductId: product.id,
          name: payload.name,
          sku: payload.sku,
          description: payload.description,
          descriptionHtml: payload.descriptionHtml,
          highlights: payload.highlights,
          unitLabel: payload.unitLabel,
          priceDisplay: '',
          imageUrl: payload.imageUrl,
          galleryImages: payload.galleryImages,
          variants: payload.variants,
          isFeatured: payload.isFeatured,
          published: payload.published,
          sortOrder: payload.sortOrder,
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
        };
        createdItems.push(newItem);
      });

      if (createdItems.length === 0) {
        if (skippedExisting > 0) {
          toast.info('Produk yang dipilih sudah terdaftar di E-Katalog.');
        }
        return 0;
      }

      const prevItems = state.catalogItems;
      setState((prev) => ({
        ...prev,
        catalogItems: [...createdItems, ...prev.catalogItems],
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const item of createdItems) {
            await saveSupabaseRecord(
              'catalogItems',
              item.id,
              {
                ...item,
                sku: item.sku || '',
                highlights: item.highlights || '',
                unitLabel: item.unitLabel || '',
                priceDisplay: '',
                imageUrl: item.imageUrl || '',
              },
              true,
              activeCompanyId
            );
          }
        } catch (err) {
          setState((prev) => ({ ...prev, catalogItems: prevItems }));
          toast.error(
            `Gagal menyimpan pilihan ke E-Katalog: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return 0;
        }
      }

      await recordAudit(
        'E-Katalog',
        'Pilih Produk dari Master Data',
        createdItems[0].id,
        `${createdItems.length} produk`,
        createdItems.map((c) => c.sku || c.name).join(', ')
      );
      toast.success(
        `${createdItems.length} produk dari Master Data ditambahkan ke E-Katalog${skippedExisting > 0 ? ` (${skippedExisting} sudah ada dilewati)` : ''}.`
      );
      return createdItems.length;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      markPreviewCatalogCustomized,
      recordAudit,
      setState,
      state.catalogCategories,
      state.catalogItems,
      state.products,
    ]
  );

  const syncCatalogItemsFromMasterData = useCallback(
    async (itemIds?: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'catalog:write')) {
        toast.error('Anda tidak memiliki izin menyinkronkan E-Katalog.');
        return 0;
      }
      const targetIdSet = itemIds ? new Set(itemIds) : null;
      const now = new Date().toISOString();
      const updates: CatalogItem[] = [];

      for (const item of state.catalogItems) {
        if (targetIdSet && !targetIdSet.has(item.id)) continue;
        const linkedProduct =
          (item.sourceProductId
            ? state.products.find((p) => p.id === item.sourceProductId)
            : undefined) ||
          ((item.sku || '').trim()
            ? state.products.find(
                (p) => (p.sku || '').trim().toLowerCase() === (item.sku || '').trim().toLowerCase()
              )
            : undefined);
        if (!linkedProduct) continue;
        if (
          !targetIdSet &&
          !isCatalogItemOutOfSyncWithProduct(item, linkedProduct, state.catalogCategories)
        ) {
          continue;
        }
        const payload = buildCatalogItemPayloadFromProduct({
          product: linkedProduct,
          catalogCategories: state.catalogCategories,
          existingItem: item,
        });
        const l1Node = state.catalogCategories.find((c) => c.id === payload.categoryId);
        const l2Node = payload.subCategoryId
          ? state.catalogCategories.find((c) => c.id === payload.subCategoryId)
          : undefined;
        const l3Node = payload.subSubCategoryId
          ? state.catalogCategories.find((c) => c.id === payload.subSubCategoryId)
          : undefined;
        updates.push({
          ...item,
          categoryId: payload.categoryId,
          categoryName: l1Node?.name || linkedProduct.categoryName || item.categoryName || 'Produk Lainnya',
          subCategoryId: payload.subCategoryId,
          subCategoryName: l2Node?.name || '',
          subSubCategoryId: payload.subSubCategoryId,
          subSubCategoryName: l3Node?.name || '',
          brand: payload.brand,
          sourceProductId: linkedProduct.id,
          name: payload.name,
          sku: payload.sku,
          description: payload.description,
          descriptionHtml: payload.descriptionHtml,
          highlights: payload.highlights,
          unitLabel: payload.unitLabel,
          priceDisplay: '',
          imageUrl: payload.imageUrl,
          galleryImages: payload.galleryImages,
          variants: payload.variants,
          updatedAt: now,
        });
      }

      if (updates.length === 0) {
        toast.info('Seluruh item E-Katalog sudah sinkron dengan Master Data.');
        return 0;
      }

      const updateMap = new Map(updates.map((u) => [u.id, u]));
      const prevItems = state.catalogItems;
      setState((prev) => ({
        ...prev,
        catalogItems: prev.catalogItems.map((i) => updateMap.get(i.id) || i),
      }));
      markPreviewCatalogCustomized();

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const updated of updates) {
            await saveSupabaseRecord(
              'catalogItems',
              updated.id,
              {
                ...updated,
                sku: updated.sku || '',
                highlights: updated.highlights || '',
                unitLabel: updated.unitLabel || '',
                priceDisplay: '',
                imageUrl: updated.imageUrl || '',
              },
              false,
              activeCompanyId
            );
          }
        } catch (err) {
          setState((prev) => ({ ...prev, catalogItems: prevItems }));
          toast.error(
            `Gagal menyinkronkan E-Katalog: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return 0;
        }
      }

      await recordAudit(
        'E-Katalog',
        'Sinkronkan E-Katalog dari Master Data',
        updates[0].id,
        `${updates.length} produk`
      );
      toast.success(`${updates.length} produk E-Katalog berhasil disinkronkan dari Master Data.`);
      return updates.length;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      markPreviewCatalogCustomized,
      recordAudit,
      setState,
      state.catalogCategories,
      state.catalogItems,
      state.products,
    ]
  );

  return {
    saveSupplier,
    saveSupplierCategories,
    verifySupplier,
    saveCustomer,
    approveBuyerWithCreditLimit,
    saveCustomerContractPrices,
    saveWarehouse,
    saveCategory,
    saveUom,
    saveProduct,
    deleteProduct,
    deleteSupplier,
    deleteCustomer,
    deleteWarehouse,
    deleteCategory,
    deleteUom,
    clearDummyMasterData,
    updateUserRole,
    saveUserAccount,
    sendEmployeeInviteLink,
    bulkImportProducts,
    bulkImportSuppliers,
    deleteUserAccount,
    bulkDeleteProducts,
    bulkDeleteSuppliers,
    bulkVerifySuppliers,
    bulkDeleteCustomers,
    bulkDeleteUsers,
    saveCatalogCategory,
    migrateLegacyCategoriesToHierarchy,
    deleteCatalogCategory,
    saveCatalogBrand,
    deleteCatalogBrand,
    saveCatalogItem,
    deleteCatalogItem,
    toggleCatalogItemPublished,
    toggleCatalogItemFeatured,
    addMasterProductsToCatalog,
    syncCatalogItemsFromMasterData,
  };
}
