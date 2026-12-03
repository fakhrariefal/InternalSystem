import type { User as SupabaseUser } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import {
  allocateLandedCostProportionally,
  applyLandedCostToLayers,
  buildAutoJournalPreviewForLandedCost,
  calculateOrderTotals,
  canTransitionPoStatus,
  canTransitionPostingPeriodStatus,
  canTransitionSoStatus,
  checkSoStockAvailability,
  computeBalancedIdrSplit,
  computeInvoiceStatus,
  computeOpenArForCustomerIdr,
  computeWarehouseReservedByProduct,
  consumeInventoryCostLayers,
  convertToIdr,
  createCostLayerFromGrpoItem,
  DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
  findSeededDummyAccountingTargets,
  findSeededDummyMasterTargets,
  findSeededDummyOrderTargets,
  formatSupabaseAuthErrorMessage,
  getEffectiveTaxRatePercent,
  isBuyerTopScheme,
  isDateInClosedPeriod,
  isEmailRegistered,
  isServiceOrderItem,
  isValidEmailFormat,
  normalizeSupplierCategories,
  normalizeUserEmail,
  pickCashBankAccountId,
  recalculateProductMovingAvgCostIdr,
  requiresDirectorApproval,
  resolveBuyerTermDays,
  resolveSupplierTermDays,
  sanitizeString,
  splitOrderSubtotalByService,
  validateBalancedJournalLines,
  validateBuyerForSalesOrder,
  validatePostingPeriodRange,
  validateSupplierForPayment,
  validateSupplierForPurchaseOrder,
} from '../models/erpLogic';
import {
  buildNextSequentialDocNumber,
  computeDueDateFromPaymentTerm,
  computeValidityPeriodLabel,
  ensureMandatoryPoTermsNote,
  getDefaultPoDeliveryLocation,
  getDefaultPoIncoterm,
  getDefaultQuotationOpeningText,
  getDefaultQuotationTerms,
  getDefaultRfqOpeningText,
  getDefaultSalesDeliveryLocation,
  getDefaultSalesIncoterm,
  getDefaultSalesOrderTerms,
  inheritTermsFromQuotation,
  mapCustomerToPaymentTerm,
  mapSupplierToPaymentTerm,
} from '../models/orderTerms';
import {
  computeAuditDiffEntries,
  formatAuditDiffDetails,
  type ProductImportRow,
  type SupplierImportRow,
} from '../models/erpUpgrades';
import {
  buildCatalogItemPayloadFromProduct,
  buildPublicCompanyProfile,
  computeMissingLegacyL1Categories,
  findMatchingCatalogItemForProduct,
  isCatalogItemOutOfSyncWithProduct,
  loadPublicCatalogCache,
  resolveUnifiedProductCategoryFields,
  savePublicCatalogCache,
  validateCatalogCategoryInput,
  validateCatalogItemInput,
} from '../models/catalogModel';
import { richHtmlToPlainText, sanitizeRichHtml } from '../models/richTextSanitizer';
import { compressCatalogPhotoWithStats } from '../utils/mediaUtils';
import { canAccessModule, hasPermission } from '../models/rbac';
import { createEmptyErpState, createInitialSeedState } from '../models/seedData';
import { remapSeedStateForCompany } from '../models/seedRemapper';
import {
  BLUEPRINT_CONSTRAINTS,
  type AccountCategory,
  type AccountingInvoice,
  type AccountingPeriod,
  type AccountingPeriodLock,
  type AppModule,
  type AuditLog,
  type CatalogBrand,
  type CatalogCategory,
  type CatalogItem,
  type CatalogVariation,
  type Category,
  type ChartAccount,
  type CompanySettings,
  type CurrencyCode,
  type Customer,
  type CustomerPriceTier,
  type ErpState,
  type GlAccountDetermination,
  type GoodsReceipt,
  type GoodsReceiptItem,
  type GoodsReturn,
  type GoodsReturnItem,
  type GoodsReturnType,
  type InventoryBatch,
  type InventoryBatchStatus,
  type InventoryCostLayer,
  type InventoryValuationMethod,
  type JournalEntry,
  type JournalEntryType,
  type JournalLine,
  type LandedCost,
  type LandedCostAllocationMethod,
  type LandedCostChargeLine,
  type LandedCostCreditAccountType,
  type MonthlyBudget,
  type NormalBalance,
  type OrderItem,
  type PartnerVerificationStatus,
  type PoStatus,
  type PostingPeriodStatus,
  type Product,
  type PurchaseOrder,
  type QuotationStatus,
  type SalesOrder,
  type SalesQuotation,
  type SoStatus,
  type StockMovement,
  type Supplier,
  type Uom,
  type UserProfile,
  type UserRole,
  type VendorRfq,
  type VendorRfqQuote,
  type Warehouse,
} from '../models/types';
import {
  appendInvoicePayment,
  appendPoLog,
  createImmutableRecord,
  deleteInvoicesWithPayments,
  deletePostingPeriodInSupabase,
  deletePurchaseOrdersWithLogs,
  deleteStorageFilesByUrls,
  deleteSupabaseMixedEntries,
  deleteSupabaseRecord,
  ensureAuthenticatedUserProfile,
  makeUuid,
  managePostingPeriodRpc,
  markNotificationReadInSupabase,
  markSeedCompletedInSupabase,
  postJournalAtomicRpc,
  recordInvoicePaymentAtomicRpc,
  recordStockMovementAtomicRpc,
  requestPasswordReset,
  resetTotalDatabaseInSupabase,
  saveAndPostLandedCostRpc,
  saveSupabaseRecord,
  seedInitialDataToSupabase,
  subscribeErpCollections,
  updateProductValuationMethodInSupabase,
  uploadCatalogImage,
  uploadFileToStorage,
  uploadPartnerDocument,
  uploadPodDocument,
  upsertGlDeterminationRpc,
  upsertInventoryCostLayerInSupabase,
  upsertPeriodOrBudget,
  type LogicalCollectionKey,
} from '../services/supabaseService';

export type AuthMode = 'loading' | 'unauthenticated' | 'supabase' | 'preview';

function makeId(_prefix?: string): string {
  return makeUuid();
}

export function useErpController() {
  const [authMode, setAuthMode] = useState<AuthMode>('loading');
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [activeModule, setActiveModule] = useState<AppModule>('dashboard');
  const [state, setState] = useState<ErpState>(() => createEmptyErpState());
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [seedingDatabase, setSeedingDatabase] = useState(false);
  const [snapshotReadyCompanyId, setSnapshotReadyCompanyId] = useState<string | null>(null);
  const authModeRef = useRef<AuthMode>('loading');
  const hydratingSessionRef = useRef<{ uid: string; promise: Promise<boolean> } | null>(null);
  const autoSeededCompaniesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    authModeRef.current = authMode;
  }, [authMode]);

  const activeCompanyId = currentUser?.companyId || state.settings.id || '';

  const hydrateSupabaseSession = useCallback(async (user: SupabaseUser): Promise<boolean> => {
    if (hydratingSessionRef.current?.uid === user.id) {
      return hydratingSessionRef.current.promise;
    }

    const run = (async (): Promise<boolean> => {
      setSupabaseUser(user);
      setAuthMode((prev) => (prev === 'preview' ? 'preview' : 'loading'));
      try {
        const resolvedEmail = user.email || '';
        if (!resolvedEmail.trim()) {
          await supabase.auth.signOut();
          setCurrentUser(null);
          setSupabaseUser(null);
          setAuthError('Email akun tidak terbaca dari sesi Supabase Auth. Silakan masuk ulang.');
          setAuthMode('unauthenticated');
          return false;
        }

        const profile = await ensureAuthenticatedUserProfile(user);
        if (!profile.active) {
          await supabase.auth.signOut();
          setCurrentUser(null);
          setSupabaseUser(null);
          setAuthError('Akun Anda saat ini nonaktif. Hubungi Direktur perusahaan Anda.');
          setAuthMode('unauthenticated');
          return false;
        }

        setAuthError(null);
        setAuthInfo(null);
        setCurrentUser(profile);
        setAuthMode('supabase');
        setAuthBusy(false);
        return true;
      } catch (err) {
        const friendly = formatSupabaseAuthErrorMessage(err);
        setAuthError(friendly);
        setCurrentUser(null);
        setAuthMode('unauthenticated');
        setAuthBusy(false);
        return false;
      } finally {
        if (hydratingSessionRef.current?.uid === user.id) {
          hydratingSessionRef.current = null;
        }
      }
    })();

    hydratingSessionRef.current = { uid: user.id, promise: run };
    return run;
  }, []);

  // Check ?autostart=1 for automated preview verification & handle Supabase Auth boot
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const seed = createInitialSeedState();
      const cachedPublic =
        window.localStorage?.getItem('domestiq_preview_catalog_customized') === '1'
          ? loadPublicCatalogCache()
          : null;
      setState(
        cachedPublic
          ? {
              ...seed,
              catalogCategories: cachedPublic.categories,
              catalogItems: cachedPublic.items,
            }
          : seed
      );
      setCurrentUser(seed.users[0]);
      setAuthMode('preview');
      return;
    }

    let cancelled = false;

    const bootTimeoutId = window.setTimeout(() => {
      if (cancelled) return;
      if (authModeRef.current === 'loading') {
        console.warn('[Domestiq Hub] Supabase Auth boot timeout — showing login screen');
        setAuthBusy(false);
        setSupabaseUser(null);
        setCurrentUser(null);
        setAuthMode('unauthenticated');
      }
    }, 12000);

    const initSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (cancelled || authModeRef.current === 'preview') return;
        if (error) {
          setAuthError(formatSupabaseAuthErrorMessage(error));
          setSupabaseUser(null);
          setCurrentUser(null);
          setAuthMode('unauthenticated');
          return;
        }
        if (data.session?.user) {
          await hydrateSupabaseSession(data.session.user);
        } else {
          setSupabaseUser(null);
          setCurrentUser(null);
          setAuthMode('unauthenticated');
        }
      } catch (err) {
        if (!cancelled) {
          setAuthError(formatSupabaseAuthErrorMessage(err));
          setSupabaseUser(null);
          setCurrentUser(null);
          setAuthMode('unauthenticated');
        }
      }
    };

    void initSession();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled || authModeRef.current === 'preview') return;
      if (session?.user) {
        void hydrateSupabaseSession(session.user);
      } else {
        setSupabaseUser(null);
        setCurrentUser(null);
        setAuthMode('unauthenticated');
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(bootTimeoutId);
      authListener.subscription.unsubscribe();
    };
  }, [hydrateSupabaseSession]);

  useEffect(() => {
    if (authMode !== 'supabase' || !supabaseUser || !currentUser?.companyId) {
      setSnapshotReadyCompanyId(null);
      return;
    }
    const companyId = currentUser.companyId;
    setSnapshotReadyCompanyId(null);
    setState((prev) => ({
      ...createEmptyErpState(),
      settings: { ...prev.settings, id: companyId },
    }));
    const includeUsers =
      currentUser.role === 'Direktur' || currentUser.role === 'Manager';
    const unsub = subscribeErpCollections(
      companyId,
      (partial) => {
        setState((prev) => ({
          ...prev,
          ...partial,
        }));
        setSnapshotReadyCompanyId(companyId);
      },
      (err) => {
        setAuthError(formatSupabaseAuthErrorMessage(err));
        toast.error('Terjadi gangguan izin RLS atau koneksi database Supabase.');
      },
      { includeUsers, currentUserUid: currentUser.uid }
    );
    return () => unsub();
  }, [authMode, currentUser, supabaseUser]);

  const seedInitialData = useCallback(async (): Promise<boolean> => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat memuat data awal ERP.');
      return false;
    }
    if (authMode !== 'supabase' || !activeCompanyId) {
      const seed = createInitialSeedState();
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('domestiq_preview_catalog_customized');
      }
      setState(seed);
      toast.success('Data awal ERP berhasil dimuat ke mode preview.');
      return true;
    }
    setSeedingDatabase(true);
    try {
      const seeded = await seedInitialDataToSupabase(
        activeCompanyId,
        currentUser.uid,
        state.settings
      );
      const remapped = remapSeedStateForCompany(
        createInitialSeedState(),
        activeCompanyId,
        currentUser.uid
      );
      if (seeded) {
        setState((prev) => ({
          ...remapped,
          users: prev.users,
          settings: {
            ...remapped.settings,
            companyName: prev.settings.companyName || remapped.settings.companyName,
            email: prev.settings.email || remapped.settings.email,
            initialSeedCompleted: true,
          },
        }));
        toast.success('Data awal ERP, CoA standar, & master data berhasil disimpan ke Supabase!');
      } else {
        toast.info('Database perusahaan Anda sudah memiliki data awal.');
      }
      return seeded;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengisi data awal ke Supabase.');
      return false;
    } finally {
      setSeedingDatabase(false);
    }
  }, [activeCompanyId, authMode, currentUser, state.settings]);

  useEffect(() => {
    if (
      authMode !== 'supabase' ||
      !currentUser ||
      currentUser.role !== 'Direktur' ||
      !activeCompanyId ||
      snapshotReadyCompanyId !== activeCompanyId
    ) {
      return;
    }
    if (state.settings.initialSeedCompleted) return;
    if (
      state.chartOfAccounts.length > 0 ||
      state.warehouses.length > 0 ||
      state.products.length > 0
    ) {
      return;
    }
    if (autoSeededCompaniesRef.current.has(activeCompanyId)) return;
    autoSeededCompaniesRef.current.add(activeCompanyId);
    void seedInitialData();
  }, [
    activeCompanyId,
    authMode,
    currentUser,
    seedInitialData,
    snapshotReadyCompanyId,
    state.chartOfAccounts.length,
    state.products.length,
    state.settings.initialSeedCompleted,
    state.warehouses.length,
  ]);

  const loginWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      const cleanEmail = normalizeUserEmail(email);
      if (!isValidEmailFormat(cleanEmail)) {
        const msg = 'Format email tidak valid.';
        setAuthError(msg);
        toast.error(msg);
        return false;
      }
      if (!password || password.length < 6) {
        const msg = 'Kata sandi minimal 6 karakter.';
        setAuthError(msg);
        toast.error(msg);
        return false;
      }
      setAuthBusy(true);
      setAuthError(null);
      setAuthInfo(null);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        if (!data.user) {
          throw new Error('Sesi pengguna tidak ditemukan.');
        }
        const ok = await hydrateSupabaseSession(data.user);
        if (ok) {
          toast.success('Berhasil masuk ke sistem ERP.');
        }
        return ok;
      } catch (err) {
        const msg = formatSupabaseAuthErrorMessage(err);
        setAuthError(msg);
        toast.error(msg);
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    [hydrateSupabaseSession]
  );

  const registerWithEmail = useCallback(
    async (input: {
      displayName: string;
      companyName: string;
      email: string;
      password: string;
    }): Promise<boolean> => {
      const cleanName = sanitizeString(input.displayName, 120);
      const cleanCompany = sanitizeString(input.companyName, 160) || 'PT Domestiq Hub Indonesia';
      const cleanEmail = normalizeUserEmail(input.email);
      if (cleanName.length < 2) {
        const msg = 'Nama lengkap minimal 2 karakter.';
        setAuthError(msg);
        toast.error(msg);
        return false;
      }
      if (!isValidEmailFormat(cleanEmail)) {
        const msg = 'Format email tidak valid.';
        setAuthError(msg);
        toast.error(msg);
        return false;
      }
      if (!input.password || input.password.length < 6) {
        const msg = 'Kata sandi minimal 6 karakter.';
        setAuthError(msg);
        toast.error(msg);
        return false;
      }
      setAuthBusy(true);
      setAuthError(null);
      setAuthInfo(null);
      try {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: input.password,
          options: {
            data: {
              display_name: cleanName,
              company_name: cleanCompany,
            },
          },
        });
        if (error) throw error;
        if (data.session && data.user) {
          const ok = await hydrateSupabaseSession(data.user);
          if (ok) {
            toast.success('Akun & workspace perusahaan berhasil dibuat!');
          }
          return ok;
        }
        const msg =
          'Pendaftaran berhasil! Silakan periksa kotak masuk email Anda untuk konfirmasi sebelum masuk.';
        setAuthInfo(msg);
        toast.success(msg);
        return true;
      } catch (err) {
        const msg = formatSupabaseAuthErrorMessage(err);
        setAuthError(msg);
        toast.error(msg);
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    [hydrateSupabaseSession]
  );

  const loginWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthInfo(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) throw error;
    } catch (err) {
      const msg = formatSupabaseAuthErrorMessage(err);
      setAuthError(msg);
      toast.error(msg);
      setAuthBusy(false);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    const cleanEmail = normalizeUserEmail(email);
    if (!isValidEmailFormat(cleanEmail)) {
      const msg = 'Format email tidak valid untuk reset kata sandi.';
      setAuthError(msg);
      toast.error(msg);
      return false;
    }
    setAuthBusy(true);
    setAuthError(null);
    setAuthInfo(null);
    try {
      await requestPasswordReset(cleanEmail);
      const info = `Tautan atur ulang kata sandi telah dikirim ke ${cleanEmail}. Periksa kotak masuk atau folder spam Anda.`;
      setAuthInfo(info);
      toast.success(info);
      return true;
    } catch (err) {
      const msg = formatSupabaseAuthErrorMessage(err);
      setAuthError(msg);
      toast.error(msg);
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const enterPreviewMode = useCallback((role: UserRole = 'Direktur') => {
    const seed = createInitialSeedState();
    const cachedPublic =
      typeof window !== 'undefined' &&
      window.localStorage?.getItem('domestiq_preview_catalog_customized') === '1'
        ? loadPublicCatalogCache()
        : null;
    const matched = seed.users.find((u) => u.role === role) || seed.users[0];
    setState(
      cachedPublic
        ? {
            ...seed,
            catalogCategories: cachedPublic.categories,
            catalogItems: cachedPublic.items,
          }
        : seed
    );
    setCurrentUser(matched);
    setAuthMode('preview');
    toast.success(`Masuk dalam Mode Preview sebagai ${matched.role}`);
  }, []);

  const switchPreviewRole = useCallback(
    (role: UserRole) => {
      if (authMode !== 'preview') return;
      const matched = state.users.find((u) => u.role === role);
      if (matched) {
        setCurrentUser(matched);
        toast.info(`Role aktif diganti ke ${role}`);
      }
    },
    [authMode, state.users]
  );

  const selectActiveModule = useCallback(
    (mod: AppModule) => {
      if (currentUser && !canAccessModule(currentUser.role, mod)) {
        setActiveModule('dashboard');
        return;
      }
      setActiveModule(mod);
    },
    [currentUser]
  );

  useEffect(() => {
    if (currentUser && !canAccessModule(currentUser.role, activeModule)) {
      setActiveModule('dashboard');
    }
  }, [currentUser, activeModule]);

  const logout = useCallback(async () => {
    if (authMode === 'supabase') {
      await supabase.auth.signOut();
    }
    setCurrentUser(null);
    setSupabaseUser(null);
    setState(createEmptyErpState());
    setAuthMode('unauthenticated');
    setActiveModule('dashboard');
  }, [authMode]);

  const recordAudit = useCallback(
    async (
      module: string,
      action: string,
      targetId?: string,
      targetLabel?: string,
      details?: string
    ) => {
      if (!currentUser) return;
      const entry: AuditLog = {
        id: makeId('aud'),
        module: sanitizeString(module, 48),
        action: sanitizeString(action, 120),
        targetId,
        targetLabel: targetLabel ? sanitizeString(targetLabel, 160) : undefined,
        actorId: currentUser.uid,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        details: details ? sanitizeString(details, 500) : undefined,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        auditLogs: [entry, ...prev.auditLogs],
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await createImmutableRecord('auditLogs', entry.id, { ...entry }, activeCompanyId);
        } catch (err) {
          console.warn('[Audit log insert warning]', err);
        }
      }
    },
    [activeCompanyId, authMode, currentUser]
  );

  const ensureSeedLocked = useCallback(async () => {
    if (!currentUser || state.settings.initialSeedCompleted) return;
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, initialSeedCompleted: true },
    }));
    if (authMode === 'supabase' && activeCompanyId) {
      await markSeedCompletedInSupabase(activeCompanyId, currentUser.uid);
    }
  }, [activeCompanyId, authMode, currentUser, state.settings.initialSeedCompleted]);

  const buildResolvedJournalEntry = useCallback(
    (params: {
      entryDate: string;
      journalType: JournalEntryType;
      referenceType?: string;
      referenceId?: string;
      referenceNumber?: string;
      description: string;
      rawLines: Array<{
        preferredAccountId: string;
        fallbackCode: string;
        fallbackName: string;
        debitIdr: number;
        creditIdr: number;
        memo?: string;
      }>;
      sequenceOffset?: number;
    }): JournalEntry | null => {
      if (!currentUser) return null;
      const resolvedLines: JournalLine[] = params.rawLines
        .filter((l) => Math.round(l.debitIdr) > 0 || Math.round(l.creditIdr) > 0)
        .map((l) => {
          const matched =
            state.chartOfAccounts.find((a) => a.id === l.preferredAccountId) ||
            state.chartOfAccounts.find((a) => a.code === l.fallbackCode);
          const cleanMemo = l.memo ? sanitizeString(l.memo, 160) : '';
          return {
            accountId: matched?.id || l.preferredAccountId,
            accountCode: matched?.code || l.fallbackCode,
            accountName: matched?.name || l.fallbackName,
            debitIdr: Math.max(0, Math.round(l.debitIdr)),
            creditIdr: Math.max(0, Math.round(l.creditIdr)),
            ...(cleanMemo ? { memo: cleanMemo } : {}),
          };
        });

      const validation = validateBalancedJournalLines(resolvedLines);
      if (!validation.valid) return null;

      const now = new Date().toISOString();
      const yearPrefix = `JRN-${(params.entryDate || '').slice(0, 4) || '2026'}-`;
      const nextBase = buildNextSequentialDocNumber(
        yearPrefix,
        state.journalEntries.map((j) => j.entryNumber),
        1
      );
      const baseSeq = Number(nextBase.slice(yearPrefix.length)) || 1;
      const seqNum = baseSeq + (params.sequenceOffset || 0);
      return {
        id: makeId('jrn'),
        entryNumber: `${yearPrefix}${String(seqNum).padStart(4, '0')}`,
        entryDate: params.entryDate,
        journalType: params.journalType,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        referenceNumber: params.referenceNumber,
        description: sanitizeString(params.description, 400),
        lines: resolvedLines,
        totalDebitIdr: validation.totalDebitIdr,
        totalCreditIdr: validation.totalCreditIdr,
        status: 'Posted',
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };
    },
    [currentUser, state.chartOfAccounts, state.journalEntries]
  );

  // =========================================================================
  // Master Data Actions
  // =========================================================================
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
      await recordAudit(
        'Master Data',
        input.isNew ? 'Registrasi Supplier' : 'Update Supplier',
        supplier.id,
        supplier.name,
        formatAuditDiffDetails(
          `Kategori: ${supplier.vendorCategory || '-'}, Status: ${supplier.verificationStatus}`,
          supplierDiffs
        )
      );
      toast.success(
        isAdmin
          ? `Supplier ${supplier.name} tersimpan (${supplier.verificationStatus}).`
          : `Supplier ${supplier.name} tersimpan dengan status Pending. Menunggu Approve Admin.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.settings.supplierCategories, state.suppliers]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.settings, state.suppliers]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.suppliers]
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
      await recordAudit(
        'Master Data',
        input.isNew ? 'Registrasi Buyer' : 'Update Buyer',
        customer.id,
        customer.name,
        formatAuditDiffDetails(
          `Skema: ${paymentScheme}, Status: ${customer.verificationStatus}, Limit: ${customer.creditLimit}`,
          buyerDiffs
        )
      );
      toast.success(
        isAdmin
          ? `Buyer ${customer.name} tersimpan (${customer.verificationStatus}).`
          : `Buyer ${customer.name} tersimpan (Status: Pending). Credit Limit menunggu persetujuan Admin.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.customers]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.customers]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.warehouses]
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
    [activeCompanyId, authMode, currentUser, state.categories]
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
    [activeCompanyId, authMode, currentUser, state.uoms]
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
        minStock: isService ? 0 : Math.max(0, Number(input.minStock) || 0),
        maxStock: isService ? 0 : Math.max(Number(input.minStock) || 0, Number(input.maxStock) || 0),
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

      const prevSnapshot = state.products;
      const prevCatalogSnapshot = state.catalogItems;
      setState((prev) => ({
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
      }));
      if (syncedCatalogItem && authMode === 'preview' && typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('domestiq_preview_catalog_customized', '1');
        } catch {
          // Ignore storage errors
        }
      }
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('products', product.id, { ...product }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({
            ...prev,
            products: prevSnapshot,
            catalogItems: prevCatalogSnapshot,
          }));
          toast.error(`Gagal menyimpan produk: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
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
              active: 'Status Aktif',
            }
          )
        : [];
      await recordAudit(
        'Master Data',
        input.isNew ? 'Tambah Produk' : 'Update Produk',
        product.id,
        product.sku,
        formatAuditDiffDetails(
          `${unifiedCat.categoryName ? `Kategori: ${unifiedCat.categoryName} · ` : ''}Harga Beli: ${product.buyPrice}, Harga Jual: ${product.sellPrice}`,
          prodDiffs
        )
      );
      toast.success(
        syncedCatalogItem
          ? `Produk ${product.sku} tersimpan & disinkronkan ke E-Katalog.`
          : `Produk ${product.sku} tersimpan.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.catalogCategories, state.catalogItems, state.categories, state.products]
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
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.products]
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
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.suppliers]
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
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.customers]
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
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.warehouses]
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
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.categories]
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
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.uoms]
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
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state]);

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
    [activeCompanyId, authMode, currentUser, recordAudit, state.users]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.users]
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
        toast.error(formatSupabaseAuthErrorMessage(err));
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
            minStock: row.isService ? 0 : Math.max(0, Number(row.minStock) || 0),
            maxStock: row.isService ? 0 : Math.max(100, Number(row.minStock) * 5 || 100),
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.catalogCategories, state.categories, state.products, state.uoms]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.suppliers]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.users]
  );

  // =========================================================================
  // Purchase Order Actions
  // =========================================================================
  const createPurchaseOrder = useCallback(
    async (input: {
      supplierId: string;
      warehouseId: string;
      currency: CurrencyCode;
      expectedDate: string;
      notes: string;
      paymentTerm?: string;
      paymentTermCustom?: string;
      incoterm?: string;
      deliveryLocation?: string;
      termsAndConditions?: string;
      items: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        isService?: boolean;
        productName?: string;
        sku?: string;
        uomCode?: string;
      }>;
      submitImmediately?: boolean;
      attachmentFile?: File | null;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Purchase Order.');
        return false;
      }
      if (input.items.length === 0 || input.items.length > BLUEPRINT_CONSTRAINTS.MAX_ORDER_ITEMS) {
        toast.error('PO harus memiliki 1-50 item.');
        return false;
      }
      const supplier =
        state.suppliers.find((s) => s.id === input.supplierId) || state.suppliers[0];
      const warehouse =
        state.warehouses.find((w) => w.id === input.warehouseId) || state.warehouses[0];
      if (!supplier || !warehouse) {
        toast.error('Supplier atau gudang tujuan belum tersedia di sistem.');
        return false;
      }

      const orderItems: OrderItem[] = [];
      const incomingItems =
        input.items.length > 0
          ? input.items
          : state.products[0]
          ? [
              {
                productId: state.products[0].id,
                qty: 10,
                unitPrice: state.products[0].buyPrice || 100000,
              },
            ]
          : [];

      for (const it of incomingItems) {
        const prod =
          state.products.find((p) => p.id === it.productId) ||
          (!it.isService && state.products.length > 0 ? state.products[0] : undefined);
        if (!prod && !it.isService) continue;
        const isService = Boolean(it.isService || prod?.isService);
        const manualName = sanitizeString(it.productName, 180).trim();
        if (!prod && isService && !manualName) {
          toast.error('Tuliskan nama / keterangan jasa pada baris Service.');
          return false;
        }
        const rawQty = Number(it.qty);
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          toast.error('Qty setiap item/jasa harus minimal 1.');
          return false;
        }
        const qty = Math.round(rawQty);
        const price = Math.max(0, Number(it.unitPrice) || 0);
        orderItems.push({
          productId: prod?.id || sanitizeString(it.productId, 128) || makeId('svc'),
          sku: prod?.sku || sanitizeString(it.sku, 40) || 'SRV-MANUAL',
          productName: prod?.name || manualName || 'Item Pembelian',
          uomCode: prod?.uomCode || sanitizeString(it.uomCode, 16) || 'PCS',
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid harus dipilih.');
        return false;
      }

      const vendorDefaultTerm = mapSupplierToPaymentTerm(supplier);
      const paymentTerm = sanitizeString(input.paymentTerm || vendorDefaultTerm.paymentTerm, 80) || 'TOP 30 Hari Kalender';
      const paymentTermCustom =
        paymentTerm === 'Custom'
          ? sanitizeString(input.paymentTermCustom || vendorDefaultTerm.paymentTermCustom, 120) || 'TOP 30 Hari Kalender'
          : '';
      const incoterm = sanitizeString(input.incoterm || getDefaultPoIncoterm(supplier), 80) || 'DDP - Franco Lokasi Pembeli';
      const deliveryLocation = sanitizeString(
        input.deliveryLocation ||
          getDefaultPoDeliveryLocation(incoterm, supplier, warehouse, state.settings) ||
          warehouse.name ||
          'Gudang Penerima',
        300
      );
      const termsAndConditions = sanitizeString(
        ensureMandatoryPoTermsNote(input.termsAndConditions),
        2000
      );

      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const totalAmountIdr = convertToIdr(
        totals.totalAmount,
        input.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const supCheck = validateSupplierForPurchaseOrder({
        supplier,
        totalAmountIdr,
      });
      if (!supCheck.allowed) {
        toast.error(supCheck.reason || 'Supplier belum terverifikasi untuk transaksi ini.');
        return false;
      }

      const attachmentUrls: string[] = [];
      if (input.attachmentFile) {
        try {
          const uploaded = await uploadPartnerDocument(
            input.attachmentFile,
            authMode === 'supabase' ? 'supabase' : 'preview',
            'po-documents',
            activeCompanyId
          );
          attachmentUrls.push(uploaded.url);
        } catch (uploadErr) {
          toast.error(
            uploadErr instanceof Error
              ? uploadErr.message
              : 'Gagal mengunggah dokumen pendukung PO.'
          );
          return false;
        }
      }

      const now = new Date().toISOString();
      const poId = makeId('po');
      const poNumber = buildNextSequentialDocNumber(
        'PO-2026-',
        state.purchaseOrders.map((p) => p.poNumber),
        92
      );
      const status: PoStatus = input.submitImmediately ? 'Submitted' : 'Draft';
      const approvalTierRequired: 'Manager' | 'Direktur' = requiresDirectorApproval(
        totalAmountIdr,
        state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
      )
        ? 'Direktur'
        : 'Manager';
      const initialLog = {
        id: makeId('log'),
        action: input.submitImmediately ? 'PO Dibuat & Diajukan Approval' : 'PO Dibuat (Draft)',
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        timestamp: now,
      };

      const newPo: PurchaseOrder = {
        id: poId,
        poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: input.currency,
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        status,
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        expectedDate: input.expectedDate || new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        paymentTerm,
        ...(paymentTermCustom ? { paymentTermCustom } : {}),
        incoterm,
        deliveryLocation,
        termsAndConditions,
        attachmentUrls,
        approvalTierRequired,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
        logs: [initialLog],
      };

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const poDoc = { ...newPo };
          delete (poDoc as any).logs;
          await saveSupabaseRecord('purchaseOrders', poId, poDoc, true, activeCompanyId);
          try {
            await appendPoLog(poId, initialLog, activeCompanyId);
          } catch (logErr) {
            console.warn('[PO log insert warning]', logErr);
          }
        } catch (dbErr) {
          console.error('[PO save error]', dbErr);
          toast.error(`Gagal menyimpan PO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      setState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.some((p) => p.id === poId)
          ? prev.purchaseOrders
          : [newPo, ...prev.purchaseOrders],
      }));
      try {
        await recordAudit('Procurement', `Buat ${poNumber}`, poId, poNumber, `Status: ${status}`);
      } catch (audErr) {
        console.warn('[Audit log warning]', audErr);
      }
      toast.success(`${poNumber} berhasil dibuat (${status}).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.products, state.purchaseOrders, state.settings, state.suppliers, state.warehouses]
  );

  const transitionPurchaseOrder = useCallback(
    async (poId: string, nextStatus: PoStatus, note?: string) => {
      if (!currentUser) return;
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) return;

      const poTotalIdr = convertToIdr(
        po.totalAmount,
        po.currency,
        po.exchangeRate || state.settings.defaultExchangeRateUsdIdr
      );
      const needsDirector =
        po.approvalTierRequired === 'Direktur' ||
        requiresDirectorApproval(
          poTotalIdr,
          state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
        );

      if (nextStatus === 'Approved by Manager') {
        if (!hasPermission(currentUser.role, 'po:approve')) {
          toast.error('Hanya Manager atau Direktur yang dapat menyetujui PO.');
          return;
        }
        if (needsDirector && !hasPermission(currentUser.role, 'director:approve')) {
          toast.error(
            `PO senilai ${poTotalIdr.toLocaleString('id-ID')} IDR melebihi batas otoritas Manager. Memerlukan persetujuan Direktur.`
          );
          return;
        }
      }
      if (nextStatus === 'Closed' && !hasPermission(currentUser.role, 'po:close')) {
        toast.error('Role Anda tidak memiliki izin menutup PO.');
        return;
      }
      if (['Submitted', 'Ordered', 'Cancelled'].includes(nextStatus) && !hasPermission(currentUser.role, 'po:create') && !hasPermission(currentUser.role, 'po:approve')) {
        toast.error('Akses ditolak untuk mengubah status PO.');
        return;
      }
      if (!canTransitionPoStatus(po.status, nextStatus)) {
        toast.error(`Transisi status dari ${po.status} ke ${nextStatus} tidak valid.`);
        return;
      }
      if (['Submitted', 'Approved by Manager', 'Ordered'].includes(nextStatus)) {
        const supplier = state.suppliers.find((s) => s.id === po.supplierId);
        if (supplier) {
          const supCheck = validateSupplierForPurchaseOrder({
            supplier,
            totalAmountIdr: poTotalIdr,
          });
          if (!supCheck.allowed) {
            toast.error(supCheck.reason || 'Supplier belum memenuhi syarat verifikasi Admin.');
            return;
          }
        }
      }

      const now = new Date().toISOString();
      const isDirectCompletion = nextStatus === 'Closed' || nextStatus === 'Fully Received';
      if (isDirectCompletion) {
        const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
        if (lockCheck.locked) {
          toast.error(
            `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat memposting GR/AP otomatis.`
          );
          return;
        }
      }

      const approvedBy = nextStatus === 'Approved by Manager' ? currentUser.uid : po.approvedBy;
      const directorApprovedBy =
        nextStatus === 'Approved by Manager' && needsDirector
          ? currentUser.uid
          : po.directorApprovedBy;

      const updatedProductsMap: Record<string, Record<string, number>> = {};
      const newMovements: StockMovement[] = [];
      let updatedItems = po.items;
      let autoFulfilledCount = 0;

      if (isDirectCompletion) {
        const workingStocks: Record<string, Record<string, number>> = {};
        updatedItems = po.items.map((item, idx) => {
          const remaining = Math.max(0, Number(item.qty || 0) - Number(item.fulfilledQty || 0));
          if (remaining <= 0) return item;
          autoFulfilledCount += 1;
          const prod = state.products.find((p) => p.id === item.productId);
          const isService = Boolean(item.isService || prod?.isService);
          if (!isService && prod) {
            const baseStocks = workingStocks[prod.id] || { ...prod.warehouseStocks };
            const beforeQty = baseStocks[po.warehouseId] ?? 0;
            const afterQty = beforeQty + remaining;
            workingStocks[prod.id] = {
              ...baseStocks,
              [po.warehouseId]: afterQty,
            };
            updatedProductsMap[prod.id] = workingStocks[prod.id];
            newMovements.push({
              id: makeId('mov'),
              movementNumber: `GR-${Date.now().toString().slice(-6)}-${idx + 1}`,
              type: 'GOODS_RECEIPT',
              referenceType: 'PO',
              referenceId: po.id,
              referenceNumber: po.poNumber,
              productId: prod.id,
              productSku: prod.sku,
              productName: prod.name,
              warehouseId: po.warehouseId,
              warehouseName: po.warehouseName,
              quantityDelta: remaining,
              beforeQty,
              afterQty,
              unitCost: item.unitPrice,
              notes: `Auto Goods Receipt (${nextStatus}) dari ${po.poNumber}`,
              createdBy: currentUser.uid,
              createdByName: currentUser.displayName,
              createdAt: now,
            });
          }
          return {
            ...item,
            fulfilledQty: item.qty,
          };
        });
      }

      const logEntry = {
        id: makeId('log'),
        action:
          nextStatus === 'Approved by Manager' && needsDirector
            ? 'Disetujui Direktur (Tier High-Value)'
            : autoFulfilledCount > 0
            ? `Status diubah ke ${nextStatus} (Auto-Fulfill ${autoFulfilledCount} item)`
            : `Status diubah ke ${nextStatus}`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        note: note ? sanitizeString(note, 400) : undefined,
        timestamp: now,
      };

      const existingAp = state.invoices.find(
        (inv) => inv.referenceOrderId === po.id && inv.ledgerType === 'AP'
      );
      let newApInvoice: AccountingInvoice | null = null;
      let autoJournal: JournalEntry | null = null;

      if (!existingAp && isDirectCompletion) {
        const supplier = state.suppliers.find((s) => s.id === po.supplierId);
        const subtotal = po.subtotal ?? 0;
        const totalAmount = po.totalAmount ?? 0;
        const dueDate = new Date(Date.now() + (supplier?.paymentTermDays ?? 30) * 86400000)
          .toISOString()
          .slice(0, 10);

        newApInvoice = {
          id: makeId('inv_ap'),
          invoiceNumber: `INV-AP-${Date.now().toString().slice(-6)}`,
          ledgerType: 'AP',
          counterpartyId: po.supplierId,
          counterpartyName: po.supplierName,
          referenceOrderId: po.id,
          referenceOrderNumber: po.poNumber,
          currency: po.currency,
          exchangeRate: po.exchangeRate || state.settings.defaultExchangeRateUsdIdr,
          totalAmount,
          paidAmount: 0,
          balanceDue: totalAmount,
          status: 'UNPAID',
          issueDate: now.slice(0, 10),
          dueDate,
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
          payments: [],
        };

        const fxRate = po.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
        const { stockSubtotal, serviceSubtotal } = splitOrderSubtotalByService(
          updatedItems,
          state.products
        );
        const {
          taxIdr,
          totalIdr: totalApIdr,
          stockSubtotalIdr,
          serviceSubtotalIdr,
        } = computeBalancedIdrSplit(
          subtotal,
          totalAmount,
          po.currency,
          fxRate,
          stockSubtotal,
          serviceSubtotal
        );
        const serviceNames = updatedItems
          .filter((it) => isServiceOrderItem(it, state.products))
          .map((it) => it.productName)
          .filter(Boolean);

        autoJournal = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Pembelian (AP)',
          referenceType: 'INVOICE_AP',
          referenceId: newApInvoice.id,
          referenceNumber: newApInvoice.invoiceNumber,
          description: `Closing / PO Received ${po.poNumber} — ${po.supplierName || 'Supplier'}`,
          rawLines: [
            {
              preferredAccountId: 'coa_1301',
              fallbackCode: '1301',
              fallbackName: 'Persediaan Barang Dagang',
              debitIdr: stockSubtotalIdr,
              creditIdr: 0,
              memo: `Persediaan PO ${po.poNumber}`,
            },
            {
              preferredAccountId: 'coa_6103',
              fallbackCode: '6103',
              fallbackName: 'Beban Ekspedisi & Pengiriman',
              debitIdr: serviceSubtotalIdr,
              creditIdr: 0,
              memo:
                serviceNames.length > 0
                  ? `${serviceNames.join(', ')} (${po.poNumber})`
                  : `Beban Jasa / Non-Stok (${po.poNumber})`,
            },
            ...(taxIdr > 0
              ? [
                  {
                    preferredAccountId: 'coa_1401',
                    fallbackCode: '1401',
                    fallbackName: 'PPN Masukan',
                    debitIdr: taxIdr,
                    creditIdr: 0,
                    memo: `PPN Masukan ${newApInvoice.invoiceNumber}`,
                  },
                ]
              : []),
            {
              preferredAccountId: 'coa_2101',
              fallbackCode: '2101',
              fallbackName: 'Hutang Usaha (AP)',
              debitIdr: 0,
              creditIdr: totalApIdr,
              memo: `Hutang ${po.supplierName || ''}`,
            },
          ],
        });
      }

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          updatedProductsMap[p.id] ? { ...p, warehouseStocks: updatedProductsMap[p.id], updatedAt: now } : p
        ),
        purchaseOrders: prev.purchaseOrders.map((p) =>
          p.id === poId
            ? {
                ...p,
                items: updatedItems,
                status: nextStatus,
                approvedBy,
                ...(directorApprovedBy ? { directorApprovedBy } : {}),
                updatedAt: now,
                logs: [...(p.logs || []), logEntry],
              }
            : p
        ),
        stockMovements: newMovements.length > 0 ? [...newMovements, ...prev.stockMovements] : prev.stockMovements,
        invoices: newApInvoice ? [newApInvoice, ...prev.invoices] : prev.invoices,
        journalEntries: autoJournal ? [autoJournal, ...prev.journalEntries] : prev.journalEntries,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const [pid, stocks] of Object.entries(updatedProductsMap)) {
            await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
          }
          for (const mov of newMovements) {
            await createImmutableRecord('stockMovements', mov.id, { ...mov }, activeCompanyId);
          }
          await saveSupabaseRecord(
            'purchaseOrders',
            poId,
            {
              items: updatedItems,
              status: nextStatus,
              approvedBy,
              ...(directorApprovedBy ? { directorApprovedBy } : {}),
            },
            false,
            activeCompanyId
          );
          await appendPoLog(poId, logEntry, activeCompanyId);
          if (newApInvoice) {
            const invPayload = { ...newApInvoice };
            delete (invPayload as any).payments;
            await saveSupabaseRecord('invoices', newApInvoice.id, invPayload, true, activeCompanyId);
          }
          if (autoJournal) {
            await saveSupabaseRecord('journalEntries', autoJournal.id, { ...autoJournal }, true, activeCompanyId);
          }
        } catch (dbErr) {
          console.error('[PO transition error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyinkronkan perubahan PO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit(
        'Procurement',
        `${po.poNumber} -> ${nextStatus}`,
        poId,
        po.poNumber,
        autoFulfilledCount > 0 ? `Auto-fulfill ${autoFulfilledCount} item & sinkron GR/AP/GL` : undefined
      );
      toast.success(
        newApInvoice
          ? `${po.poNumber} diperbarui ke ${nextStatus}. ${newMovements.length > 0 ? 'Stok, GR, ' : ''}AP (${newApInvoice.invoiceNumber}) & Jurnal GL tercatat otomatis.`
          : `${po.poNumber} diperbarui ke ${nextStatus}.`
      );
    },
    [activeCompanyId, authMode, buildResolvedJournalEntry, currentUser, recordAudit, state, state.invoices, state.periodClosings, state.products, state.purchaseOrders, state.settings.defaultExchangeRateUsdIdr, state.settings.managerApprovalLimitIdr, state.suppliers]
  );

  const deletePurchaseOrder = useCallback(
    async (poId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus Purchase Order.');
        return;
      }
      const target = state.purchaseOrders.find((p) => p.id === poId);
      if (!target) return;
      const prevSnap = state.purchaseOrders;
      setState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.filter((p) => p.id !== poId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deletePurchaseOrdersWithLogs([poId], activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, purchaseOrders: prevSnap }));
          toast.error(`Gagal menghapus Purchase Order: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Procurement', `Hapus ${target.poNumber}`, poId, target.poNumber, target.supplierName);
      toast.success(`Purchase Order ${target.poNumber} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.purchaseOrders]
  );

  const clearDummyPurchaseOrders = useCallback(async () => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat menghapus PO dummy.');
      return;
    }
    const expectedSeed =
      authMode === 'supabase' && activeCompanyId
        ? remapSeedStateForCompany(createInitialSeedState(), activeCompanyId, currentUser.uid)
        : createInitialSeedState();
    const targets = findSeededDummyOrderTargets(state, expectedSeed);
    if (targets.poIds.length === 0) {
      toast.info('Tidak ada PO dummy yang tersisa.');
      return;
    }
    const poSet = new Set(targets.poIds);
    const prevSnap = state.purchaseOrders;
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.filter((p) => !poSet.has(p.id)),
    }));
    if (authMode === 'supabase' && activeCompanyId) {
      try {
        await deletePurchaseOrdersWithLogs(targets.poIds, activeCompanyId);
      } catch (err) {
        setState((prev) => ({ ...prev, purchaseOrders: prevSnap }));
        toast.error(`Gagal menghapus PO dummy: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
        return;
      }
    }
    await ensureSeedLocked();
    await recordAudit(
      'Procurement',
      'Hapus Semua PO Dummy',
      'seed_cleanup_po',
      `${targets.poIds.length} PO dummy`
    );
    toast.success(`${targets.poIds.length} Purchase Order dummy berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state]);

  // =========================================================================
  // Inventory & Goods Receipt (from PO) -> Auto AP Invoice
  // =========================================================================
  const receiveGoodsFromPo = useCallback(
    async (
      poId: string,
      receivedQuantities: Record<string, number>,
      notes: string
    ) => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:receive')) {
        toast.error('Hanya Warehouse atau Direktur yang dapat melakukan Goods Receipt.');
        return;
      }
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) return;
      if (!['Approved by Manager', 'Ordered', 'Partially Received'].includes(po.status)) {
        toast.error('PO harus disetujui Manager / Ordered sebelum Goods Receipt.');
        return;
      }

      const now = new Date().toISOString();
      const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(`Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat memposting Goods Receipt & AP.`);
        return;
      }
      let receivedValueSubtotal = 0;
      let receivedStockSubtotal = 0;
      let receivedServiceSubtotal = 0;
      let receivedCount = 0;
      const receivedServiceNames: string[] = [];
      const newMovements: StockMovement[] = [];
      const updatedProductsMap: Record<string, Record<string, number>> = {};

      const fxRate = po.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
      const grpoId = makeId('grpo');
      const grpoNumber = buildNextSequentialDocNumber(
        'GRPO-2026-',
        (state.goodsReceipts || []).map((g) => g.grpoNumber),
        59
      );
      const grpoItems: GoodsReceiptItem[] = [];
      const newLayers: InventoryCostLayer[] = [];

      const updatedItems = po.items.map((item, idx) => {
        const lineKey = `line_${idx}`;
        const rawQty =
          receivedQuantities[lineKey] !== undefined
            ? receivedQuantities[lineKey]
            : receivedQuantities[item.productId];
        const qtyToReceive = Math.max(0, Number(rawQty || 0));
        const remaining = Math.max(0, item.qty - item.fulfilledQty);
        const actualReceive = Math.min(remaining, qtyToReceive);

        if (actualReceive > 0) {
          receivedCount += 1;
          const lineAmt = actualReceive * item.unitPrice;
          receivedValueSubtotal += lineAmt;
          const prod = state.products.find((p) => p.id === item.productId);
          const isService = Boolean(item.isService || prod?.isService);
          const grItemId = makeId('gri');
          grpoItems.push({
            id: grItemId,
            goodsReceiptId: grpoId,
            purchaseOrderId: po.id,
            poItemIndex: idx,
            productId: prod?.id || item.productId || null,
            sku: item.sku,
            productName: item.productName,
            uomCode: item.uomCode,
            isService,
            orderedQty: item.qty,
            receivedQty: actualReceive,
            invoicedQty: actualReceive,
            returnedQty: 0,
            unitPrice: item.unitPrice,
            lineTotal: Math.round(lineAmt * 100) / 100,
            landedCostIdr: 0,
            unitWeightKg: prod?.unitWeightKg ?? 1,
          });
          if (isService) {
            receivedServiceSubtotal += lineAmt;
            if (item.productName) receivedServiceNames.push(item.productName);
          } else {
            receivedStockSubtotal += lineAmt;
            if (prod) {
              const baseStocks = updatedProductsMap[prod.id] || { ...prod.warehouseStocks };
              const beforeQty = baseStocks[po.warehouseId] ?? 0;
              const afterQty = beforeQty + actualReceive;
              updatedProductsMap[prod.id] = {
                ...baseStocks,
                [po.warehouseId]: afterQty,
              };
              const unitCostIdr = convertToIdr(item.unitPrice, po.currency, fxRate);
              const totalCostIdr = Math.round(actualReceive * unitCostIdr * 100) / 100;
              newMovements.push({
                id: makeId('mov'),
                movementNumber: `GR-${Date.now().toString().slice(-6)}-${idx + 1}`,
                type: 'GOODS_RECEIPT',
                referenceType: 'PO',
                referenceId: po.id,
                referenceNumber: po.poNumber,
                productId: prod.id,
                productSku: prod.sku,
                productName: prod.name,
                warehouseId: po.warehouseId,
                warehouseName: po.warehouseName,
                quantityDelta: actualReceive,
                beforeQty,
                afterQty,
                unitCost: item.unitPrice,
                unitCostIdr,
                totalCostIdr,
                notes: sanitizeString(notes, 400) || `Goods Receipt (${grpoNumber}) dari ${po.poNumber}`,
                createdBy: currentUser.uid,
                createdByName: currentUser.displayName,
                createdAt: now,
              });
              newLayers.push(
                createCostLayerFromGrpoItem({
                  id: makeId('icl'),
                  product: prod,
                  warehouseId: po.warehouseId,
                  warehouseName: po.warehouseName,
                  goodsReceiptId: grpoId,
                  goodsReceiptItemId: grItemId,
                  sourceDocumentNumber: grpoNumber,
                  layerDate: now.slice(0, 10),
                  qty: actualReceive,
                  baseUnitCostIdr: unitCostIdr,
                  notes: `GRPO ${grpoNumber} (${po.poNumber})`,
                  createdBy: currentUser.uid,
                  createdAt: now,
                })
              );
            }
          }
        }
        return {
          ...item,
          fulfilledQty: item.fulfilledQty + actualReceive,
        };
      });

      if (receivedCount === 0) {
        toast.error('Masukkan minimal 1 kuantitas barang/jasa yang diterima.');
        return;
      }

      const allFulfilled = updatedItems.every((it) => it.fulfilledQty >= it.qty);
      const nextStatus: PoStatus = allFulfilled ? 'Fully Received' : 'Partially Received';
      const logEntry = {
        id: makeId('log'),
        action: `Goods Receipt (${nextStatus})`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        note: `${receivedCount} item diterima${newMovements.length > 0 ? ` ke ${po.warehouseName}` : ' (Service / Non-Stok)'}`,
        timestamp: now,
      };

      // Auto-create AP Invoice for the received batch
      const supplier = state.suppliers.find((s) => s.id === po.supplierId);
      const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
      const taxFactor = 1 + effectiveTaxRate / 100;
      const invoiceTax = Math.round(receivedValueSubtotal * (effectiveTaxRate / 100) * 100) / 100;
      const invoiceTotal = Math.round(receivedValueSubtotal * taxFactor * 100) / 100;
      const dueDate = new Date(Date.now() + (supplier?.paymentTermDays ?? 30) * 86400000)
        .toISOString()
        .slice(0, 10);

      const newGrpo: GoodsReceipt = {
        id: grpoId,
        grpoNumber,
        purchaseOrderId: po.id,
        purchaseOrderNumber: po.poNumber,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        warehouseId: po.warehouseId,
        warehouseName: po.warehouseName,
        currency: po.currency,
        exchangeRate: fxRate,
        receiptDate: now.slice(0, 10),
        status: 'Open',
        isPosted: true,
        items: grpoItems,
        subtotal: Math.round(receivedValueSubtotal * 100) / 100,
        taxAmount: invoiceTax,
        totalAmount: invoiceTotal,
        notes: sanitizeString(notes, 400) || `Goods Receipt ${po.poNumber}`,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        postedAt: now,
        createdAt: now,
        updatedAt: now,
      };

      const newApInvoice: AccountingInvoice = {
        id: makeId('inv_ap'),
        invoiceNumber: `INV-AP-${Date.now().toString().slice(-6)}`,
        ledgerType: 'AP',
        counterpartyId: po.supplierId,
        counterpartyName: po.supplierName,
        referenceOrderId: po.id,
        referenceOrderNumber: po.poNumber,
        currency: po.currency,
        exchangeRate: po.exchangeRate,
        totalAmount: invoiceTotal,
        paidAmount: 0,
        balanceDue: invoiceTotal,
        status: 'UNPAID',
        issueDate: now.slice(0, 10),
        dueDate,
        createdBy: currentUser.uid,
        createdAt: now,
        updatedAt: now,
        payments: [],
      };

      const subtotalIdr = convertToIdr(receivedValueSubtotal, po.currency, fxRate);
      const totalApIdr = convertToIdr(invoiceTotal, po.currency, fxRate);
      const taxIdr = Math.max(0, totalApIdr - subtotalIdr);
      let stockSubtotalIdr = convertToIdr(receivedStockSubtotal, po.currency, fxRate);
      let serviceSubtotalIdr = convertToIdr(receivedServiceSubtotal, po.currency, fxRate);
      if (stockSubtotalIdr + serviceSubtotalIdr !== subtotalIdr) {
        if (serviceSubtotalIdr > 0 && stockSubtotalIdr === 0) {
          serviceSubtotalIdr = subtotalIdr;
        } else {
          stockSubtotalIdr = Math.max(0, subtotalIdr - serviceSubtotalIdr);
        }
      }
      const serviceMemoSummary =
        receivedServiceNames.length > 0
          ? `${receivedServiceNames.join(', ')} (${po.poNumber})`
          : `Beban Operasional / Pengiriman (${po.poNumber})`;

      const autoJournal = buildResolvedJournalEntry({
        entryDate: now.slice(0, 10),
        journalType: 'Pembelian (AP)',
        referenceType: 'INVOICE_AP',
        referenceId: newApInvoice.id,
        referenceNumber: newApInvoice.invoiceNumber,
        description: `Goods Receipt ${po.poNumber} — ${po.supplierName || 'Supplier'}`,
        rawLines: [
          {
            preferredAccountId: 'coa_1301',
            fallbackCode: '1301',
            fallbackName: 'Persediaan Barang Dagang',
            debitIdr: stockSubtotalIdr,
            creditIdr: 0,
            memo: `Masuk stok ${po.warehouseName || ''}`,
          },
          {
            preferredAccountId: 'coa_6103',
            fallbackCode: '6103',
            fallbackName: 'Beban Ekspedisi & Pengiriman',
            debitIdr: serviceSubtotalIdr,
            creditIdr: 0,
            memo: serviceMemoSummary,
          },
          {
            preferredAccountId: 'coa_1401',
            fallbackCode: '1401',
            fallbackName: 'PPN Masukan',
            debitIdr: taxIdr,
            creditIdr: 0,
            memo: `PPN Masukan ${newApInvoice.invoiceNumber}`,
          },
          {
            preferredAccountId: 'coa_2101',
            fallbackCode: '2101',
            fallbackName: 'Hutang Usaha (AP)',
            debitIdr: 0,
            creditIdr: totalApIdr,
            memo: `Hutang ${po.supplierName || ''}`,
          },
        ],
      });

      const mergedLayers = [...(state.inventoryCostLayers || []), ...newLayers];
      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!updatedProductsMap[p.id]) return p;
          const nextAvg = recalculateProductMovingAvgCostIdr({
            product: p,
            costLayers: mergedLayers,
            usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
          });
          return {
            ...p,
            warehouseStocks: updatedProductsMap[p.id],
            movingAvgCostIdr: nextAvg,
            updatedAt: now,
          };
        }),
        purchaseOrders: prev.purchaseOrders.map((p) =>
          p.id === po.id
            ? { ...p, items: updatedItems, status: nextStatus, updatedAt: now, logs: [...(p.logs || []), logEntry] }
            : p
        ),
        goodsReceipts: [newGrpo, ...(prev.goodsReceipts || [])],
        inventoryCostLayers: mergedLayers,
        stockMovements: [...newMovements, ...prev.stockMovements],
        invoices: [newApInvoice, ...prev.invoices],
        journalEntries: autoJournal ? [autoJournal, ...prev.journalEntries] : prev.journalEntries,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const [pid, stocks] of Object.entries(updatedProductsMap)) {
            await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
          }
          for (const mov of newMovements) {
            await createImmutableRecord('stockMovements', mov.id, { ...mov }, activeCompanyId);
          }
          for (const layer of newLayers) {
            await upsertInventoryCostLayerInSupabase(layer, activeCompanyId);
          }
          await saveSupabaseRecord('purchaseOrders', po.id, { items: updatedItems, status: nextStatus }, false, activeCompanyId);
          await appendPoLog(po.id, logEntry, activeCompanyId);
          const invPayload = { ...newApInvoice };
          delete invPayload.payments;
          await saveSupabaseRecord('invoices', newApInvoice.id, invPayload, true, activeCompanyId);
          if (autoJournal) {
            await saveSupabaseRecord('journalEntries', autoJournal.id, { ...autoJournal }, true, activeCompanyId);
          }
        } catch (dbErr) {
          console.error('[Goods Receipt error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan Goods Receipt ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }

      await recordAudit(
        'Inventory',
        `Goods Receipt ${po.poNumber}`,
        po.id,
        po.poNumber,
        `GRPO ${grpoNumber} (${nextStatus}); ${newLayers.length} cost layer & AP ${newApInvoice.invoiceNumber} dibuat otomatis.`
      );
      toast.success(
        newMovements.length > 0
          ? `Goods Receipt ${grpoNumber} berhasil! Stok, Layer HPP, AP (${newApInvoice.invoiceNumber}) & Jurnal tercatat.`
          : `Penerimaan Service/Non-Stok berhasil! AP (${newApInvoice.invoiceNumber}) & Beban Operasional tercatat.`
      );
    },
    [activeCompanyId, authMode, buildResolvedJournalEntry, currentUser, recordAudit, state, state.goodsReceipts, state.inventoryCostLayers, state.periodClosings, state.products, state.purchaseOrders, state.settings, state.suppliers]
  );

  const issueGoods = useCallback(
    async (input: {
      productId: string;
      warehouseId: string;
      qty: number;
      notes: string;
      soId?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin Goods Issue.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const wh = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!prod || !wh) return false;
      if (prod.isService) {
        toast.error('Item bertipe Service / Non-Stok tidak memiliki mutasi stok gudang.');
        return false;
      }
      const beforeQty = prod.warehouseStocks[wh.id] ?? 0;
      const qty = Math.max(1, Number(input.qty));
      if (qty > beforeQty) {
        toast.error(`Stok tidak mencukupi di ${wh.name} (tersedia: ${beforeQty}).`);
        return false;
      }
      const afterQty = beforeQty - qty;
      const now = new Date().toISOString();
      const updatedStocks = { ...prod.warehouseStocks, [wh.id]: afterQty };
      const fallbackUnitIdr =
        (Number(prod.movingAvgCostIdr) || 0) > 0
          ? Number(prod.movingAvgCostIdr)
          : convertToIdr(prod.buyPrice, prod.currency, state.settings.defaultExchangeRateUsdIdr);

      const consumed = consumeInventoryCostLayers({
        layers: state.inventoryCostLayers || [],
        productId: prod.id,
        warehouseId: wh.id,
        qty,
        valuationMethod: prod.valuationMethod || 'MOVING_AVERAGE',
        fallbackUnitCostIdr: fallbackUnitIdr,
        updatedAt: now,
      });
      const nextAvg = recalculateProductMovingAvgCostIdr({
        product: prod,
        costLayers: consumed.updatedLayers,
        usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
      });

      const mov: StockMovement = {
        id: makeId('mov'),
        movementNumber: `GI-${Date.now().toString().slice(-6)}`,
        type: 'GOODS_ISSUE',
        referenceType: input.soId ? 'SO' : 'MANUAL',
        referenceId: input.soId,
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: wh.id,
        warehouseName: wh.name,
        quantityDelta: -qty,
        beforeQty,
        afterQty,
        unitCost: prod.buyPrice,
        unitCostIdr: consumed.unitCogsIdr,
        totalCostIdr: consumed.totalCogsIdr,
        ...(consumed.resolvedBatchNumber ? { batchNumber: consumed.resolvedBatchNumber } : {}),
        ...(consumed.resolvedSerialNumber ? { serialNumber: consumed.resolvedSerialNumber } : {}),
        notes: sanitizeString(input.notes, 400) || 'Goods Issue Manual',
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
      };
      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === prod.id ? { ...p, warehouseStocks: updatedStocks, movingAvgCostIdr: nextAvg, updatedAt: now } : p
        ),
        inventoryCostLayers: consumed.updatedLayers,
        stockMovements: [mov, ...prev.stockMovements],
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordStockMovementAtomicRpc({
            productId: prod.id,
            warehouseStocks: updatedStocks,
            movement: mov,
            companyId: activeCompanyId,
          });
          for (const layer of consumed.updatedLayers) {
            if (layer.productId === prod.id && layer.warehouseId === wh.id && layer.updatedAt === now) {
              await upsertInventoryCostLayerInSupabase(layer, activeCompanyId);
            }
          }
        } catch (err) {
          setState(prevSnapshot);
          toast.error(`Gagal menyimpan Goods Issue: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Inventory',
        `Goods Issue ${prod.sku}`,
        prod.id,
        prod.sku,
        `-${qty} ${prod.uomCode} dari ${wh.code} (HPP @ ${consumed.unitCogsIdr.toLocaleString('id-ID')})`
      );
      toast.success(`Goods Issue ${qty} ${prod.uomCode} ${prod.sku} berhasil.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state, state.inventoryCostLayers, state.products, state.settings.defaultExchangeRateUsdIdr, state.warehouses]
  );

  const transferStock = useCallback(
    async (input: {
      productId: string;
      fromWarehouseId: string;
      toWarehouseId: string;
      qty: number;
      notes: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin mutasi stok.');
        return false;
      }
      if (input.fromWarehouseId === input.toWarehouseId) {
        toast.error('Gudang asal dan tujuan harus berbeda.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const fromWh = state.warehouses.find((w) => w.id === input.fromWarehouseId);
      const toWh = state.warehouses.find((w) => w.id === input.toWarehouseId);
      if (!prod || !fromWh || !toWh) return false;
      if (prod.isService) {
        toast.error('Item bertipe Service / Non-Stok tidak memiliki stok gudang untuk ditransfer.');
        return false;
      }

      const beforeFrom = prod.warehouseStocks[fromWh.id] ?? 0;
      const beforeTo = prod.warehouseStocks[toWh.id] ?? 0;
      const qty = Math.max(1, Number(input.qty));
      if (qty > beforeFrom) {
        toast.error(`Stok di ${fromWh.name} hanya ${beforeFrom} ${prod.uomCode}.`);
        return false;
      }

      const now = new Date().toISOString();
      const updatedStocks = {
        ...prod.warehouseStocks,
        [fromWh.id]: beforeFrom - qty,
        [toWh.id]: beforeTo + qty,
      };
      const mov: StockMovement = {
        id: makeId('mov'),
        movementNumber: `TRF-${Date.now().toString().slice(-6)}`,
        type: 'TRANSFER',
        referenceType: 'MANUAL',
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: fromWh.id,
        warehouseName: fromWh.name,
        targetWarehouseId: toWh.id,
        targetWarehouseName: toWh.name,
        quantityDelta: -qty,
        beforeQty: beforeFrom,
        afterQty: beforeFrom - qty,
        notes: sanitizeString(input.notes, 400) || `Transfer ${fromWh.code} -> ${toWh.code}`,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
      };

      const prevTransferSnap = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === prod.id ? { ...p, warehouseStocks: updatedStocks, updatedAt: now } : p)),
        stockMovements: [mov, ...prev.stockMovements],
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordStockMovementAtomicRpc({
            productId: prod.id,
            warehouseStocks: updatedStocks,
            movement: mov,
            companyId: activeCompanyId,
          });
        } catch (err) {
          setState(prevTransferSnap);
          toast.error(`Gagal transfer stok: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit('Inventory', `Transfer ${prod.sku}`, prod.id, prod.sku, `${qty} ${prod.uomCode}: ${fromWh.code} -> ${toWh.code}`);
      toast.success(`Transfer ${qty} ${prod.uomCode} dari ${fromWh.code} ke ${toWh.code} berhasil.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state, state.products, state.warehouses]
  );

  const recordStockOpname = useCallback(
    async (input: {
      productId: string;
      warehouseId: string;
      countedQty: number;
      notes: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin Stock Opname.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const wh = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!prod || !wh) return false;
      if (prod.isService) {
        toast.error('Item bertipe Service / Non-Stok tidak memiliki stok untuk Stock Opname.');
        return false;
      }

      const beforeQty = prod.warehouseStocks[wh.id] ?? 0;
      const afterQty = Math.max(0, Number(input.countedQty) || 0);
      const delta = afterQty - beforeQty;
      const now = new Date().toISOString();
      const updatedStocks = { ...prod.warehouseStocks, [wh.id]: afterQty };

      const mov: StockMovement = {
        id: makeId('mov'),
        movementNumber: `OPN-${Date.now().toString().slice(-6)}`,
        type: 'STOCK_OPNAME',
        referenceType: 'OPNAME',
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: wh.id,
        warehouseName: wh.name,
        quantityDelta: delta,
        beforeQty,
        afterQty,
        notes: sanitizeString(input.notes, 400) || `Penyesuaian Stock Opname (${delta >= 0 ? '+' : ''}${delta})`,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
      };

      const prevOpnameSnap = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === prod.id ? { ...p, warehouseStocks: updatedStocks, updatedAt: now } : p)),
        stockMovements: [mov, ...prev.stockMovements],
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordStockMovementAtomicRpc({
            productId: prod.id,
            warehouseStocks: updatedStocks,
            movement: mov,
            companyId: activeCompanyId,
          });
        } catch (err) {
          setState(prevOpnameSnap);
          toast.error(`Gagal menyimpan Stock Opname: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit('Inventory', `Stock Opname ${prod.sku}`, prod.id, prod.sku, `${wh.code}: ${beforeQty} -> ${afterQty}`);
      toast.success(`Stock Opname ${prod.sku} di ${wh.code} diperbarui.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state, state.products, state.warehouses]
  );

  // =========================================================================
  // Sales Order & Delivery Actions
  // =========================================================================
  const createSalesOrder = useCallback(
    async (input: {
      customerId: string;
      warehouseId: string;
      currency: CurrencyCode;
      dueDate: string;
      notes: string;
      quotationId?: string;
      quotationNumber?: string;
      paymentTerm?: string;
      paymentTermCustom?: string;
      incoterm?: string;
      deliveryLocation?: string;
      termsAndConditions?: string;
      items: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        isService?: boolean;
        productName?: string;
        sku?: string;
        uomCode?: string;
      }>;
      confirmImmediately?: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Sales Order.');
        return false;
      }
      const customer = state.customers.find((c) => c.id === input.customerId);
      const warehouse = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!customer || !warehouse) return false;

      const orderItems: OrderItem[] = [];
      for (const it of input.items) {
        const prod = state.products.find((p) => p.id === it.productId);
        if (!prod && !it.isService) continue;
        const isService = Boolean(it.isService || prod?.isService);
        const manualName = sanitizeString(it.productName, 180).trim();
        if (!prod && isService && !manualName) {
          toast.error('Tuliskan nama / keterangan jasa pada baris Service.');
          return false;
        }
        const rawQty = Number(it.qty);
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          toast.error('Qty setiap item/jasa harus minimal 1.');
          return false;
        }
        const qty = Math.round(rawQty);
        const price = Math.max(0, Number(it.unitPrice) || 0);
        orderItems.push({
          productId: prod?.id || sanitizeString(it.productId, 128) || makeId('svc'),
          sku: prod?.sku || sanitizeString(it.sku, 40) || 'SRV-MANUAL',
          productName: prod?.name || manualName,
          uomCode: prod?.uomCode || sanitizeString(it.uomCode, 16) || 'JASA',
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid harus dipilih.');
        return false;
      }

      const defaultBuyerTerm = mapCustomerToPaymentTerm(customer);
      const paymentTerm = sanitizeString(input.paymentTerm || defaultBuyerTerm.paymentTerm, 80);
      const paymentTermCustom =
        paymentTerm === 'Custom'
          ? sanitizeString(input.paymentTermCustom || defaultBuyerTerm.paymentTermCustom, 120)
          : '';
      if (paymentTerm === 'Custom' && !paymentTermCustom) {
        toast.error('Isi keterangan Payment Term Custom.');
        return false;
      }
      const incoterm = sanitizeString(input.incoterm || getDefaultSalesIncoterm(), 80);
      const deliveryLocation = sanitizeString(
        input.deliveryLocation || getDefaultSalesDeliveryLocation(incoterm, customer, warehouse),
        300
      );
      if (!deliveryLocation) {
        toast.error('Lokasi pengiriman pada Terms & Conditions wajib diisi.');
        return false;
      }
      const termsAndConditions = sanitizeString(
        input.termsAndConditions || getDefaultSalesOrderTerms(),
        2000
      );

      const reservedInWh = computeWarehouseReservedByProduct(
        state.salesOrders,
        warehouse.id,
        state.products
      );
      const stockCheck = checkSoStockAvailability(
        orderItems,
        warehouse.id,
        state.products,
        reservedInWh
      );
      if (input.confirmImmediately && !stockCheck.sufficient) {
        toast.error('Stok tersedia (ATP) di gudang belum mencukupi setelah memperhitungkan reservasi SO aktif. Simpan sebagai Draft atau kurangi qty.');
        return false;
      }

      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const newOrderAmountIdr = convertToIdr(
        totals.totalAmount,
        input.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const openArIdr = computeOpenArForCustomerIdr(
        state.invoices,
        customer.id,
        state.settings.defaultExchangeRateUsdIdr
      );
      const buyerCheck = validateBuyerForSalesOrder({
        customer,
        newOrderAmountIdr,
        openArIdr,
      });
      if (!buyerCheck.allowed) {
        toast.error(buyerCheck.reason || 'Buyer belum memenuhi syarat verifikasi / Credit Limit.');
        return false;
      }

      const now = new Date().toISOString();
      const soId = makeId('so');
      const soNumber = buildNextSequentialDocNumber(
        'SO-2026-',
        state.salesOrders.map((s) => s.soNumber),
        160
      );
      const status: SoStatus = input.confirmImmediately ? 'Confirmed' : 'Draft';

      const newSo: SalesOrder = {
        id: soId,
        soNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: input.currency,
        status,
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        dueDate: input.dueDate,
        ...(input.quotationId ? { quotationId: sanitizeString(input.quotationId, 128) } : {}),
        ...(input.quotationNumber ? { quotationNumber: sanitizeString(input.quotationNumber, 48) } : {}),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        paymentTerm,
        ...(paymentTermCustom ? { paymentTermCustom } : {}),
        incoterm,
        deliveryLocation,
        termsAndConditions,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesOrders', soId, { ...newSo }, true, activeCompanyId);
        } catch (dbErr) {
          console.error('[SO save error]', dbErr);
          toast.error(
            `Gagal menyimpan Sales Order ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      setState((prev) => ({
        ...prev,
        salesOrders: prev.salesOrders.some((s) => s.id === soId)
          ? prev.salesOrders
          : [newSo, ...prev.salesOrders],
      }));
      try {
        await recordAudit('Sales', `Buat ${soNumber}`, soId, soNumber, `Customer: ${customer.name}`);
      } catch (audErr) {
        console.warn('[SO audit warning]', audErr);
      }
      toast.success(`${soNumber} berhasil dibuat (${status}).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.customers, state.invoices, state.products, state.salesOrders, state.settings, state.warehouses]
  );

  const transitionSalesOrder = useCallback(
    async (soId: string, nextStatus: SoStatus) => {
      if (!currentUser) return;
      const so = state.salesOrders.find((s) => s.id === soId);
      if (!so) return;
      if (!canTransitionSoStatus(so.status, nextStatus)) {
        toast.error(`Transisi ${so.status} -> ${nextStatus} tidak valid.`);
        return;
      }
      if (nextStatus === 'Confirmed' && !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Akses ditolak.');
        return;
      }
      if (['Invoiced', 'Closed'].includes(nextStatus) && !hasPermission(currentUser.role, 'accounting:write') && !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Akses ditolak.');
        return;
      }
      if (nextStatus === 'Confirmed') {
        const reservedForOthers = computeWarehouseReservedByProduct(
          state.salesOrders,
          so.warehouseId,
          state.products,
          so.id
        );
        const stockCheck = checkSoStockAvailability(
          so.items,
          so.warehouseId,
          state.products,
          reservedForOthers
        );
        if (!stockCheck.sufficient) {
          toast.error(
            'Stok tersedia (ATP) di gudang tidak cukup untuk mengonfirmasi SO ini (mempertimbangkan reservasi SO aktif lain).'
          );
          return;
        }
      }
      if (nextStatus === 'Confirmed' || nextStatus === 'Invoiced') {
        const customer = state.customers.find((c) => c.id === so.customerId);
        if (customer) {
          const newOrderAmountIdr = convertToIdr(
            so.totalAmount,
            so.currency,
            state.settings.defaultExchangeRateUsdIdr
          );
          const openArIdr = computeOpenArForCustomerIdr(
            state.invoices,
            customer.id,
            state.settings.defaultExchangeRateUsdIdr
          );
          const buyerCheck = validateBuyerForSalesOrder({
            customer,
            newOrderAmountIdr,
            openArIdr,
          });
          if (!buyerCheck.allowed) {
            toast.error(buyerCheck.reason || 'Buyer belum memenuhi syarat verifikasi / Credit Limit.');
            return;
          }
        }
      }

      const now = new Date().toISOString();
      if (nextStatus === 'Invoiced') {
        const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
        if (lockCheck.locked) {
          toast.error(`Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat menerbitkan Invoice AR & Jurnal.`);
          return;
        }
      }
      const existingAr = state.invoices.find(
        (inv) =>
          inv.ledgerType === 'AR' &&
          (inv.referenceOrderId === so.id ||
            (so.invoiceNumber && inv.invoiceNumber === so.invoiceNumber))
      );
      let invoiceNumber = so.invoiceNumber || existingAr?.invoiceNumber;
      let createdInvoice: AccountingInvoice | null = null;

      if (nextStatus === 'Invoiced' && !existingAr && !so.invoiceNumber) {
        invoiceNumber = `INV-AR-${Date.now().toString().slice(-6)}`;
        createdInvoice = {
          id: makeId('inv_ar'),
          invoiceNumber,
          ledgerType: 'AR',
          counterpartyId: so.customerId,
          counterpartyName: so.customerName,
          referenceOrderId: so.id,
          referenceOrderNumber: so.soNumber,
          currency: so.currency,
          exchangeRate: state.settings.defaultExchangeRateUsdIdr,
          totalAmount: so.totalAmount,
          paidAmount: 0,
          balanceDue: so.totalAmount,
          status: 'UNPAID',
          issueDate: now.slice(0, 10),
          dueDate: so.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
          payments: [],
        };
      }

      const autoJournals: JournalEntry[] = [];
      if (createdInvoice) {
        const fxRate = state.settings.defaultExchangeRateUsdIdr;
        const totalArIdr = convertToIdr(so.totalAmount, so.currency, fxRate);
        const subtotalIdr = convertToIdr(so.subtotal ?? so.totalAmount, so.currency, fxRate);
        const ppnOutIdr = Math.max(0, totalArIdr - subtotalIdr);
        const { stockSubtotal: stockOrigin, serviceSubtotal: serviceOrigin } = splitOrderSubtotalByService(
          so.items,
          state.products
        );
        let stockSubtotalIdr = convertToIdr(stockOrigin, so.currency, fxRate);
        let serviceSubtotalIdr = convertToIdr(serviceOrigin, so.currency, fxRate);
        if (stockSubtotalIdr + serviceSubtotalIdr !== subtotalIdr) {
          if (serviceSubtotalIdr > 0 && stockSubtotalIdr === 0) {
            serviceSubtotalIdr = subtotalIdr;
          } else {
            stockSubtotalIdr = Math.max(0, subtotalIdr - serviceSubtotalIdr);
          }
        }

        const soServiceNames = so.items
          .filter((it) => isServiceOrderItem(it, state.products))
          .map((it) => it.productName)
          .filter(Boolean);
        const soServiceMemo =
          soServiceNames.length > 0
            ? `Jasa / Non-Stok: ${soServiceNames.join(', ')} (${so.soNumber})`
            : `Tagihan Jasa / Non-Stok (${so.soNumber})`;

        const arJournal = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Penjualan (AR)',
          referenceType: 'INVOICE_AR',
          referenceId: createdInvoice.id,
          referenceNumber: createdInvoice.invoiceNumber,
          description: `Penagihan Penjualan ${so.soNumber} — ${so.customerName || 'Customer'}`,
          rawLines: [
            {
              preferredAccountId: 'coa_1201',
              fallbackCode: '1201',
              fallbackName: 'Piutang Usaha (AR)',
              debitIdr: totalArIdr,
              creditIdr: 0,
              memo: `Piutang ${so.customerName || ''}`,
            },
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: 0,
              creditIdr: stockSubtotalIdr,
              memo: `Pendapatan Penjualan ${so.soNumber}`,
            },
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: 0,
              creditIdr: serviceSubtotalIdr,
              memo: soServiceMemo,
            },
            {
              preferredAccountId: 'coa_2201',
              fallbackCode: '2201',
              fallbackName: 'PPN Keluaran',
              debitIdr: 0,
              creditIdr: ppnOutIdr,
              memo: `PPN Keluaran ${createdInvoice.invoiceNumber}`,
            },
          ],
        });
        if (arJournal) autoJournals.push(arJournal);

        const cogsIdr = so.items.reduce((sum, it) => {
          if (isServiceOrderItem(it, state.products)) return sum;
          const prod = state.products.find((p) => p.id === it.productId);
          if (!prod) return sum;
          const effectiveQty = it.fulfilledQty > 0 ? it.fulfilledQty : it.qty;
          return sum + effectiveQty * convertToIdr(prod.buyPrice, prod.currency, fxRate);
        }, 0);
        if (cogsIdr > 0) {
          const cogsJournal = buildResolvedJournalEntry({
            entryDate: now.slice(0, 10),
            journalType: 'Penjualan (AR)',
            referenceType: 'SO',
            referenceId: so.id,
            referenceNumber: so.soNumber,
            description: `Pengakuan Harga Pokok Penjualan ${so.soNumber}`,
            sequenceOffset: 1,
            rawLines: [
              {
                preferredAccountId: 'coa_5101',
                fallbackCode: '5101',
                fallbackName: 'Harga Pokok Penjualan (HPP)',
                debitIdr: cogsIdr,
                creditIdr: 0,
                memo: `HPP ${so.soNumber}`,
              },
              {
                preferredAccountId: 'coa_1301',
                fallbackCode: '1301',
                fallbackName: 'Persediaan Barang Dagang',
                debitIdr: 0,
                creditIdr: cogsIdr,
                memo: `Keluar persediaan ${so.soNumber}`,
              },
            ],
          });
          if (cogsJournal) autoJournals.push(cogsJournal);
        }
      }

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        salesOrders: prev.salesOrders.map((s) =>
          s.id === soId ? { ...s, status: nextStatus, invoiceNumber, updatedAt: now } : s
        ),
        invoices: createdInvoice ? [createdInvoice, ...prev.invoices] : prev.invoices,
        journalEntries: autoJournals.length > 0 ? [...autoJournals, ...prev.journalEntries] : prev.journalEntries,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesOrders', soId, { status: nextStatus, invoiceNumber }, false, activeCompanyId);
          if (createdInvoice) {
            const invPayload = { ...createdInvoice };
            delete invPayload.payments;
            await saveSupabaseRecord('invoices', createdInvoice.id, invPayload, true, activeCompanyId);
          }
          for (const jrn of autoJournals) {
            await saveSupabaseRecord('journalEntries', jrn.id, { ...jrn }, true, activeCompanyId);
          }
        } catch (dbErr) {
          console.error('[SO transition error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan perubahan SO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit('Sales', `${so.soNumber} -> ${nextStatus}`, so.id, so.soNumber);
      toast.success(`${so.soNumber} diperbarui ke ${nextStatus}.`);
    },
    [activeCompanyId, authMode, buildResolvedJournalEntry, currentUser, recordAudit, state, state.customers, state.invoices, state.periodClosings, state.products, state.salesOrders, state.settings.defaultExchangeRateUsdIdr]
  );

  const deliverSalesOrder = useCallback(
    async (
      soId: string,
      deliverQuantities: Record<string, number>,
      notes: string,
      pod?: { receiverName?: string; file?: File | null }
    ) => {
      if (!currentUser || (!hasPermission(currentUser.role, 'so:deliver') && !hasPermission(currentUser.role, 'so:create'))) {
        toast.error('Role Anda tidak memiliki izin pengiriman Sales Order.');
        return;
      }
      const so = state.salesOrders.find((s) => s.id === soId);
      if (!so || !['Confirmed', 'Partially Delivered'].includes(so.status)) {
        toast.error('SO harus Confirmed sebelum pengiriman.');
        return;
      }

      const now = new Date().toISOString();
      let podImageUrl = so.podImageUrl;
      let podFileName = so.podFileName;
      const podReceiverName = sanitizeString(pod?.receiverName, 120) || so.podReceiverName;

      if (pod?.file) {
        try {
          const uploaded = await uploadPodDocument(
            pod.file,
            authMode === 'supabase' ? 'supabase' : 'preview',
            activeCompanyId
          );
          podImageUrl = uploaded.url;
          podFileName = uploaded.fileName;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Gagal mengunggah dokumen e-POD.');
          return;
        }
      }
      const podTimestamp =
        pod?.receiverName || pod?.file ? now.slice(0, 16).replace('T', ' ') : so.podTimestamp;

      const newMovements: StockMovement[] = [];
      const updatedStocksMap: Record<string, Record<string, number>> = {};
      let workingLayers = [...(state.inventoryCostLayers || [])];
      let deliveredLineCount = 0;
      let shortageError: string | null = null;

      const updatedItems = so.items.map((item, idx) => {
        if (shortageError) return item;
        const lineKey = `line_${idx}`;
        const rawQty =
          deliverQuantities[lineKey] !== undefined
            ? deliverQuantities[lineKey]
            : deliverQuantities[item.productId];
        const reqQty = Math.max(0, Number(rawQty || 0));
        const remaining = Math.max(0, item.qty - item.fulfilledQty);
        const actual = Math.min(remaining, reqQty);
        if (actual <= 0) return item;

        const prod = state.products.find((p) => p.id === item.productId);
        const isService = Boolean(item.isService || prod?.isService);
        if (!prod && !isService) return item;
        deliveredLineCount += 1;
        if (!isService && prod) {
          const baseStocks = updatedStocksMap[prod.id] || { ...prod.warehouseStocks };
          const available = baseStocks[so.warehouseId] ?? 0;
          if (actual > available) {
            shortageError = `Stok ${prod.sku} di ${so.warehouseName} tidak mencukupi (tersedia: ${available}).`;
            return item;
          }
          const afterQty = available - actual;
          updatedStocksMap[prod.id] = {
            ...baseStocks,
            [so.warehouseId]: afterQty,
          };
          const fallbackUnitIdr =
            (Number(prod.movingAvgCostIdr) || 0) > 0
              ? Number(prod.movingAvgCostIdr)
              : convertToIdr(prod.buyPrice, prod.currency, state.settings.defaultExchangeRateUsdIdr);
          const consumed = consumeInventoryCostLayers({
            layers: workingLayers,
            productId: prod.id,
            warehouseId: so.warehouseId,
            qty: actual,
            valuationMethod: prod.valuationMethod || 'MOVING_AVERAGE',
            fallbackUnitCostIdr: fallbackUnitIdr,
            updatedAt: now,
          });
          workingLayers = consumed.updatedLayers;

          newMovements.push({
            id: makeId('mov'),
            movementNumber: `GI-${Date.now().toString().slice(-6)}-${idx + 1}`,
            type: 'GOODS_ISSUE',
            referenceType: 'SO',
            referenceId: so.id,
            referenceNumber: so.soNumber,
            productId: prod.id,
            productSku: prod.sku,
            productName: prod.name,
            warehouseId: so.warehouseId,
            warehouseName: so.warehouseName,
            quantityDelta: -actual,
            beforeQty: available,
            afterQty,
            unitCost: prod.buyPrice,
            unitCostIdr: consumed.unitCogsIdr,
            totalCostIdr: consumed.totalCogsIdr,
            ...(consumed.resolvedBatchNumber ? { batchNumber: consumed.resolvedBatchNumber } : {}),
            ...(consumed.resolvedSerialNumber ? { serialNumber: consumed.resolvedSerialNumber } : {}),
            notes: sanitizeString(notes, 400) || `Pengiriman ${so.soNumber}`,
            createdBy: currentUser.uid,
            createdByName: currentUser.displayName,
            createdAt: now,
          });
        }

        return {
          ...item,
          fulfilledQty: item.fulfilledQty + actual,
        };
      });

      if (shortageError) {
        toast.error(shortageError);
        return;
      }

      if (deliveredLineCount === 0) {
        toast.error('Masukkan minimal 1 kuantitas pengiriman.');
        return;
      }

      const allDelivered = updatedItems.every((i) => i.fulfilledQty >= i.qty);
      const nextStatus: SoStatus = allDelivered ? 'Fully Delivered' : 'Partially Delivered';
      const podPatch = {
        ...(podImageUrl ? { podImageUrl, podFileName } : {}),
        ...(podReceiverName ? { podReceiverName } : {}),
        ...(podTimestamp ? { podTimestamp } : {}),
      };

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!updatedStocksMap[p.id]) return p;
          const nextAvg = recalculateProductMovingAvgCostIdr({
            product: p,
            costLayers: workingLayers,
            usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
          });
          return {
            ...p,
            warehouseStocks: updatedStocksMap[p.id],
            movingAvgCostIdr: nextAvg,
            updatedAt: now,
          };
        }),
        inventoryCostLayers: workingLayers,
        salesOrders: prev.salesOrders.map((s) =>
          s.id === so.id ? { ...s, items: updatedItems, status: nextStatus, ...podPatch, updatedAt: now } : s
        ),
        stockMovements: [...newMovements, ...prev.stockMovements],
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const [pid, stocks] of Object.entries(updatedStocksMap)) {
            await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
          }
          for (const mov of newMovements) {
            await createImmutableRecord('stockMovements', mov.id, { ...mov }, activeCompanyId);
          }
          for (const layer of workingLayers) {
            if (layer.updatedAt === now) {
              await upsertInventoryCostLayerInSupabase(layer, activeCompanyId);
            }
          }
          await saveSupabaseRecord('salesOrders', so.id, { items: updatedItems, status: nextStatus, ...podPatch }, false, activeCompanyId);
        } catch (dbErr) {
          console.error('[SO deliver error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan pengiriman SO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit('Sales', `Pengiriman ${so.soNumber}`, so.id, so.soNumber, `Status: ${nextStatus}${podReceiverName ? `; Penerima e-POD: ${podReceiverName}` : ''}`);
      toast.success(`Pengiriman ${so.soNumber} tercatat (${nextStatus}).`);
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state, state.inventoryCostLayers, state.products, state.salesOrders, state.settings.defaultExchangeRateUsdIdr]
  );

  const deleteSalesOrder = useCallback(
    async (soId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus Sales Order.');
        return;
      }
      const target = state.salesOrders.find((s) => s.id === soId);
      if (!target) return;
      const prevSnap = state.salesOrders;
      setState((prev) => ({
        ...prev,
        salesOrders: prev.salesOrders.filter((s) => s.id !== soId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('salesOrders', soId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesOrders: prevSnap }));
          toast.error(`Gagal menghapus Sales Order: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Sales', `Hapus ${target.soNumber}`, soId, target.soNumber, target.customerName);
      toast.success(`Sales Order ${target.soNumber} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.salesOrders]
  );

  const clearDummySalesOrders = useCallback(async () => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat menghapus SO dummy.');
      return;
    }
    const expectedSeed =
      authMode === 'supabase' && activeCompanyId
        ? remapSeedStateForCompany(createInitialSeedState(), activeCompanyId, currentUser.uid)
        : createInitialSeedState();
    const targets = findSeededDummyOrderTargets(state, expectedSeed);
    if (targets.soIds.length === 0) {
      toast.info('Tidak ada SO dummy yang tersisa.');
      return;
    }
    const soSet = new Set(targets.soIds);
    const prevSnap = state.salesOrders;
    setState((prev) => ({
      ...prev,
      salesOrders: prev.salesOrders.filter((s) => !soSet.has(s.id)),
    }));
    if (authMode === 'supabase' && activeCompanyId) {
      try {
        await deleteSupabaseMixedEntries(
          targets.soIds.map((id) => ({ col: 'salesOrders' as const, id })),
          activeCompanyId
        );
      } catch (err) {
        setState((prev) => ({ ...prev, salesOrders: prevSnap }));
        toast.error(`Gagal menghapus SO dummy: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
        return;
      }
    }
    await ensureSeedLocked();
    await recordAudit(
      'Sales',
      'Hapus Semua SO Dummy',
      'seed_cleanup_so',
      `${targets.soIds.length} SO dummy`
    );
    toast.success(`${targets.soIds.length} Sales Order dummy berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state]);

  // =========================================================================
  // Accounting & General Ledger (Buku Besar) Actions
  // =========================================================================
  const recordInvoicePayment = useCallback(
    async (
      invoiceId: string,
      input: {
        amount: number;
        paymentMethod: string;
        cashBankAccountId?: string;
        referenceNo: string;
        notes: string;
      }
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin pencatatan pembayaran.');
        return false;
      }
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv) return false;
      const payAmt = Math.max(0, Number(input.amount) || 0);
      if (payAmt <= 0 || payAmt > inv.balanceDue + 0.01) {
        toast.error('Nominal pembayaran harus > 0 dan tidak melebihi sisa tagihan.');
        return false;
      }

      const now = new Date().toISOString();
      const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(`Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat mencatat pembayaran.`);
        return false;
      }
      const fxRate = inv.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
      const payIdr = convertToIdr(payAmt, inv.currency, fxRate);

      if (inv.ledgerType === 'AP') {
        const supplier = state.suppliers.find((s) => s.id === inv.counterpartyId);
        const payCheck = validateSupplierForPayment({
          supplier,
          payAmountIdr: payIdr,
        });
        if (!payCheck.allowed) {
          toast.error(payCheck.reason || 'Pembayaran ke Supplier ditahan sebelum Approve Admin.');
          return false;
        }
      }

      const newPaid = Math.min(inv.totalAmount, inv.paidAmount + payAmt);
      const { balanceDue, status } = computeInvoiceStatus(inv.totalAmount, newPaid, inv.dueDate);

      const resolvedCashAcc =
        (input.cashBankAccountId
          ? state.chartOfAccounts.find((a) => a.id === input.cashBankAccountId)
          : undefined) ||
        state.chartOfAccounts.find(
          (a) => a.id === pickCashBankAccountId(input.paymentMethod, state.chartOfAccounts)
        );
      const cashBankId =
        resolvedCashAcc?.id || pickCashBankAccountId(input.paymentMethod, state.chartOfAccounts);
      const cashBankCode =
        resolvedCashAcc?.code ||
        (cashBankId === 'coa_1101' ? '1101' : cashBankId === 'coa_1103' ? '1103' : '1102');
      const cashBankName =
        resolvedCashAcc?.name ||
        (cashBankId === 'coa_1101'
          ? 'Kas Kecil Operasional'
          : cashBankId === 'coa_1103'
            ? 'Bank BCA Operasional'
            : 'Bank Mandiri Korporat');

      const payment = {
        id: makeId('pay'),
        amount: payAmt,
        currency: inv.currency,
        exchangeRate: fxRate,
        paymentMethod: sanitizeString(input.paymentMethod, 120),
        referenceNo: sanitizeString(input.referenceNo, 80),
        notes: sanitizeString(input.notes, 300),
        recordedBy: currentUser.uid,
        recordedByName: currentUser.displayName,
        paidAt: now,
      };

      const paymentJournal = buildResolvedJournalEntry({
        entryDate: now.slice(0, 10),
        journalType: 'Kas & Bank',
        referenceType: inv.ledgerType === 'AP' ? 'PAYMENT_AP' : 'PAYMENT_AR',
        referenceId: inv.id,
        referenceNumber: payment.referenceNo || inv.invoiceNumber,
        description:
          inv.ledgerType === 'AP'
            ? `Pembayaran Hutang ${inv.invoiceNumber} ke ${inv.counterpartyName || 'Supplier'}`
            : `Penerimaan Piutang ${inv.invoiceNumber} dari ${inv.counterpartyName || 'Customer'}`,
        rawLines:
          inv.ledgerType === 'AP'
            ? [
                {
                  preferredAccountId: 'coa_2101',
                  fallbackCode: '2101',
                  fallbackName: 'Hutang Usaha (AP)',
                  debitIdr: payIdr,
                  creditIdr: 0,
                  memo: `Pembayaran ${inv.invoiceNumber}`,
                },
                {
                  preferredAccountId: cashBankId,
                  fallbackCode: cashBankCode,
                  fallbackName: cashBankName,
                  debitIdr: 0,
                  creditIdr: payIdr,
                  memo: `${payment.paymentMethod} (${payment.referenceNo})`,
                },
              ]
            : [
                {
                  preferredAccountId: cashBankId,
                  fallbackCode: cashBankCode,
                  fallbackName: cashBankName,
                  debitIdr: payIdr,
                  creditIdr: 0,
                  memo: `${payment.paymentMethod} (${payment.referenceNo})`,
                },
                {
                  preferredAccountId: 'coa_1201',
                  fallbackCode: '1201',
                  fallbackName: 'Piutang Usaha (AR)',
                  debitIdr: 0,
                  creditIdr: payIdr,
                  memo: `Pelunasan ${inv.invoiceNumber}`,
                },
              ],
      });

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        invoices: prev.invoices.map((i) =>
          i.id === invoiceId
            ? {
                ...i,
                paidAmount: newPaid,
                balanceDue,
                status,
                updatedAt: now,
                payments: [...(i.payments || []), payment],
              }
            : i
        ),
        journalEntries: paymentJournal ? [paymentJournal, ...prev.journalEntries] : prev.journalEntries,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordInvoicePaymentAtomicRpc({
            invoiceId,
            companyId: activeCompanyId,
            payment,
            nextPaidAmount: newPaid,
            nextBalanceDue: balanceDue,
            nextStatus: status,
            journal: paymentJournal,
          });
        } catch (err) {
          setState(prevSnapshot);
          toast.error(`Gagal menyimpan pembayaran invoice: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Accounting',
        `Pembayaran ${inv.invoiceNumber}`,
        invoiceId,
        inv.invoiceNumber,
        `Akun: ${cashBankCode} ${cashBankName}; Nominal: ${payAmt} ${inv.currency}; Status: ${status}.`
      );
      toast.success(
        `Pembayaran ${inv.invoiceNumber} tercatat ke akun ${cashBankCode} — ${cashBankName} (${status}).`
      );
      return true;
    },
    [
      activeCompanyId,
      authMode,
      buildResolvedJournalEntry,
      currentUser,
      recordAudit,
      state,
      state.chartOfAccounts,
      state.invoices,
      state.accountingPeriods,
      state.periodClosings,
      state.settings.defaultExchangeRateUsdIdr,
      state.suppliers,
    ]
  );

  const saveChartAccount = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      code: string;
      name: string;
      category: AccountCategory;
      normalBalance: NormalBalance;
      openingBalanceIdr: number;
      description?: string;
      active: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin mengelola Daftar Akun (CoA).');
        return false;
      }
      const cleanCode = sanitizeString(input.code, 24);
      const cleanName = sanitizeString(input.name, 160);
      if (cleanCode.length < 2 || cleanName.length < 2) {
        toast.error('Kode dan nama akun wajib diisi minimal 2 karakter.');
        return false;
      }
      const duplicateCode = state.chartOfAccounts.some(
        (a) => a.id !== input.id && a.code.trim().toLowerCase() === cleanCode.toLowerCase()
      );
      if (duplicateCode) {
        toast.error(`Kode akun "${cleanCode}" sudah digunakan.`);
        return false;
      }

      const now = new Date().toISOString();
      const targetId = input.isNew ? makeId('coa') : input.id || '';
      if (!targetId) return false;
      const existing = state.chartOfAccounts.find((a) => a.id === targetId);

      const account: ChartAccount = {
        id: targetId,
        code: cleanCode,
        name: cleanName,
        category: input.category,
        normalBalance: input.normalBalance,
        openingBalanceIdr: Math.round(Number(input.openingBalanceIdr) || 0),
        description: sanitizeString(input.description, 400),
        active: input.active,
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevSnapshot = state.chartOfAccounts;
      setState((prev) => ({
        ...prev,
        chartOfAccounts: input.isNew
          ? [...prev.chartOfAccounts, account]
          : prev.chartOfAccounts.map((a) => (a.id === targetId ? { ...a, ...account, createdAt: a.createdAt } : a)),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('chartOfAccounts', targetId, { ...account }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, chartOfAccounts: prevSnapshot }));
          toast.error(`Gagal menyimpan akun CoA: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }

      await recordAudit(
        'Accounting',
        input.isNew ? 'Tambah Akun CoA' : 'Update Akun CoA',
        targetId,
        `${account.code} ${account.name}`
      );
      toast.success(`Akun ${account.code} — ${account.name} tersimpan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.chartOfAccounts]
  );

  const createJournalEntry = useCallback(
    async (input: {
      entryDate: string;
      journalType: JournalEntryType;
      referenceNumber?: string;
      description: string;
      lines: Array<{ accountId: string; debitIdr: number; creditIdr: number; memo?: string }>;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin mencatat Jurnal Umum.');
        return false;
      }
      const cleanDesc = sanitizeString(input.description, 400);
      if (cleanDesc.length < 2) {
        toast.error('Keterangan transaksi jurnal wajib diisi.');
        return false;
      }
      if (!input.entryDate || input.entryDate.length < 8) {
        toast.error('Tanggal transaksi jurnal tidak valid.');
        return false;
      }
      const lockCheck = isDateInClosedPeriod(input.entryDate, state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(`Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Jurnal tidak dapat diposting.`);
        return false;
      }

      const resolvedLines: JournalLine[] = input.lines.map((l) => {
        const acc = state.chartOfAccounts.find((a) => a.id === l.accountId);
        const cleanMemo = l.memo ? sanitizeString(l.memo, 160) : '';
        return {
          accountId: l.accountId,
          accountCode: acc?.code || '-',
          accountName: acc?.name || '-',
          debitIdr: Math.max(0, Math.round(Number(l.debitIdr) || 0)),
          creditIdr: Math.max(0, Math.round(Number(l.creditIdr) || 0)),
          ...(cleanMemo ? { memo: cleanMemo } : {}),
        };
      });

      const validation = validateBalancedJournalLines(resolvedLines);
      if (!validation.valid) {
        toast.error(validation.error || 'Jurnal tidak seimbang.');
        return false;
      }

      const now = new Date().toISOString();
      const jrnId = makeId('jrn');
      const yearPrefix = `JRN-${(input.entryDate || '').slice(0, 4) || '2026'}-`;
      const entryNumber = buildNextSequentialDocNumber(
        yearPrefix,
        state.journalEntries.map((j) => j.entryNumber),
        1
      );
      const cleanRef = input.referenceNumber ? sanitizeString(input.referenceNumber, 48) : '';

      const entry: JournalEntry = {
        id: jrnId,
        entryNumber,
        entryDate: input.entryDate,
        journalType: input.journalType,
        referenceType: 'MANUAL',
        ...(cleanRef ? { referenceNumber: cleanRef } : {}),
        description: cleanDesc,
        lines: resolvedLines,
        totalDebitIdr: validation.totalDebitIdr,
        totalCreditIdr: validation.totalCreditIdr,
        status: 'Posted',
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      setState((prev) => ({
        ...prev,
        journalEntries: [entry, ...prev.journalEntries],
      }));

      try {
        if (authMode === 'supabase' && activeCompanyId) {
          await postJournalAtomicRpc(entry, activeCompanyId);
        }

        await recordAudit('Accounting', `Buat Jurnal ${entryNumber}`, jrnId, entryNumber, cleanDesc);
        toast.success(`Jurnal ${entryNumber} berhasil diposting ke Buku Besar.`);
        return true;
      } catch (err) {
        setState((prev) => ({
          ...prev,
          journalEntries: prev.journalEntries.filter((j) => j.id !== jrnId),
        }));
        console.error('Gagal menyimpan jurnal:', err);
        toast.error('Gagal menyimpan jurnal ke server. Pastikan nominal dan akun sudah valid.');
        return false;
      }
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.accountingPeriods, state.chartOfAccounts, state.journalEntries, state.periodClosings]
  );

  const voidJournalEntry = useCallback(
    async (entryId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin membatalkan (Void) jurnal.');
        return;
      }
      const target = state.journalEntries.find((j) => j.id === entryId);
      if (!target || target.status === 'Void') return;

      const lockCheck = isDateInClosedPeriod(target.entryDate, state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(`Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat mem-Void jurnal.`);
        return;
      }

      const now = new Date().toISOString();
      const prevSnap = state.journalEntries;
      setState((prev) => ({
        ...prev,
        journalEntries: prev.journalEntries.map((j) =>
          j.id === entryId ? { ...j, status: 'Void', updatedAt: now } : j
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('journalEntries', entryId, { status: 'Void' }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, journalEntries: prevSnap }));
          toast.error(`Gagal mem-Void jurnal: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }

      await recordAudit('Accounting', `Void Jurnal ${target.entryNumber}`, entryId, target.entryNumber, target.description);
      toast.success(`Jurnal ${target.entryNumber} dibatalkan (Void). Saldo Buku Besar diperbarui.`);
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.accountingPeriods, state.journalEntries, state.periodClosings]
  );

  const deleteJournalEntry = useCallback(
    async (entryId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus permanen dokumen jurnal.');
        return;
      }
      const target = state.journalEntries.find((j) => j.id === entryId);
      if (!target) return;

      const prevSnap = state.journalEntries;
      setState((prev) => ({
        ...prev,
        journalEntries: prev.journalEntries.filter((j) => j.id !== entryId),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('journalEntries', entryId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, journalEntries: prevSnap }));
          toast.error(`Gagal menghapus jurnal: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return;
        }
      }

      await ensureSeedLocked();
      await recordAudit('Accounting', `Hapus Jurnal ${target.entryNumber}`, entryId, target.entryNumber);
      toast.success(`Jurnal ${target.entryNumber} dihapus permanen.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.journalEntries]
  );

  const clearDummyJournalEntries = useCallback(async () => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat membersihkan jurnal dummy.');
      return;
    }
    const expectedSeed =
      authMode === 'supabase' && activeCompanyId
        ? remapSeedStateForCompany(createInitialSeedState(), activeCompanyId, currentUser.uid)
        : createInitialSeedState();
    const targetIds = findSeededDummyAccountingTargets(state, expectedSeed);
    if (targetIds.length === 0) {
      toast.info('Tidak ada jurnal dummy bawaan yang tersisa.');
      return;
    }
    const idSet = new Set(targetIds);
    const prevSnap = state.journalEntries;
    setState((prev) => ({
      ...prev,
      journalEntries: prev.journalEntries.filter((j) => !idSet.has(j.id)),
    }));
    if (authMode === 'supabase' && activeCompanyId) {
      try {
        await deleteSupabaseMixedEntries(
          targetIds.map((id) => ({ col: 'journalEntries' as const, id })),
          activeCompanyId
        );
      } catch (err) {
        setState((prev) => ({ ...prev, journalEntries: prevSnap }));
        toast.error(`Gagal menghapus jurnal dummy: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
        return;
      }
    }
    await ensureSeedLocked();
    await recordAudit('Accounting', 'Hapus Semua Jurnal Dummy', 'seed_cleanup_jrn', `${targetIds.length} jurnal`);
    toast.success(`${targetIds.length} jurnal dummy berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state]);

  // =========================================================================
  // System Settings & Notifications
  // =========================================================================
  const updateCompanySettings = useCallback(
    async (input: Partial<CompanySettings>) => {
      if (!currentUser || !hasPermission(currentUser.role, 'system:settings')) {
        toast.error('Akses ditolak untuk mengubah pengaturan perusahaan.');
        return;
      }
      const companyName = sanitizeString(
        input.companyName ?? state.settings.companyName,
        160
      );
      if (companyName.length < 2) {
        toast.error('Nama perusahaan minimal 2 karakter.');
        return;
      }
      const exchangeRate = Number(
        input.defaultExchangeRateUsdIdr ?? state.settings.defaultExchangeRateUsdIdr
      );
      if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
        toast.error('Kurs 1 USD harus lebih besar dari 0.');
        return;
      }
      const taxRate = Number(input.taxRatePercent ?? state.settings.taxRatePercent);
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        toast.error('Tarif PPN harus antara 0% sampai 100%.');
        return;
      }

      const prevSettings = state.settings;
      const targetCompanyId = activeCompanyId || state.settings.id || 'company';
      const now = new Date().toISOString();
      const updated: CompanySettings = {
        ...state.settings,
        ...input,
        id: targetCompanyId,
        companyName,
        tagline: sanitizeString(input.tagline ?? state.settings.tagline, 200),
        npwp: sanitizeString(input.npwp ?? state.settings.npwp, 40),
        address: sanitizeString(input.address ?? state.settings.address, 400),
        phone: sanitizeString(input.phone ?? state.settings.phone, 40),
        email: sanitizeString(input.email ?? state.settings.email, 254),
        bankName: sanitizeString(input.bankName ?? state.settings.bankName, 120),
        bankAccountNumber: sanitizeString(
          input.bankAccountNumber ?? state.settings.bankAccountNumber,
          64
        ),
        bankAccountHolder: sanitizeString(
          input.bankAccountHolder ?? state.settings.bankAccountHolder,
          160
        ),
        managerApprovalLimitIdr: Math.max(
          0,
          Number(
            input.managerApprovalLimitIdr ??
              state.settings.managerApprovalLimitIdr ??
              DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
          )
        ),
        defaultExchangeRateUsdIdr: exchangeRate,
        taxRatePercent: taxRate,
        updatedBy: currentUser.uid,
        updatedAt: now,
      };
      setState((prev) => ({ ...prev, settings: updated }));
      try {
        if (authMode === 'supabase' && activeCompanyId) {
          await saveSupabaseRecord('settings', activeCompanyId, { ...updated }, false, activeCompanyId);
        }
        await recordAudit('System', 'Update Pengaturan Perusahaan', targetCompanyId, updated.companyName);
        toast.success('Pengaturan perusahaan diperbarui.');
      } catch (err) {
        setState((prev) => ({ ...prev, settings: prevSettings }));
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan pengaturan perusahaan.';
        toast.error(msg);
      }
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.settings]
  );

  const markNotificationRead = useCallback(
    async (notifId: string) => {
      if (!currentUser) return;
      const notif = state.notifications.find((n) => n.id === notifId);
      if (!notif) return;
      const readBy = Array.from(new Set([...(notif.readBy || []), currentUser.uid]));
      const prevSnap = state.notifications;
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === notifId ? { ...n, readBy } : n)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await markNotificationReadInSupabase(notifId, readBy, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, notifications: prevSnap }));
          console.warn('[Notification read error]', err);
        }
      }
    },
    [activeCompanyId, authMode, currentUser, state.notifications]
  );

  // =========================================================================
  // Enterprise Level-Up Actions
  // =========================================================================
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.customers]
  );

  const saveSalesQuotation = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      customerId: string;
      warehouseId: string;
      currency: CurrencyCode;
      validUntil: string;
      validityPeriod?: string;
      leadTime?: string;
      paymentTerm?: string;
      paymentTermCustom?: string;
      incoterm?: string;
      deliveryLocation?: string;
      termsAndConditions?: string;
      openingText?: string;
      notes: string;
      items: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        isService?: boolean;
        productName?: string;
        sku?: string;
        uomCode?: string;
      }>;
      sendImmediately?: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'quotation:write')) {
        toast.error('Role Anda tidak memiliki izin membuat/mengubah Quotation.');
        return false;
      }
      const customer = state.customers.find((c) => c.id === input.customerId);
      const warehouse = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!customer || !warehouse || input.items.length === 0) {
        toast.error('Lengkapi Buyer, Gudang, dan minimal 1 produk.');
        return false;
      }
      const orderItems: OrderItem[] = [];
      for (const it of input.items) {
        const prod = state.products.find((p) => p.id === it.productId);
        if (!prod && !it.isService) continue;
        const isService = Boolean(it.isService || prod?.isService);
        const manualName = sanitizeString(it.productName, 180).trim();
        if (!prod && isService && !manualName) {
          toast.error('Tuliskan nama / keterangan jasa pada baris Service.');
          return false;
        }
        const rawQty = Number(it.qty);
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          toast.error('Qty setiap item/jasa harus minimal 1.');
          return false;
        }
        const qty = Math.round(rawQty);
        const price = Math.max(0, Number(it.unitPrice) || 0);
        orderItems.push({
          productId: prod?.id || sanitizeString(it.productId, 128) || makeId('svc'),
          sku: prod?.sku || sanitizeString(it.sku, 40) || 'SRV-MANUAL',
          productName: prod?.name || manualName,
          uomCode: prod?.uomCode || sanitizeString(it.uomCode, 16) || 'JASA',
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid harus dipilih.');
        return false;
      }

      const defaultBuyerTerm = mapCustomerToPaymentTerm(customer);
      const paymentTerm = sanitizeString(input.paymentTerm || defaultBuyerTerm.paymentTerm, 80);
      const paymentTermCustom =
        paymentTerm === 'Custom'
          ? sanitizeString(input.paymentTermCustom || defaultBuyerTerm.paymentTermCustom, 120)
          : '';
      if (paymentTerm === 'Custom' && !paymentTermCustom) {
        toast.error('Isi keterangan Payment Term Custom.');
        return false;
      }
      const incoterm = sanitizeString(input.incoterm || getDefaultSalesIncoterm(), 80);
      const deliveryLocation = sanitizeString(
        input.deliveryLocation || getDefaultSalesDeliveryLocation(incoterm, customer, warehouse),
        300
      );
      if (!deliveryLocation) {
        toast.error('Lokasi pengiriman pada Terms & Conditions wajib diisi.');
        return false;
      }

      const now = new Date().toISOString();
      const validUntil = sanitizeString(input.validUntil, 32) || now.slice(0, 10);
      const validityPeriod = sanitizeString(
        input.validityPeriod || computeValidityPeriodLabel(now.slice(0, 10), validUntil),
        80
      );
      const leadTime = sanitizeString(input.leadTime || '3-5 Hari Kerja setelah PO diterima', 80);
      const termsAndConditions = sanitizeString(
        input.termsAndConditions || getDefaultQuotationTerms(),
        2000
      );
      const openingText = sanitizeString(
        input.openingText || getDefaultQuotationOpeningText(state.settings.companyName),
        1000
      );

      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const qtId = input.isNew ? makeId('qt') : input.id || makeId('qt');
      const existing = state.salesQuotations.find((q) => q.id === qtId);
      const quotationNumber =
        existing?.quotationNumber ||
        buildNextSequentialDocNumber(
          'QTN-2026-',
          state.salesQuotations.map((q) => q.quotationNumber),
          1
        );
      const status: QuotationStatus = input.sendImmediately
        ? 'Sent'
        : existing?.status || 'Draft';

      const quotation: SalesQuotation = {
        id: qtId,
        quotationNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: input.currency,
        status,
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        validUntil,
        validityPeriod,
        leadTime,
        paymentTerm,
        ...(paymentTermCustom ? { paymentTermCustom } : {}),
        incoterm,
        deliveryLocation,
        termsAndConditions,
        ...(openingText ? { openingText } : {}),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        createdBy: existing?.createdBy || currentUser.uid,
        createdByName: existing?.createdByName || currentUser.displayName,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevQtSnap = state.salesQuotations;
      setState((prev) => ({
        ...prev,
        salesQuotations: input.isNew
          ? [quotation, ...prev.salesQuotations]
          : prev.salesQuotations.map((q) => (q.id === qtId ? { ...q, ...quotation } : q)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesQuotations', qtId, { ...quotation }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesQuotations: prevQtSnap }));
          toast.error(`Gagal menyimpan quotation: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Sales',
        input.isNew ? `Buat Quotation ${quotationNumber}` : `Update Quotation ${quotationNumber}`,
        qtId,
        quotationNumber,
        customer.name
      );
      toast.success(`${quotationNumber} berhasil disimpan (${status}).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.customers, state.products, state.salesQuotations, state.settings, state.warehouses]
  );

  const updateQuotationStatus = useCallback(
    async (qtId: string, status: QuotationStatus): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'quotation:write')) {
        toast.error('Role Anda tidak memiliki izin mengubah status Quotation.');
        return false;
      }
      const qt = state.salesQuotations.find((q) => q.id === qtId);
      if (!qt) return false;
      const now = new Date().toISOString();
      const prevQtSnap = state.salesQuotations;
      setState((prev) => ({
        ...prev,
        salesQuotations: prev.salesQuotations.map((q) =>
          q.id === qtId ? { ...q, status, updatedAt: now } : q
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesQuotations', qtId, { status }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesQuotations: prevQtSnap }));
          toast.error(`Gagal memperbarui status quotation: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit('Sales', `${qt.quotationNumber} -> ${status}`, qtId, qt.quotationNumber);
      toast.success(`${qt.quotationNumber} diperbarui ke ${status}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.salesQuotations]
  );

  const convertQuotationToSo = useCallback(
    async (qtId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Sales Order.');
        return false;
      }
      const qt = state.salesQuotations.find((q) => q.id === qtId);
      if (!qt) return false;
      if (qt.status === 'Converted' || qt.convertedSoId) {
        toast.info(`Quotation ${qt.quotationNumber} sudah dikonversi ke ${qt.convertedSoNumber || 'SO'}.`);
        return false;
      }
      const customer = state.customers.find((c) => c.id === qt.customerId);
      const warehouse = state.warehouses.find((w) => w.id === qt.warehouseId);
      if (!customer || !warehouse) return false;

      const newOrderAmountIdr = convertToIdr(
        qt.totalAmount,
        qt.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const openArIdr = computeOpenArForCustomerIdr(
        state.invoices,
        customer.id,
        state.settings.defaultExchangeRateUsdIdr
      );
      const buyerCheck = validateBuyerForSalesOrder({
        customer,
        newOrderAmountIdr,
        openArIdr,
      });
      if (!buyerCheck.allowed) {
        toast.error(buyerCheck.reason || 'Buyer belum memenuhi syarat Credit Limit.');
        return false;
      }

      const now = new Date().toISOString();
      const soId = makeId('so');
      const soNumber = buildNextSequentialDocNumber(
        'SO-2026-',
        state.salesOrders.map((s) => s.soNumber),
        160
      );
      const inheritedTerms = inheritTermsFromQuotation(qt, customer, warehouse);
      const dueDate = computeDueDateFromPaymentTerm(
        inheritedTerms.paymentTerm,
        inheritedTerms.paymentTermCustom
      );

      const newSo: SalesOrder = {
        id: soId,
        soNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: qt.currency,
        status: 'Draft',
        items: qt.items.map((it) => ({ ...it, fulfilledQty: 0 })),
        subtotal: qt.subtotal,
        taxAmount: qt.taxAmount,
        totalAmount: qt.totalAmount,
        dueDate,
        quotationId: qt.id,
        quotationNumber: qt.quotationNumber,
        notes: sanitizeString(
          `Konversi dari ${qt.quotationNumber}${qt.notes ? ` — ${qt.notes}` : ''}`,
          BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH
        ),
        paymentTerm: inheritedTerms.paymentTerm,
        ...(inheritedTerms.paymentTermCustom
          ? { paymentTermCustom: inheritedTerms.paymentTermCustom }
          : {}),
        incoterm: inheritedTerms.incoterm,
        deliveryLocation: sanitizeString(inheritedTerms.deliveryLocation, 300),
        termsAndConditions: sanitizeString(inheritedTerms.termsAndConditions, 2000),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        salesOrders: [newSo, ...prev.salesOrders],
        salesQuotations: prev.salesQuotations.map((q) =>
          q.id === qt.id
            ? {
                ...q,
                status: 'Converted',
                convertedSoId: soId,
                convertedSoNumber: soNumber,
                updatedAt: now,
              }
            : q
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesOrders', soId, { ...newSo }, true, activeCompanyId);
          await saveSupabaseRecord(
            'salesQuotations',
            qt.id,
            { status: 'Converted', convertedSoId: soId, convertedSoNumber: soNumber },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState(prevSnapshot);
          toast.error(`Gagal konversi quotation ke SO: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Sales',
        `Konversi ${qt.quotationNumber} -> ${soNumber}`,
        soId,
        soNumber,
        customer.name
      );
      toast.success(`${qt.quotationNumber} berhasil dikonversi menjadi ${soNumber} (Draft).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state, state.customers, state.invoices, state.salesOrders, state.salesQuotations, state.settings.defaultExchangeRateUsdIdr, state.warehouses]
  );

  const saveVendorRfq = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      title: string;
      warehouseId: string;
      deadlineDate: string;
      openingText?: string;
      notes: string;
      invitedSupplierIds: string[];
      items: Array<{ productId: string; qty: number; unitPrice: number }>;
      openImmediately?: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'rfq:write')) {
        toast.error('Role Anda tidak memiliki izin mengelola Vendor RFQ.');
        return false;
      }
      const cleanTitle = sanitizeString(input.title, 160);
      const warehouse = state.warehouses.find((w) => w.id === input.warehouseId);
      if (cleanTitle.length < 2 || !warehouse || input.items.length === 0) {
        toast.error('Judul RFQ, Gudang, dan minimal 1 produk wajib diisi.');
        return false;
      }
      const orderItems: OrderItem[] = [];
      for (const it of input.items) {
        const prod = state.products.find((p) => p.id === it.productId);
        if (!prod) continue;
        const qty = Math.max(1, Number(it.qty));
        const price = Math.max(0, Number(it.unitPrice));
        orderItems.push({
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          uomCode: prod.uomCode,
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(prod.isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid wajib dipilih.');
        return false;
      }
      const now = new Date().toISOString();
      const rfqId = input.isNew ? makeId('rfq') : input.id || makeId('rfq');
      const existing = state.vendorRfqs.find((r) => r.id === rfqId);
      const rfqNumber =
        existing?.rfqNumber ||
        buildNextSequentialDocNumber(
          'RFQ-2026-',
          state.vendorRfqs.map((r) => r.rfqNumber),
          19
        );
      const openingText = sanitizeString(
        input.openingText || getDefaultRfqOpeningText(state.settings.companyName),
        1000
      );
      const rfq: VendorRfq = {
        id: rfqId,
        rfqNumber,
        title: cleanTitle,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        deadlineDate: sanitizeString(input.deadlineDate, 32) || now.slice(0, 10),
        status: input.openImmediately ? 'Open' : existing?.status || 'Draft',
        items: orderItems,
        invitedSupplierIds: input.invitedSupplierIds.slice(0, 20),
        quotes: existing?.quotes || [],
        ...(openingText ? { openingText } : {}),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        createdBy: existing?.createdBy || currentUser.uid,
        createdByName: existing?.createdByName || currentUser.displayName,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        vendorRfqs: input.isNew
          ? [rfq, ...prev.vendorRfqs]
          : prev.vendorRfqs.map((r) => (r.id === rfqId ? { ...r, ...rfq } : r)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('vendorRfqs', rfqId, { ...rfq }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, vendorRfqs: prevRfqs }));
          toast.error(`Gagal menyimpan RFQ ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit('Procurement', `Simpan ${rfqNumber}`, rfqId, rfqNumber, cleanTitle);
      toast.success(`${rfqNumber} tersimpan (${rfq.status}).`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      recordAudit,
      state.products,
      state.settings.companyName,
      state.vendorRfqs,
      state.warehouses,
    ]
  );

  const submitVendorRfqQuote = useCallback(
    async (
      rfqId: string,
      quote: Omit<VendorRfqQuote, 'supplierName' | 'submittedAt'>
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'rfq:write')) {
        toast.error('Role Anda tidak memiliki izin mencatat penawaran vendor.');
        return false;
      }
      const rfq = state.vendorRfqs.find((r) => r.id === rfqId);
      const supplier = state.suppliers.find((s) => s.id === quote.supplierId);
      if (!rfq || !supplier) return false;
      const now = new Date().toISOString();
      const newQuote: VendorRfqQuote = {
        supplierId: supplier.id,
        supplierName: supplier.name,
        currency: quote.currency,
        unitPrices: quote.unitPrices,
        leadTimeDays: Math.max(0, Math.round(Number(quote.leadTimeDays) || 0)),
        notes: sanitizeString(quote.notes, 300),
        submittedAt: now,
      };
      const updatedQuotes = [
        ...rfq.quotes.filter((q) => q.supplierId !== supplier.id),
        newQuote,
      ];
      const invited = rfq.invitedSupplierIds.includes(supplier.id)
        ? rfq.invitedSupplierIds
        : [...rfq.invitedSupplierIds, supplier.id];
      const nextStatus = rfq.status === 'Draft' ? 'Open' : rfq.status;

      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        vendorRfqs: prev.vendorRfqs.map((r) =>
          r.id === rfqId
            ? { ...r, invitedSupplierIds: invited, quotes: updatedQuotes, status: nextStatus, updatedAt: now }
            : r
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'vendorRfqs',
            rfqId,
            { invitedSupplierIds: invited, quotes: updatedQuotes, status: nextStatus },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, vendorRfqs: prevRfqs }));
          toast.error(`Gagal mencatat penawaran vendor ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Procurement',
        `Input Penawaran Vendor ${rfq.rfqNumber}`,
        rfqId,
        supplier.name
      );
      toast.success(`Penawaran dari ${supplier.name} tercatat di ${rfq.rfqNumber}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.suppliers, state.vendorRfqs]
  );

  const awardRfqToPo = useCallback(
    async (rfqId: string, supplierId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:create')) {
        toast.error('Role Anda tidak memiliki izin menerbitkan PO dari RFQ.');
        return false;
      }
      const rfq = state.vendorRfqs.find((r) => r.id === rfqId);
      const supplier = state.suppliers.find((s) => s.id === supplierId);
      if (!rfq || !supplier) return false;
      const quote = rfq.quotes.find((q) => q.supplierId === supplierId);
      if (!quote) {
        toast.error('Supplier belum memiliki penawaran pada RFQ ini.');
        return false;
      }

      const orderItems: OrderItem[] = rfq.items.map((it) => {
        const price = Math.max(0, Number(quote.unitPrices[it.productId] ?? it.unitPrice));
        return {
          ...it,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(it.qty * price * 100) / 100,
        };
      });
      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const totalAmountIdr = convertToIdr(
        totals.totalAmount,
        quote.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const supCheck = validateSupplierForPurchaseOrder({
        supplier,
        totalAmountIdr,
      });
      if (!supCheck.allowed) {
        toast.error(supCheck.reason || 'Supplier belum terverifikasi Admin.');
        return false;
      }

      const now = new Date().toISOString();
      const poId = makeId('po');
      const poNumber = buildNextSequentialDocNumber(
        'PO-2026-',
        state.purchaseOrders.map((p) => p.poNumber),
        92
      );
      const warehouse = state.warehouses.find((w) => w.id === rfq.warehouseId);
      const vendorTerm = mapSupplierToPaymentTerm(supplier);
      const incoterm = getDefaultPoIncoterm(supplier);
      const deliveryLocation = getDefaultPoDeliveryLocation(
        incoterm,
        supplier,
        warehouse,
        state.settings
      );
      const expectedDate = new Date(Date.now() + Math.max(1, quote.leadTimeDays) * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const approvalTierRequired: 'Manager' | 'Direktur' = requiresDirectorApproval(
        totalAmountIdr,
        state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
      )
        ? 'Direktur'
        : 'Manager';
      const initialLog = {
        id: makeId('log'),
        action: `PO Dibuat dari Award ${rfq.rfqNumber}`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        timestamp: now,
      };
      const newPo: PurchaseOrder = {
        id: poId,
        poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        warehouseId: rfq.warehouseId,
        warehouseName: rfq.warehouseName,
        currency: quote.currency,
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        status: 'Draft',
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        expectedDate,
        notes: sanitizeString(
          `Award dari ${rfq.rfqNumber} (Lead time ${quote.leadTimeDays} hari)`,
          BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH
        ),
        paymentTerm: vendorTerm.paymentTerm,
        ...(vendorTerm.paymentTermCustom ? { paymentTermCustom: vendorTerm.paymentTermCustom } : {}),
        incoterm,
        deliveryLocation: sanitizeString(deliveryLocation, 300),
        termsAndConditions: sanitizeString(ensureMandatoryPoTermsNote(), 2000),
        attachmentUrls: [],
        approvalTierRequired,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
        logs: [initialLog],
      };

      const prevPos = state.purchaseOrders;
      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        purchaseOrders: [newPo, ...prev.purchaseOrders],
        vendorRfqs: prev.vendorRfqs.map((r) =>
          r.id === rfqId
            ? {
                ...r,
                status: 'Awarded',
                awardedSupplierId: supplier.id,
                awardedPoId: poId,
                awardedPoNumber: poNumber,
                updatedAt: now,
              }
            : r
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const poDoc = { ...newPo };
          delete poDoc.logs;
          await saveSupabaseRecord('purchaseOrders', poId, poDoc, true, activeCompanyId);
          try {
            await appendPoLog(poId, initialLog, activeCompanyId);
          } catch (logErr) {
            console.warn('[awardRfqToPo] appendPoLog non-fatal:', logErr);
          }
          await saveSupabaseRecord(
            'vendorRfqs',
            rfqId,
            {
              status: 'Awarded',
              awardedSupplierId: supplier.id,
              awardedPoId: poId,
              awardedPoNumber: poNumber,
            },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, purchaseOrders: prevPos, vendorRfqs: prevRfqs }));
          toast.error(`Gagal award RFQ ke PO di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Procurement',
        `Award ${rfq.rfqNumber} -> ${poNumber}`,
        poId,
        poNumber,
        `Pemenang: ${supplier.name}`
      );
      toast.success(`${rfq.rfqNumber} dimenangkan oleh ${supplier.name}. ${poNumber} (Draft) telah dibuat.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.purchaseOrders, state.settings, state.suppliers, state.vendorRfqs, state.warehouses]
  );

  const saveGoodsReturn = useCallback(
    async (input: {
      returnType: GoodsReturnType;
      referenceOrderId: string;
      returnDate: string;
      reason: string;
      items: Array<{ productId: string; qty: number; reason?: string }>;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Role Anda tidak memiliki izin mencatat Retur Barang.');
        return false;
      }
      const cleanReason = sanitizeString(input.reason, 400);
      if (cleanReason.length < 2 || input.items.length === 0) {
        toast.error('Alasan retur dan minimal 1 item retur wajib diisi.');
        return false;
      }

      let refNumber = '';
      let counterpartyId = '';
      let counterpartyName = '';
      let warehouseId = '';
      let warehouseName = '';
      let currency: CurrencyCode = 'IDR';
      let sourceItems: OrderItem[] = [];

      if (input.returnType === 'PURCHASE_RETURN') {
        const po = state.purchaseOrders.find((p) => p.id === input.referenceOrderId);
        if (!po) return false;
        refNumber = po.poNumber;
        counterpartyId = po.supplierId;
        counterpartyName = po.supplierName || '-';
        warehouseId = po.warehouseId;
        warehouseName = po.warehouseName || '';
        currency = po.currency;
        sourceItems = po.items;
      } else {
        const so = state.salesOrders.find((s) => s.id === input.referenceOrderId);
        if (!so) return false;
        refNumber = so.soNumber;
        counterpartyId = so.customerId;
        counterpartyName = so.customerName || '-';
        warehouseId = so.warehouseId;
        warehouseName = so.warehouseName || '';
        currency = so.currency;
        sourceItems = so.items;
      }

      const retItems: GoodsReturnItem[] = input.items
        .filter((it) => Number(it.qty) > 0)
        .map((it) => {
          const src = sourceItems.find((s) => s.productId === it.productId);
          const prod = state.products.find((p) => p.id === it.productId);
          const qty = Math.max(1, Number(it.qty));
          const unitPrice = src?.unitPrice ?? prod?.sellPrice ?? 0;
          return {
            productId: it.productId,
            sku: src?.sku || prod?.sku || '-',
            productName: src?.productName || prod?.name || '-',
            uomCode: src?.uomCode || prod?.uomCode || 'Unit',
            qty,
            unitPrice,
            lineTotal: Math.round(qty * unitPrice * 100) / 100,
            ...(it.reason ? { reason: sanitizeString(it.reason, 160) } : {}),
          };
        });

      if (retItems.length === 0) {
        toast.error('Masukkan minimal 1 kuantitas retur > 0.');
        return false;
      }

      const subtotal = retItems.reduce((s, i) => s + i.lineTotal, 0);
      const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
      const taxAmount = Math.round(subtotal * (effectiveTaxRate / 100) * 100) / 100;
      const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
      const now = new Date().toISOString();
      const retId = makeId('ret');
      const returnNumber = `RET-${input.returnType === 'PURCHASE_RETURN' ? 'PB' : 'PJ'}-${String(
        state.goodsReturns.length + 1
      ).padStart(4, '0')}`;

      const goodsReturn: GoodsReturn = {
        id: retId,
        returnNumber,
        returnType: input.returnType,
        status: 'Pending',
        referenceOrderId: input.referenceOrderId,
        referenceOrderNumber: refNumber,
        counterpartyId,
        counterpartyName,
        warehouseId,
        warehouseName,
        currency,
        returnDate: sanitizeString(input.returnDate, 32) || now.slice(0, 10),
        items: retItems,
        subtotal,
        taxAmount,
        totalAmount,
        reason: cleanReason,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevReturns = state.goodsReturns;
      setState((prev) => ({
        ...prev,
        goodsReturns: [goodsReturn, ...prev.goodsReturns],
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('goodsReturns', retId, { ...goodsReturn }, true, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, goodsReturns: prevReturns }));
          toast.error(`Gagal menyimpan retur ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        input.returnType === 'PURCHASE_RETURN' ? 'Procurement' : 'Sales',
        `Ajukan Retur ${returnNumber}`,
        retId,
        returnNumber,
        `Ref ${refNumber} — ${cleanReason}`
      );
      toast.success(`Dokumen Retur ${returnNumber} tersimpan (Pending Approval Finance/Manager).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.goodsReturns.length, state.products, state.purchaseOrders, state.salesOrders, state.settings]
  );

  const completeGoodsReturn = useCallback(
    async (returnId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Penyelesaian & posting akuntansi Retur hanya oleh Finance, Manager, atau Direktur.');
        return false;
      }
      const ret = state.goodsReturns.find((r) => r.id === returnId);
      if (!ret || ret.status !== 'Pending') return false;

      const lockCheck = isDateInClosedPeriod(ret.returnDate, state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(`Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat memproses retur.`);
        return false;
      }

      const now = new Date().toISOString();
      const updatedStocksMap: Record<string, Record<string, number>> = {};
      const newMovements: StockMovement[] = [];
      let returnedCogsIdr = 0;
      const fxRate = state.settings.defaultExchangeRateUsdIdr;

      for (const item of ret.items) {
        if (isServiceOrderItem(item, state.products)) continue;
        const prod = state.products.find((p) => p.id === item.productId);
        if (!prod) continue;
        const baseStocks = updatedStocksMap[prod.id] || prod.warehouseStocks;
        const beforeQty = baseStocks[ret.warehouseId] ?? 0;

        if (ret.returnType === 'PURCHASE_RETURN' && item.qty > beforeQty) {
          toast.error(`Stok ${prod.sku} di ${ret.warehouseName || ret.warehouseId} tidak cukup untuk retur (${beforeQty} tersedia).`);
          return false;
        }
        const delta = ret.returnType === 'PURCHASE_RETURN' ? -item.qty : item.qty;
        const afterQty = Math.max(0, beforeQty + delta);
        updatedStocksMap[prod.id] = {
          ...baseStocks,
          [ret.warehouseId]: afterQty,
        };
        returnedCogsIdr += item.qty * convertToIdr(prod.buyPrice, prod.currency, fxRate);

        newMovements.push({
          id: makeId('mov'),
          movementNumber: `${ret.returnType === 'PURCHASE_RETURN' ? 'RPO' : 'RSO'}-${Date.now().toString().slice(-6)}`,
          type: ret.returnType === 'PURCHASE_RETURN' ? 'GOODS_ISSUE' : 'GOODS_RECEIPT',
          referenceType: ret.returnType,
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          productId: prod.id,
          productSku: prod.sku,
          productName: prod.name,
          warehouseId: ret.warehouseId,
          warehouseName: ret.warehouseName,
          quantityDelta: delta,
          beforeQty,
          afterQty,
          unitCost: prod.buyPrice,
          notes: `${ret.returnNumber} (${ret.referenceOrderNumber}): ${ret.reason}`,
          createdBy: currentUser.uid,
          createdByName: currentUser.displayName,
          createdAt: now,
        });
      }

      // Adjust linked open AP/AR invoice if present and unpaid balance >= return amount
      const ledgerTarget = ret.returnType === 'PURCHASE_RETURN' ? 'AP' : 'AR';
      const linkedInv = state.invoices.find(
        (inv) =>
          inv.ledgerType === ledgerTarget &&
          (inv.referenceOrderId === ret.referenceOrderId ||
            inv.referenceOrderNumber === ret.referenceOrderNumber) &&
          inv.balanceDue > 0
      );
      let updatedInv: AccountingInvoice | null = null;
      if (linkedInv) {
        const deduct = Math.min(linkedInv.balanceDue, ret.totalAmount);
        const newTotal = Math.max(linkedInv.paidAmount, Math.round((linkedInv.totalAmount - deduct) * 100) / 100);
        const computed = computeInvoiceStatus(newTotal, linkedInv.paidAmount, linkedInv.dueDate);
        updatedInv = {
          ...linkedInv,
          totalAmount: newTotal,
          balanceDue: computed.balanceDue,
          status: computed.status,
          updatedAt: now,
        };
      }

      const { stockSubtotal: retStockOrigin, serviceSubtotal: retServiceOrigin } = splitOrderSubtotalByService(
        ret.items,
        state.products
      );
      const {
        subtotalIdr,
        taxIdr,
        totalIdr,
        stockSubtotalIdr: retStockSubtotalIdr,
        serviceSubtotalIdr: retServiceSubtotalIdr,
      } = computeBalancedIdrSplit(
        ret.subtotal,
        ret.totalAmount,
        ret.currency,
        fxRate,
        retStockOrigin,
        retServiceOrigin
      );

      const reversalJournals: JournalEntry[] = [];
      if (ret.returnType === 'PURCHASE_RETURN') {
        const jrn = buildResolvedJournalEntry({
          entryDate: ret.returnDate,
          journalType: 'Pembelian (AP)',
          referenceType: 'PURCHASE_RETURN',
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          description: `Debit Note Retur Pembelian ${ret.returnNumber} (${ret.referenceOrderNumber}) — ${ret.counterpartyName}`,
          rawLines: [
            {
              preferredAccountId: 'coa_2101',
              fallbackCode: '2101',
              fallbackName: 'Hutang Usaha (AP)',
              debitIdr: totalIdr,
              creditIdr: 0,
              memo: `Koreksi Hutang ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_1301',
              fallbackCode: '1301',
              fallbackName: 'Persediaan Barang Dagang',
              debitIdr: 0,
              creditIdr: retStockSubtotalIdr,
              memo: `Retur stok ${ret.referenceOrderNumber}`,
            },
            {
              preferredAccountId: 'coa_6103',
              fallbackCode: '6103',
              fallbackName: 'Beban Ekspedisi & Pengiriman',
              debitIdr: 0,
              creditIdr: retServiceSubtotalIdr,
              memo: `Koreksi Beban Operasional / Pengiriman ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_1401',
              fallbackCode: '1401',
              fallbackName: 'PPN Masukan',
              debitIdr: 0,
              creditIdr: taxIdr,
              memo: `Koreksi PPN Masukan ${ret.returnNumber}`,
            },
          ],
        });
        if (jrn) reversalJournals.push(jrn);
      } else {
        const jrn = buildResolvedJournalEntry({
          entryDate: ret.returnDate,
          journalType: 'Penjualan (AR)',
          referenceType: 'SALES_RETURN',
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          description: `Credit Note Retur Penjualan ${ret.returnNumber} (${ret.referenceOrderNumber}) — ${ret.counterpartyName}`,
          rawLines: [
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: subtotalIdr,
              creditIdr: 0,
              memo: `Retur Penjualan ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_2201',
              fallbackCode: '2201',
              fallbackName: 'PPN Keluaran',
              debitIdr: taxIdr,
              creditIdr: 0,
              memo: `Koreksi PPN Keluaran ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_1201',
              fallbackCode: '1201',
              fallbackName: 'Piutang Usaha (AR)',
              debitIdr: 0,
              creditIdr: totalIdr,
              memo: `Koreksi Piutang ${ret.counterpartyName}`,
            },
          ],
        });
        if (jrn) reversalJournals.push(jrn);

        if (returnedCogsIdr > 0) {
          const cogsRev = buildResolvedJournalEntry({
            entryDate: ret.returnDate,
            journalType: 'Penjualan (AR)',
            referenceType: 'SALES_RETURN_COGS',
            referenceId: ret.id,
            referenceNumber: ret.returnNumber,
            description: `Pembalikan HPP Retur Penjualan ${ret.returnNumber}`,
            sequenceOffset: 1,
            rawLines: [
              {
                preferredAccountId: 'coa_1301',
                fallbackCode: '1301',
                fallbackName: 'Persediaan Barang Dagang',
                debitIdr: returnedCogsIdr,
                creditIdr: 0,
                memo: `Masuk kembali persediaan ${ret.returnNumber}`,
              },
              {
                preferredAccountId: 'coa_5101',
                fallbackCode: '5101',
                fallbackName: 'Harga Pokok Penjualan (HPP)',
                debitIdr: 0,
                creditIdr: returnedCogsIdr,
                memo: `Reversal HPP ${ret.returnNumber}`,
              },
            ],
          });
          if (cogsRev) reversalJournals.push(cogsRev);
        }
      }

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          updatedStocksMap[p.id] ? { ...p, warehouseStocks: updatedStocksMap[p.id], updatedAt: now } : p
        ),
        stockMovements: [...newMovements, ...prev.stockMovements],
        invoices: updatedInv
          ? prev.invoices.map((i) => (i.id === updatedInv!.id ? updatedInv! : i))
          : prev.invoices,
        journalEntries:
          reversalJournals.length > 0
            ? [...reversalJournals, ...prev.journalEntries]
            : prev.journalEntries,
        goodsReturns: prev.goodsReturns.map((r) =>
          r.id === returnId
            ? { ...r, status: 'Completed', completedBy: currentUser.uid, updatedAt: now }
            : r
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const [pid, stocks] of Object.entries(updatedStocksMap)) {
            await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
          }
          for (const mov of newMovements) {
            await createImmutableRecord('stockMovements', mov.id, { ...mov }, activeCompanyId);
          }
          if (updatedInv) {
            await saveSupabaseRecord(
              'invoices',
              updatedInv.id,
              {
                totalAmount: updatedInv.totalAmount,
                balanceDue: updatedInv.balanceDue,
                status: updatedInv.status,
              },
              false,
              activeCompanyId
            );
          }
          for (const jrn of reversalJournals) {
            await saveSupabaseRecord('journalEntries', jrn.id, { ...jrn }, true, activeCompanyId);
          }
          await saveSupabaseRecord(
            'goodsReturns',
            returnId,
            { status: 'Completed', completedBy: currentUser.uid },
            false,
            activeCompanyId
          );
        } catch (dbErr) {
          console.error('[Goods return error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan penyelesaian retur ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Accounting',
        `Selesaikan Retur ${ret.returnNumber}`,
        returnId,
        ret.returnNumber,
        `Stok & Jurnal Pembalik diposting${updatedInv ? `; Invoice ${updatedInv.invoiceNumber} disesuaikan` : ''}`
      );
      toast.success(`Retur ${ret.returnNumber} selesai! Stok, Invoice & Jurnal Buku Besar telah disesuaikan.`);
      return true;
    },
    [activeCompanyId, authMode, buildResolvedJournalEntry, currentUser, recordAudit, state, state.goodsReturns, state.invoices, state.periodClosings, state.products, state.settings.defaultExchangeRateUsdIdr]
  );

  const cancelGoodsReturn = useCallback(
    async (returnId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const ret = state.goodsReturns.find((r) => r.id === returnId);
      if (!ret || ret.status !== 'Pending') return false;
      const now = new Date().toISOString();
      const prevReturns = state.goodsReturns;
      setState((prev) => ({
        ...prev,
        goodsReturns: prev.goodsReturns.map((r) =>
          r.id === returnId ? { ...r, status: 'Cancelled', updatedAt: now } : r
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('goodsReturns', returnId, { status: 'Cancelled' }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, goodsReturns: prevReturns }));
          toast.error(`Gagal membatalkan retur di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit('Inventory', `Batalkan Retur ${ret.returnNumber}`, returnId, ret.returnNumber);
      toast.info(`Retur ${ret.returnNumber} dibatalkan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.goodsReturns]
  );

  const saveInventoryBatch = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      productId: string;
      warehouseId: string;
      batchNumber: string;
      serialNumber?: string;
      qty: number;
      warrantyUntil?: string;
      expiryDate?: string;
      status: InventoryBatchStatus;
      notes?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin mengelola Batch / Serial.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const wh = state.warehouses.find((w) => w.id === input.warehouseId);
      const cleanBatch = sanitizeString(input.batchNumber, 64);
      if (!prod || !wh || cleanBatch.length < 2) {
        toast.error('Produk, Gudang, dan Nomor Batch (min 2 karakter) wajib diisi.');
        return false;
      }
      const now = new Date().toISOString();
      const batId = input.isNew ? makeId('bat') : input.id || makeId('bat');
      const existing = state.inventoryBatches.find((b) => b.id === batId);
      const batch: InventoryBatch = {
        id: batId,
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: wh.id,
        warehouseName: wh.name,
        batchNumber: cleanBatch,
        ...(input.serialNumber ? { serialNumber: sanitizeString(input.serialNumber, 80) } : {}),
        qty: Math.max(0, Number(input.qty) || 0),
        ...(input.warrantyUntil ? { warrantyUntil: sanitizeString(input.warrantyUntil, 32) } : {}),
        ...(input.expiryDate ? { expiryDate: sanitizeString(input.expiryDate, 32) } : {}),
        status: input.status,
        ...(input.notes ? { notes: sanitizeString(input.notes, 400) } : {}),
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const prevBatches = state.inventoryBatches;
      setState((prev) => ({
        ...prev,
        inventoryBatches: input.isNew
          ? [batch, ...prev.inventoryBatches]
          : prev.inventoryBatches.map((b) => (b.id === batId ? { ...b, ...batch } : b)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('inventoryBatches', batId, { ...batch }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, inventoryBatches: prevBatches }));
          toast.error(`Gagal menyimpan batch ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit('Inventory', `Simpan Batch ${cleanBatch}`, batId, prod.sku);
      toast.success(`Batch ${cleanBatch} (${prod.sku}) tersimpan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.inventoryBatches, state.products, state.warehouses]
  );

  const deleteInventoryBatch = useCallback(
    async (batchId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus catatan batch.');
        return;
      }
      const target = state.inventoryBatches.find((b) => b.id === batchId);
      if (!target) return;
      const prevBatches = state.inventoryBatches;
      setState((prev) => ({
        ...prev,
        inventoryBatches: prev.inventoryBatches.filter((b) => b.id !== batchId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('inventoryBatches', batchId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, inventoryBatches: prevBatches }));
          toast.error(`Gagal menghapus batch di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return;
        }
      }
      await recordAudit('Inventory', `Hapus Batch ${target.batchNumber}`, batchId, target.batchNumber);
      toast.success(`Batch ${target.batchNumber} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.inventoryBatches]
  );

  const togglePeriodClosing = useCallback(
    async (periodKey: string, lock: boolean, notes?: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'period:close')) {
        toast.error('Role Anda tidak memiliki izin melakukan Tutup Buku Periode.');
        return false;
      }
      if (!/^\d{4}-\d{2}$/.test(periodKey)) {
        toast.error('Format periode harus YYYY-MM.');
        return false;
      }
      const now = new Date().toISOString();
      const existing = state.periodClosings.find((p) => p.periodKey === periodKey);
      const docId = existing?.id || makeId('per');
      const record: AccountingPeriodLock = {
        id: docId,
        periodKey,
        locked: lock,
        ...(notes ? { notes: sanitizeString(notes, 400) } : {}),
        lockedBy: currentUser.uid,
        lockedByName: currentUser.displayName,
        lockedAt: now,
        updatedAt: now,
      };
      const prevClosings = state.periodClosings;
      setState((prev) => {
        const exists = prev.periodClosings.some((p) => p.periodKey === periodKey || p.id === docId);
        return {
          ...prev,
          periodClosings: exists
            ? prev.periodClosings.map((p) =>
                p.periodKey === periodKey || p.id === docId ? record : p
              )
            : [record, ...prev.periodClosings],
        };
      });
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await upsertPeriodOrBudget('periodClosings', docId, { ...record }, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, periodClosings: prevClosings }));
          toast.error(`Gagal menyimpan kunci periode ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Accounting',
        lock ? `Tutup Buku Periode ${periodKey}` : `Buka Kunci Periode ${periodKey}`,
        docId,
        periodKey,
        notes
      );
      toast.success(
        lock
          ? `Periode ${periodKey} resmi DITUTUP (Locked). Transaksi mundur kini diblokir.`
          : `Kunci periode ${periodKey} dibuka.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.accountingPeriods, state.periodClosings]
  );

  const savePostingPeriod = useCallback(
    async (input: {
      id?: string;
      periodCode: string;
      periodName?: string;
      startDate: string;
      endDate: string;
      status: PostingPeriodStatus;
      notes?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'period:close')) {
        toast.error('Role Anda tidak memiliki izin mengelola Posting Periods.');
        return false;
      }
      const existingPeriods = state.accountingPeriods || [];
      const existing =
        (input.id ? existingPeriods.find((p) => p.id === input.id) : undefined) ||
        existingPeriods.find(
          (p) => p.periodCode.toLowerCase() === input.periodCode.trim().toLowerCase()
        );

      if (existing && !canTransitionPostingPeriodStatus(existing.status, input.status)) {
        toast.error(
          `Periode ${existing.periodCode} berstatus ${existing.status} permanen dan tidak dapat diubah ke ${input.status}.`
        );
        return false;
      }

      const rangeCheck = validatePostingPeriodRange({
        periodCode: input.periodCode,
        startDate: input.startDate,
        endDate: input.endDate,
        existingPeriods,
        excludeId: existing?.id,
      });
      if (!rangeCheck.valid) {
        toast.error(rangeCheck.errors[0]);
        return false;
      }

      const now = new Date().toISOString();
      const docId = existing?.id || makeId('ap_per');
      const cleanCode = sanitizeString(input.periodCode, 32);
      const cleanName = sanitizeString(input.periodName || `Periode ${cleanCode}`, 80);
      const cleanNotes = input.notes ? sanitizeString(input.notes, 400) : '';
      const record: AccountingPeriod = {
        id: docId,
        periodCode: cleanCode,
        periodName: cleanName,
        startDate: input.startDate,
        endDate: input.endDate,
        status: input.status,
        notes: cleanNotes,
        lockedBy:
          input.status === 'Locked'
            ? currentUser.uid
            : input.status === 'Open'
              ? null
              : existing?.lockedBy ?? null,
        lockedByName:
          input.status === 'Locked'
            ? currentUser.displayName
            : input.status === 'Open'
              ? ''
              : existing?.lockedByName ?? '',
        lockedAt:
          input.status === 'Locked'
            ? now
            : input.status === 'Open'
              ? null
              : existing?.lockedAt ?? null,
        closedBy:
          input.status === 'Closed' ? currentUser.uid : existing?.closedBy ?? null,
        closedByName:
          input.status === 'Closed'
            ? currentUser.displayName
            : existing?.closedByName ?? '',
        closedAt:
          input.status === 'Closed' ? now : existing?.closedAt ?? null,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevPeriods = state.accountingPeriods || [];
      const prevClosings = state.periodClosings;
      setState((prev) => {
        const list = prev.accountingPeriods || [];
        const hasExisting = list.some((p) => p.id === docId || p.periodCode === cleanCode);
        const nextPeriods = hasExisting
          ? list.map((p) => (p.id === docId || p.periodCode === cleanCode ? record : p))
          : [record, ...list];

        let nextClosings = prev.periodClosings;
        if (/^\d{4}-\d{2}$/.test(cleanCode)) {
          const isBlocked = input.status === 'Locked' || input.status === 'Closed';
          const hasLock = prev.periodClosings.some((l) => l.periodKey === cleanCode);
          const syncLock: AccountingPeriodLock = {
            id: prev.periodClosings.find((l) => l.periodKey === cleanCode)?.id || makeId('per'),
            periodKey: cleanCode,
            locked: isBlocked,
            ...(cleanNotes ? { notes: cleanNotes } : {}),
            lockedBy: currentUser.uid,
            lockedByName: currentUser.displayName,
            lockedAt: now,
            updatedAt: now,
          };
          nextClosings = hasLock
            ? prev.periodClosings.map((l) => (l.periodKey === cleanCode ? syncLock : l))
            : [syncLock, ...prev.periodClosings];
        }

        return {
          ...prev,
          accountingPeriods: nextPeriods,
          periodClosings: nextClosings,
        };
      });

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const res = await managePostingPeriodRpc({
            companyId: activeCompanyId,
            periodId: existing?.id,
            periodCode: cleanCode,
            periodName: cleanName,
            startDate: input.startDate,
            endDate: input.endDate,
            status: input.status,
            notes: cleanNotes,
          });
          if (res?.id && res.id !== docId) {
            setState((prev) => ({
              ...prev,
              accountingPeriods: (prev.accountingPeriods || []).map((p) =>
                p.id === docId ? { ...p, id: res.id } : p
              ),
            }));
          }
        } catch (err) {
          setState((prev) => ({
            ...prev,
            accountingPeriods: prevPeriods,
            periodClosings: prevClosings,
          }));
          toast.error(
            `Gagal menyimpan Posting Period: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Accounting',
        `Posting Period ${cleanCode} -> ${input.status}`,
        docId,
        cleanCode,
        `${input.startDate} s/d ${input.endDate}${cleanNotes ? ` (${cleanNotes})` : ''}`
      );
      toast.success(`Posting Period ${cleanCode} diset ke status ${input.status}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.accountingPeriods, state.periodClosings]
  );

  const transitionPostingPeriodStatus = useCallback(
    async (
      periodId: string,
      nextStatus: PostingPeriodStatus,
      notes?: string
    ): Promise<boolean> => {
      const target = (state.accountingPeriods || []).find((p) => p.id === periodId);
      if (!target) {
        toast.error('Posting period tidak ditemukan.');
        return false;
      }
      return savePostingPeriod({
        id: target.id,
        periodCode: target.periodCode,
        periodName: target.periodName,
        startDate: target.startDate,
        endDate: target.endDate,
        status: nextStatus,
        notes: notes !== undefined ? notes : target.notes,
      });
    },
    [savePostingPeriod, state.accountingPeriods]
  );

  const deletePostingPeriod = useCallback(
    async (periodId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus Posting Period.');
        return false;
      }
      const target = (state.accountingPeriods || []).find((p) => p.id === periodId);
      if (!target) return false;
      if (target.status === 'Closed') {
        toast.error(`Periode ${target.periodCode} berstatus Closed permanen dan tidak boleh dihapus.`);
        return false;
      }

      const prevPeriods = state.accountingPeriods || [];
      setState((prev) => ({
        ...prev,
        accountingPeriods: (prev.accountingPeriods || []).filter((p) => p.id !== periodId),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deletePostingPeriodInSupabase(activeCompanyId, periodId);
        } catch (err) {
          setState((prev) => ({ ...prev, accountingPeriods: prevPeriods }));
          toast.error(
            `Gagal menghapus Posting Period: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Accounting',
        `Hapus Posting Period ${target.periodCode}`,
        periodId,
        target.periodCode
      );
      toast.success(`Posting Period ${target.periodCode} dihapus.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.accountingPeriods]
  );

  const saveGlAccountDetermination = useCallback(
    async (config: Partial<GlAccountDetermination>): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin mengubah pemetaan akun G/L otomatis.');
        return false;
      }
      const now = new Date().toISOString();
      const prevDet = state.glAccountDeterminations;
      const merged: GlAccountDetermination = {
        id: prevDet?.id || makeId('gl_det'),
        companyId: activeCompanyId || prevDet?.companyId,
        inventoryAccountId: config.inventoryAccountId ?? prevDet?.inventoryAccountId ?? null,
        grniAccountId: config.grniAccountId ?? prevDet?.grniAccountId ?? null,
        cogsAccountId: config.cogsAccountId ?? prevDet?.cogsAccountId ?? null,
        revenueAccountId: config.revenueAccountId ?? prevDet?.revenueAccountId ?? null,
        arAccountId: config.arAccountId ?? prevDet?.arAccountId ?? null,
        apAccountId: config.apAccountId ?? prevDet?.apAccountId ?? null,
        ppnMasukanAccountId: config.ppnMasukanAccountId ?? prevDet?.ppnMasukanAccountId ?? null,
        ppnKeluaranAccountId: config.ppnKeluaranAccountId ?? prevDet?.ppnKeluaranAccountId ?? null,
        realizedFxGainAccountId: config.realizedFxGainAccountId ?? prevDet?.realizedFxGainAccountId ?? null,
        realizedFxLossAccountId: config.realizedFxLossAccountId ?? prevDet?.realizedFxLossAccountId ?? null,
        unrealizedFxGainAccountId: config.unrealizedFxGainAccountId ?? prevDet?.unrealizedFxGainAccountId ?? null,
        unrealizedFxLossAccountId: config.unrealizedFxLossAccountId ?? prevDet?.unrealizedFxLossAccountId ?? null,
        defaultCashBankAccountId: config.defaultCashBankAccountId ?? prevDet?.defaultCashBankAccountId ?? null,
        updatedBy: currentUser.uid,
        createdAt: prevDet?.createdAt || now,
        updatedAt: now,
      };

      setState((prev) => ({
        ...prev,
        glAccountDeterminations: merged,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await upsertGlDeterminationRpc(activeCompanyId, merged);
        } catch (err) {
          setState((prev) => ({ ...prev, glAccountDeterminations: prevDet }));
          toast.error(
            `Gagal menyimpan GL Account Determination: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Accounting',
        'Update GL Account Determination',
        merged.id,
        'SAP G/L Mapping'
      );
      toast.success('Pemetaan akun G/L otomatis (SAP G/L Determination) berhasil disimpan.');
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.glAccountDeterminations]
  );

  // =========================================================================
  // Tahap 3: Inventory Valuation (FIFO / Moving Avg) & Landed Cost
  // =========================================================================
  const updateProductValuationMethod = useCallback(
    async (
      productId: string,
      valuationMethod: InventoryValuationMethod,
      unitWeightKg?: number
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin mengubah metode valuasi persediaan.');
        return false;
      }
      const prod = state.products.find((p) => p.id === productId);
      if (!prod) return false;
      const now = new Date().toISOString();
      const nextWeight =
        unitWeightKg !== undefined
          ? Math.max(0.0001, Number(unitWeightKg) || 1)
          : prod.unitWeightKg ?? 1;

      const prevSnap = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId
            ? { ...p, valuationMethod, unitWeightKg: nextWeight, updatedAt: now }
            : p
        ),
        inventoryCostLayers: (prev.inventoryCostLayers || []).map((l) =>
          l.productId === productId ? { ...l, valuationMethod, updatedAt: now } : l
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await updateProductValuationMethodInSupabase({
            companyId: activeCompanyId,
            productId,
            valuationMethod,
            unitWeightKg: nextWeight,
          });
        } catch (err) {
          setState(prevSnap);
          toast.error(
            `Gagal memperbarui metode valuasi ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Inventory',
        `Update Valuasi HPP ${prod.sku}`,
        prod.id,
        prod.sku,
        `Metode: ${valuationMethod}; Berat: ${nextWeight} Kg`
      );
      toast.success(`Valuasi ${prod.sku} diperbarui ke ${valuationMethod === 'FIFO' ? 'FIFO' : 'Moving Average'} (${nextWeight} Kg).`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state]
  );

  const createAndPostLandedCost = useCallback(
    async (input: {
      goodsReceiptId: string;
      postingDate: string;
      allocationMethod: LandedCostAllocationMethod;
      creditAccountType: LandedCostCreditAccountType;
      vendorName: string;
      referenceNumber: string;
      customsDutyIdr: number;
      freightIdr: number;
      insuranceIdr: number;
      otherChargesIdr: number;
      notes?: string;
    }): Promise<boolean> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'inventory:write') &&
          !hasPermission(currentUser.role, 'po:receive') &&
          !hasPermission(currentUser.role, 'accounting:write'))
      ) {
        toast.error('Role Anda tidak memiliki izin memposting Landed Cost.');
        return false;
      }

      const postingDate = sanitizeString(input.postingDate, 24) || new Date().toISOString().slice(0, 10);
      const lockCheck = isDateInClosedPeriod(
        postingDate,
        state.periodClosings,
        state.accountingPeriods
      );
      if (lockCheck.locked) {
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} berstatus ${lockCheck.status || 'Closed'}. Tidak dapat memposting Landed Cost.`
        );
        return false;
      }

      const customsDutyIdr = Math.round(Math.max(0, Number(input.customsDutyIdr) || 0) * 100) / 100;
      const freightIdr = Math.round(Math.max(0, Number(input.freightIdr) || 0) * 100) / 100;
      const insuranceIdr = Math.round(Math.max(0, Number(input.insuranceIdr) || 0) * 100) / 100;
      const otherChargesIdr = Math.round(Math.max(0, Number(input.otherChargesIdr) || 0) * 100) / 100;
      const totalLandedCostIdr =
        Math.round((customsDutyIdr + freightIdr + insuranceIdr + otherChargesIdr) * 100) / 100;

      if (totalLandedCostIdr <= 0) {
        toast.error('Total biaya Landed Cost (Bea Masuk / Ongkir / Asuransi / Lainnya) harus > Rp 0.');
        return false;
      }

      let grpo = (state.goodsReceipts || []).find((g) => g.id === input.goodsReceiptId);
      if (!grpo && input.goodsReceiptId.startsWith('po_')) {
        const po = state.purchaseOrders.find((p) => p.id === input.goodsReceiptId);
        if (po) {
          const receivedItems = po.items.filter((it) => !it.isService && it.fulfilledQty > 0);
          grpo = {
            id: po.id,
            grpoNumber: `GR-${po.poNumber}`,
            purchaseOrderId: po.id,
            purchaseOrderNumber: po.poNumber,
            supplierId: po.supplierId,
            supplierName: po.supplierName,
            warehouseId: po.warehouseId,
            warehouseName: po.warehouseName,
            currency: po.currency,
            exchangeRate: po.exchangeRate,
            receiptDate: postingDate,
            status: 'Open',
            isPosted: true,
            items: receivedItems.map((it, idx) => {
              const prod = state.products.find((p) => p.id === it.productId);
              return {
                id: `${po.id}_gri_${idx}`,
                goodsReceiptId: po.id,
                purchaseOrderId: po.id,
                poItemIndex: idx,
                productId: it.productId,
                sku: it.sku,
                productName: it.productName,
                uomCode: it.uomCode,
                isService: false,
                orderedQty: it.qty,
                receivedQty: it.fulfilledQty,
                invoicedQty: it.fulfilledQty,
                returnedQty: 0,
                unitPrice: it.unitPrice,
                lineTotal: Math.round(it.fulfilledQty * it.unitPrice * 100) / 100,
                landedCostIdr: 0,
                unitWeightKg: prod?.unitWeightKg ?? 1,
              };
            }),
            subtotal: po.subtotal,
            taxAmount: po.taxAmount,
            totalAmount: po.totalAmount,
            createdBy: currentUser.uid,
            createdByName: currentUser.displayName,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        }
      }

      if (!grpo) {
        toast.error('Dokumen GRPO referensi tidak ditemukan.');
        return false;
      }

      const grpoFx =
        grpo.currency === 'IDR'
          ? 1
          : Math.max(1, Number(grpo.exchangeRate) || state.settings.defaultExchangeRateUsdIdr);

      const physicalItems = grpo.items.filter((it) => !it.isService && it.receivedQty > 0);
      if (physicalItems.length === 0) {
        toast.error('GRPO tidak memiliki item fisik yang dapat dibebankan Landed Cost.');
        return false;
      }

      const lcId = makeId('lc');
      const landedCostNumber = buildNextSequentialDocNumber(
        'LC-2026-',
        (state.landedCosts || []).map((l) => l.landedCostNumber),
        1
      );

      const { allocations } = allocateLandedCostProportionally({
        landedCostId: lcId,
        method: input.allocationMethod,
        totalLandedCostIdr,
        items: physicalItems.map((it) => {
          const prod = state.products.find((p) => p.id === it.productId);
          return {
            goodsReceiptItemId: it.id,
            productId: it.productId,
            sku: it.sku,
            productName: it.productName,
            warehouseId: grpo!.warehouseId,
            qty: it.receivedQty,
            baseUnitCostIdr: convertToIdr(it.unitPrice, grpo!.currency, grpoFx),
            unitWeightKg: it.unitWeightKg ?? prod?.unitWeightKg ?? 1,
            existingLandedCostIdr: it.landedCostIdr ?? 0,
            isService: it.isService,
          };
        }),
      });

      const charges: LandedCostChargeLine[] = [];
      if (customsDutyIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'CUSTOMS_DUTY',
          label: 'Bea Masuk & Pajak Impor (PDRI)',
          amountIdr: customsDutyIdr,
        });
      }
      if (freightIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'OCEAN_FREIGHT',
          label: 'Ongkir Kapal / Kontainer / Trucking',
          amountIdr: freightIdr,
        });
      }
      if (insuranceIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'INSURANCE',
          label: 'Asuransi Pengiriman & Kargo',
          amountIdr: insuranceIdr,
        });
      }
      if (otherChargesIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'OTHER',
          label: 'Biaya Pelabuhan / THC / Handling',
          amountIdr: otherChargesIdr,
        });
      }

      const now = new Date().toISOString();
      const { updatedLayers, inventoryCapitalizedIdr, cogsAdjustedIdr } = applyLandedCostToLayers({
        layers: state.inventoryCostLayers || [],
        allocations,
        goodsReceiptId: grpo.id,
        landedCostNumber,
        updatedAt: now,
      });

      const draftLc: LandedCost = {
        id: lcId,
        landedCostNumber,
        goodsReceiptId: grpo.id,
        goodsReceiptNumber: grpo.grpoNumber,
        purchaseOrderId: grpo.purchaseOrderId || null,
        purchaseOrderNumber: grpo.purchaseOrderNumber,
        vendorName: sanitizeString(input.vendorName, 160) || 'Forwarder / EMKL',
        referenceBillNo: sanitizeString(input.referenceNumber, 80) || '-',
        postingDate,
        allocationMethod: input.allocationMethod,
        creditAccountType: input.creditAccountType,
        currency: 'IDR',
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        customsDutyIdr,
        oceanFreightIdr: freightIdr,
        insuranceIdr,
        otherChargesIdr,
        totalLandedCostIdr,
        charges,
        allocations,
        status: 'Posted',
        isPosted: true,
        notes: sanitizeString(input.notes || '', 400),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        postedAt: now,
        createdAt: now,
        updatedAt: now,
      };

      const journalLines = buildAutoJournalPreviewForLandedCost({
        landedCost: draftLc,
        inventoryCapitalizedIdr,
        cogsAdjustedIdr,
        chartOfAccounts: state.chartOfAccounts,
        determination: state.glAccountDeterminations,
      });
      const jCheck = validateBalancedJournalLines(journalLines);
      let lcJournal: JournalEntry | null = null;
      if (jCheck.valid) {
        const yearPrefix = `JRN-${postingDate.slice(0, 4) || '2026'}-`;
        const entryNumber = buildNextSequentialDocNumber(
          yearPrefix,
          state.journalEntries.map((j) => j.entryNumber),
          1
        );
        lcJournal = {
          id: makeId('jrn'),
          entryNumber,
          entryDate: postingDate,
          postingDate,
          journalType: 'Pembelian (AP)',
          referenceType: 'LANDED_COST',
          referenceId: lcId,
          referenceNumber: landedCostNumber,
          description: `Kapitalisasi Landed Cost ${landedCostNumber} (${grpo.grpoNumber}) — ${draftLc.vendorName}`,
          lines: journalLines,
          totalDebitIdr: jCheck.totalDebitIdr,
          totalCreditIdr: jCheck.totalCreditIdr,
          status: 'Posted',
          isAutoGenerated: true,
          sourceModule: 'INVENTORY',
          createdBy: currentUser.uid,
          createdByName: currentUser.displayName,
          createdAt: now,
          updatedAt: now,
        };
      }

      const affectedProductIds = new Set(
        allocations.map((a) => a.productId).filter((id): id is string => Boolean(id))
      );
      const allocByGri = new Map(
        allocations
          .filter((a) => Boolean(a.goodsReceiptItemId))
          .map((a) => [a.goodsReceiptItemId!, a])
      );

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        inventoryCostLayers: updatedLayers,
        landedCosts: [draftLc, ...(prev.landedCosts || [])],
        goodsReceipts: (prev.goodsReceipts || []).map((g) =>
          g.id === grpo!.id
            ? {
                ...g,
                items: g.items.map((it) => {
                  const al = allocByGri.get(it.id);
                  return al
                    ? { ...it, landedCostIdr: Math.round(((it.landedCostIdr || 0) + al.allocatedCostIdr) * 100) / 100 }
                    : it;
                }),
                updatedAt: now,
              }
            : g
        ),
        products: prev.products.map((p) => {
          if (!affectedProductIds.has(p.id)) return p;
          const nextAvg = recalculateProductMovingAvgCostIdr({
            product: p,
            costLayers: updatedLayers,
            usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
          });
          return { ...p, movingAvgCostIdr: nextAvg, updatedAt: now };
        }),
        journalEntries: lcJournal ? [lcJournal, ...prev.journalEntries] : prev.journalEntries,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveAndPostLandedCostRpc({
            companyId: activeCompanyId,
            landedCost: draftLc,
          });
        } catch (err) {
          setState(prevSnapshot);
          toast.error(
            `Gagal memposting Landed Cost ke database: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Inventory',
        `Posting Landed Cost ${landedCostNumber}`,
        lcId,
        landedCostNumber,
        `GRPO: ${grpo.grpoNumber}; Metode: ${input.allocationMethod}; Total: Rp ${totalLandedCostIdr.toLocaleString('id-ID')}`
      );
      toast.success(
        `Landed Cost ${landedCostNumber} berhasil diposting! HPP ${allocations.length} item & Jurnal Buku Besar diperbarui.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state]
  );

  const saveBudget = useCallback(
    async (input: {
      periodKey: string;
      targetRevenueIdr: number;
      maxCogsIdr: number;
      maxOpexIdr: number;
      notes?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'budget:write')) {
        toast.error('Role Anda tidak memiliki izin mengatur Budget Bulanan.');
        return false;
      }
      if (!/^\d{4}-\d{2}$/.test(input.periodKey)) {
        toast.error('Format periode budget harus YYYY-MM.');
        return false;
      }
      const now = new Date().toISOString();
      const existing = state.budgets.find((b) => b.periodKey === input.periodKey);
      const docId = existing?.id || makeId('bdg');
      const budget: MonthlyBudget = {
        id: docId,
        periodKey: input.periodKey,
        targetRevenueIdr: Math.max(0, Math.round(Number(input.targetRevenueIdr) || 0)),
        maxCogsIdr: Math.max(0, Math.round(Number(input.maxCogsIdr) || 0)),
        maxOpexIdr: Math.max(0, Math.round(Number(input.maxOpexIdr) || 0)),
        ...(input.notes ? { notes: sanitizeString(input.notes, 400) } : {}),
        updatedBy: currentUser.uid,
        updatedAt: now,
      };
      const prevBudgets = state.budgets;
      setState((prev) => {
        const exists = prev.budgets.some((b) => b.periodKey === input.periodKey || b.id === docId);
        return {
          ...prev,
          budgets: exists
            ? prev.budgets.map((b) =>
                b.periodKey === input.periodKey || b.id === docId ? budget : b
              )
            : [budget, ...prev.budgets],
        };
      });
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await upsertPeriodOrBudget('budgets', docId, { ...budget }, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, budgets: prevBudgets }));
          toast.error(`Gagal menyimpan budget ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit('Accounting', `Simpan Budget ${input.periodKey}`, docId, input.periodKey);
      toast.success(`Target & Budget periode ${input.periodKey} tersimpan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.budgets]
  );

  const updateInvoiceTaxNumber = useCallback(
    async (invoiceId: string, taxInvoiceNumber: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin mencatat Nomor Faktur Pajak.');
        return false;
      }
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv) return false;
      const cleanTaxNo = sanitizeString(taxInvoiceNumber, 48);
      const now = new Date().toISOString();
      const linkedSo = inv.referenceOrderId
        ? state.salesOrders.find((s) => s.id === inv.referenceOrderId)
        : undefined;

      const prevInvoices = state.invoices;
      const prevSos = state.salesOrders;
      setState((prev) => ({
        ...prev,
        invoices: prev.invoices.map((i) =>
          i.id === invoiceId ? { ...i, taxInvoiceNumber: cleanTaxNo, updatedAt: now } : i
        ),
        salesOrders: linkedSo
          ? prev.salesOrders.map((s) =>
              s.id === linkedSo.id ? { ...s, taxInvoiceNumber: cleanTaxNo, updatedAt: now } : s
            )
          : prev.salesOrders,
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('invoices', invoiceId, { taxInvoiceNumber: cleanTaxNo }, false, activeCompanyId);
          if (linkedSo) {
            await saveSupabaseRecord('salesOrders', linkedSo.id, { taxInvoiceNumber: cleanTaxNo }, false, activeCompanyId);
          }
        } catch (err) {
          setState((prev) => ({ ...prev, invoices: prevInvoices, salesOrders: prevSos }));
          toast.error(`Gagal menyimpan Nomor Faktur Pajak ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Accounting',
        `Update Faktur Pajak ${inv.invoiceNumber}`,
        invoiceId,
        cleanTaxNo
      );
      toast.success(`Nomor Faktur Pajak ${inv.invoiceNumber} diperbarui.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.invoices, state.salesOrders]
  );

  const deleteGoodsReturn = useCallback(
    async (returnId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus riwayat retur.');
        return false;
      }
      const target = state.goodsReturns.find((r) => r.id === returnId);
      if (!target) return false;
      const prevReturns = state.goodsReturns;
      setState((prev) => ({
        ...prev,
        goodsReturns: prev.goodsReturns.filter((r) => r.id !== returnId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('goodsReturns', returnId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, goodsReturns: prevReturns }));
          toast.error(`Gagal menghapus retur dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        target.returnType === 'PURCHASE_RETURN' ? 'Purchase Order' : 'Sales Order',
        `Hapus Riwayat Retur ${target.returnNumber}`,
        returnId,
        target.returnNumber
      );
      toast.success(`Riwayat retur ${target.returnNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.goodsReturns]
  );

  const deleteVendorRfq = useCallback(
    async (rfqId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus data Vendor RFQ.');
        return false;
      }
      const target = state.vendorRfqs.find((r) => r.id === rfqId);
      if (!target) return false;
      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        vendorRfqs: prev.vendorRfqs.filter((r) => r.id !== rfqId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('vendorRfqs', rfqId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, vendorRfqs: prevRfqs }));
          toast.error(`Gagal menghapus RFQ dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit('Purchase Order', `Hapus RFQ ${target.rfqNumber}`, rfqId, target.rfqNumber);
      toast.success(`RFQ ${target.rfqNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.vendorRfqs]
  );

  const deleteSalesQuotation = useCallback(
    async (quotationId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus data Sales Quotation.');
        return false;
      }
      const target = state.salesQuotations.find((q) => q.id === quotationId);
      if (!target) return false;
      const prevQuotes = state.salesQuotations;
      setState((prev) => ({
        ...prev,
        salesQuotations: prev.salesQuotations.filter((q) => q.id !== quotationId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('salesQuotations', quotationId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesQuotations: prevQuotes }));
          toast.error(`Gagal menghapus quotation dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Sales Order',
        `Hapus Quotation ${target.quotationNumber}`,
        quotationId,
        target.quotationNumber
      );
      toast.success(`Quotation ${target.quotationNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.salesQuotations]
  );

  const deleteStockMovement = useCallback(
    async (movementId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus riwayat mutasi stok.');
        return false;
      }
      const target = state.stockMovements.find((m) => m.id === movementId);
      if (!target) return false;
      const prevMovements = state.stockMovements;
      setState((prev) => ({
        ...prev,
        stockMovements: prev.stockMovements.filter((m) => m.id !== movementId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('stockMovements', movementId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, stockMovements: prevMovements }));
          toast.error(`Gagal menghapus mutasi stok dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Inventory',
        `Hapus Riwayat Stok ${target.referenceNumber || target.productName}`,
        movementId,
        target.productName
      );
      toast.success(`Riwayat mutasi stok (${target.productName}) dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.stockMovements]
  );

  const deleteChartAccount = useCallback(
    async (accountId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus Akun Buku Besar (CoA).');
        return false;
      }
      const target = state.chartOfAccounts.find((a) => a.id === accountId);
      if (!target) return false;
      const prevAccounts = state.chartOfAccounts;
      setState((prev) => ({
        ...prev,
        chartOfAccounts: prev.chartOfAccounts.filter((a) => a.id !== accountId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('chartOfAccounts', accountId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, chartOfAccounts: prevAccounts }));
          toast.error(`Gagal menghapus akun CoA dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit('Accounting', `Hapus Akun CoA ${target.code}`, accountId, target.name);
      toast.success(`Akun ${target.code} — ${target.name} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.chartOfAccounts]
  );

  const deleteInvoice = useCallback(
    async (invoiceId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus record Invoice AP/AR.');
        return false;
      }
      const target = state.invoices.find((i) => i.id === invoiceId);
      if (!target) return false;
      const prevInvoices = state.invoices;
      setState((prev) => ({
        ...prev,
        invoices: prev.invoices.filter((i) => i.id !== invoiceId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteInvoicesWithPayments([invoiceId], activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, invoices: prevInvoices }));
          toast.error(`Gagal menghapus invoice dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Accounting',
        `Hapus Invoice ${target.invoiceNumber}`,
        invoiceId,
        target.counterpartyName
      );
      toast.success(`Invoice ${target.invoiceNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.invoices]
  );

  const deletePeriodClosing = useCallback(
    async (periodId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus catatan tutup periode.');
        return false;
      }
      const target = state.periodClosings.find((p) => p.id === periodId);
      if (!target) return false;
      const prevClosings = state.periodClosings;
      setState((prev) => ({
        ...prev,
        periodClosings: prev.periodClosings.filter((p) => p.id !== periodId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('periodClosings', periodId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, periodClosings: prevClosings }));
          toast.error(`Gagal menghapus catatan tutup periode: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Accounting',
        `Hapus Record Periode ${target.periodKey}`,
        periodId,
        target.periodKey
      );
      toast.success(`Record closing periode ${target.periodKey} dihapus.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.periodClosings]
  );

  const deleteBudget = useCallback(
    async (budgetId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus target budget.');
        return false;
      }
      const target = state.budgets.find((b) => b.id === budgetId);
      if (!target) {
        toast.error('Target budget periode tersebut belum tersimpan di database.');
        return false;
      }
      const prevBudgets = state.budgets;
      setState((prev) => ({
        ...prev,
        budgets: prev.budgets.filter((b) => b.id !== budgetId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('budgets', budgetId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, budgets: prevBudgets }));
          toast.error(`Gagal menghapus budget dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      await recordAudit(
        'Accounting',
        `Hapus Target Budget ${target.periodKey}`,
        budgetId,
        target.periodKey
      );
      toast.success(`Target budget periode ${target.periodKey} dihapus.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.budgets]
  );

  const deleteAuditLog = useCallback(
    async (logId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus riwayat audit.');
        return false;
      }
      const prevAuditLogs = state.auditLogs;
      setState((prev) => ({
        ...prev,
        auditLogs: prev.auditLogs.filter((l) => l.id !== logId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('auditLogs', logId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, auditLogs: prevAuditLogs }));
          toast.error(`Gagal menghapus audit log dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      toast.success('Entri Audit Trail dihapus permanen.');
      return true;
    },
    [activeCompanyId, authMode, currentUser]
  );

  const deleteNotification = useCallback(
    async (notifId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus notifikasi sistem.');
        return false;
      }
      const prevNotifs = state.notifications;
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.filter((n) => n.id !== notifId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('notifications', notifId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, notifications: prevNotifs }));
          toast.error(`Gagal menghapus notifikasi dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return false;
        }
      }
      toast.success('Notifikasi sistem dihapus permanen.');
      return true;
    },
    [activeCompanyId, authMode, currentUser]
  );

  // =========================================================================
  // Bulk Action Handlers (List Multi-Select Operations)
  // =========================================================================
  const bulkDeleteFlatCollection = useCallback(
    async <K extends keyof ErpState>(
      stateKey: K,
      collectionKey: LogicalCollectionKey,
      ids: string[],
      auditModule: string,
      label: string
    ): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error(`Hanya Direktur yang dapat menghapus massal ${label}.`);
        return 0;
      }
      const uniqueIds = Array.from(new Set(ids)).filter(Boolean);
      if (uniqueIds.length === 0) return 0;
      const idSet = new Set(uniqueIds);
      let prevList: unknown = undefined;
      setState((prev) => {
        const list = prev[stateKey];
        if (!Array.isArray(list)) return prev;
        prevList = list;
        return {
          ...prev,
          [stateKey]: (list as unknown as Array<{ id: string }>).filter((item) => !idSet.has(item.id)),
        };
      });
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseMixedEntries(
            uniqueIds.map((id) => ({ col: collectionKey, id })),
            activeCompanyId
          );
        } catch (err) {
          if (prevList !== undefined) {
            setState((prev) => ({ ...prev, [stateKey]: prevList as ErpState[K] }));
          }
          toast.error(`Gagal menghapus massal ${label} di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return 0;
        }
      }
      await ensureSeedLocked();
      await recordAudit(auditModule, `Hapus Massal ${label}`, 'bulk_delete', `${uniqueIds.length} ${label}`);
      toast.success(`${uniqueIds.length} ${label} dihapus permanen.`);
      return uniqueIds.length;
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit]
  );

  const bulkDeletePurchaseOrders = useCallback(
    async (poIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus massal Purchase Order.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(poIds)).filter((id) =>
        state.purchaseOrders.some((p) => p.id === id)
      );
      if (uniqueIds.length === 0) return 0;
      const idSet = new Set(uniqueIds);
      const prevPos = state.purchaseOrders;
      setState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.filter((p) => !idSet.has(p.id)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deletePurchaseOrdersWithLogs(uniqueIds, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, purchaseOrders: prevPos }));
          toast.error(`Gagal menghapus massal PO dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return 0;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Procurement', 'Hapus Massal Purchase Order', 'bulk_po', `${uniqueIds.length} PO`);
      toast.success(`${uniqueIds.length} Purchase Order dihapus permanen.`);
      return uniqueIds.length;
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, state.purchaseOrders]
  );

  const bulkApprovePurchaseOrders = useCallback(
    async (poIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:approve')) {
        toast.error('Hanya Manager atau Direktur yang dapat menyetujui PO secara massal.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(poIds));
      let approvedCount = 0;
      let skippedCount = 0;
      const now = new Date().toISOString();
      const updatedMap = new Map<string, PurchaseOrder>();

      for (const poId of uniqueIds) {
        const po = state.purchaseOrders.find((p) => p.id === poId);
        if (!po || !canTransitionPoStatus(po.status, 'Approved by Manager')) {
          skippedCount += 1;
          continue;
        }
        const poTotalIdr = convertToIdr(
          po.totalAmount,
          po.currency,
          po.exchangeRate || state.settings.defaultExchangeRateUsdIdr
        );
        const needsDirector =
          po.approvalTierRequired === 'Direktur' ||
          requiresDirectorApproval(
            poTotalIdr,
            state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
          );
        if (needsDirector && !hasPermission(currentUser.role, 'director:approve')) {
          skippedCount += 1;
          continue;
        }
        const supplier = state.suppliers.find((s) => s.id === po.supplierId);
        if (supplier) {
          const supCheck = validateSupplierForPurchaseOrder({ supplier, totalAmountIdr: poTotalIdr });
          if (!supCheck.allowed) {
            skippedCount += 1;
            continue;
          }
        }
        const logEntry = {
          id: makeId('log'),
          action: needsDirector
            ? 'Disetujui Massal Direktur (Tier High-Value)'
            : 'Disetujui Massal ke Approved by Manager',
          actorId: currentUser.uid,
          actorName: currentUser.displayName,
          timestamp: now,
        };
        const approvedBy = currentUser.uid;
        const directorApprovedBy = needsDirector ? currentUser.uid : po.directorApprovedBy;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord(
              'purchaseOrders',
              poId,
              {
                status: 'Approved by Manager',
                approvedBy,
                ...(directorApprovedBy ? { directorApprovedBy } : {}),
              },
              false,
              activeCompanyId
            );
            try {
              await appendPoLog(poId, logEntry, activeCompanyId);
            } catch (logErr) {
              console.warn('[bulkApprovePurchaseOrders] appendPoLog non-fatal:', logErr);
            }
          } catch (err) {
            toast.error(`Gagal approve ${po.poNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            skippedCount += 1;
            continue;
          }
        }
        updatedMap.set(poId, {
          ...po,
          status: 'Approved by Manager',
          approvedBy,
          ...(directorApprovedBy ? { directorApprovedBy } : {}),
          updatedAt: now,
          logs: [...(po.logs || []), logEntry],
        });
        approvedCount += 1;
      }

      if (updatedMap.size > 0) {
        setState((prev) => ({
          ...prev,
          purchaseOrders: prev.purchaseOrders.map((p) => updatedMap.get(p.id) || p),
        }));
        await recordAudit('Procurement', 'Approve Massal PO', 'bulk_approve_po', `${approvedCount} PO`);
      }

      if (approvedCount > 0) {
        toast.success(
          skippedCount > 0
            ? `${approvedCount} PO disetujui. ${skippedCount} PO dilewati karena status/otoritas tidak memenuhi syarat.`
            : `${approvedCount} Purchase Order berhasil disetujui.`
        );
      } else {
        toast.info('Tidak ada PO terpilih yang memenuhi syarat persetujuan.');
      }
      return approvedCount;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.purchaseOrders, state.settings.defaultExchangeRateUsdIdr, state.settings.managerApprovalLimitIdr, state.suppliers]
  );

  const bulkDeleteSalesOrders = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('salesOrders', 'salesOrders', ids, 'Sales', 'Sales Order'),
    [bulkDeleteFlatCollection]
  );

  const bulkConfirmSalesOrders = useCallback(
    async (soIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Role Anda tidak memiliki izin mengonfirmasi Sales Order.');
        return 0;
      }
      let confirmedCount = 0;
      let skippedCount = 0;
      for (const soId of Array.from(new Set(soIds))) {
        const so = state.salesOrders.find((s) => s.id === soId);
        if (!so || so.status !== 'Draft') {
          skippedCount += 1;
          continue;
        }
        await transitionSalesOrder(soId, 'Confirmed');
        confirmedCount += 1;
      }
      if (confirmedCount === 0 && skippedCount > 0) {
        toast.info('Hanya Sales Order berstatus Draft yang dapat dikonfirmasi massal.');
      }
      return confirmedCount;
    },
    [currentUser, state.salesOrders, transitionSalesOrder]
  );

  const bulkDeleteQuotations = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('salesQuotations', 'salesQuotations', ids, 'Sales Order', 'Sales Quotation'),
    [bulkDeleteFlatCollection]
  );

  const bulkUpdateQuotationStatuses = useCallback(
    async (ids: string[], status: QuotationStatus): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Akses ditolak untuk memperbarui status Quotation.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(ids));
      const now = new Date().toISOString();
      const updatedIds = new Set<string>();
      for (const qId of uniqueIds) {
        const q = state.salesQuotations.find((x) => x.id === qId);
        if (!q || q.status === 'Converted' || q.status === status) continue;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord('salesQuotations', qId, { status }, false, activeCompanyId);
          } catch (err) {
            toast.error(`Gagal memperbarui ${q.quotationNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            continue;
          }
        }
        updatedIds.add(qId);
      }
      if (updatedIds.size === 0) {
        toast.info('Tidak ada Quotation non-Converted yang diperbarui.');
        return 0;
      }
      setState((prev) => ({
        ...prev,
        salesQuotations: prev.salesQuotations.map((q) =>
          updatedIds.has(q.id) ? { ...q, status, updatedAt: now } : q
        ),
      }));
      await recordAudit('Sales Order', `Update Massal Quotation -> ${status}`, 'bulk_qt', `${updatedIds.size} quotation`);
      toast.success(`${updatedIds.size} Quotation diperbarui ke ${status}.`);
      return updatedIds.size;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.salesQuotations]
  );

  const bulkDeleteGoodsReturns = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('goodsReturns', 'goodsReturns', ids, 'Inventory', 'Riwayat Retur'),
    [bulkDeleteFlatCollection]
  );

  const bulkCompleteGoodsReturns = useCallback(
    async (ids: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Role Anda tidak memiliki izin memproses retur.');
        return 0;
      }
      let done = 0;
      for (const retId of Array.from(new Set(ids))) {
        const ret = state.goodsReturns.find((r) => r.id === retId);
        if (!ret || ret.status !== 'Pending') continue;
        const ok = await completeGoodsReturn(retId);
        if (ok) done += 1;
      }
      if (done === 0) {
        toast.info('Tidak ada retur berstatus Pending yang dapat diselesaikan.');
      }
      return done;
    },
    [completeGoodsReturn, currentUser, state.goodsReturns]
  );

  const bulkCancelGoodsReturns = useCallback(
    async (ids: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Akses ditolak.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(ids));
      const now = new Date().toISOString();
      const updated = new Set<string>();
      for (const retId of uniqueIds) {
        const ret = state.goodsReturns.find((r) => r.id === retId);
        if (!ret || ret.status !== 'Pending') continue;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord('goodsReturns', retId, { status: 'Cancelled' }, false, activeCompanyId);
          } catch (err) {
            toast.error(`Gagal membatalkan ${ret.returnNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            continue;
          }
        }
        updated.add(retId);
      }
      if (updated.size === 0) {
        toast.info('Hanya retur berstatus Pending yang dapat dibatalkan.');
        return 0;
      }
      setState((prev) => ({
        ...prev,
        goodsReturns: prev.goodsReturns.map((r) =>
          updated.has(r.id) ? { ...r, status: 'Cancelled', updatedAt: now } : r
        ),
      }));
      await recordAudit('Inventory', 'Batalkan Massal Retur', 'bulk_cancel_ret', `${updated.size} retur`);
      toast.info(`${updated.size} retur dibatalkan.`);
      return updated.size;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.goodsReturns]
  );

  const bulkDeleteVendorRfqs = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('vendorRfqs', 'vendorRfqs', ids, 'Purchase Order', 'Vendor RFQ'),
    [bulkDeleteFlatCollection]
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
    [activeCompanyId, authMode, currentUser, recordAudit, state.suppliers]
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
    [activeCompanyId, authMode, currentUser, recordAudit]
  );

  const bulkDeleteStockMovements = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('stockMovements', 'stockMovements', ids, 'Inventory', 'Riwayat Mutasi Stok'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteInventoryBatches = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('inventoryBatches', 'inventoryBatches', ids, 'Inventory', 'Batch / Serial'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteChartAccounts = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('chartOfAccounts', 'chartOfAccounts', ids, 'Accounting', 'Akun CoA'),
    [bulkDeleteFlatCollection]
  );

  const bulkVoidJournalEntries = useCallback(
    async (entryIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Role Anda tidak memiliki izin mem-Void jurnal.');
        return 0;
      }
      const now = new Date().toISOString();
      const updatedIds = new Set<string>();
      let lockedSkipped = 0;

      for (const entryId of Array.from(new Set(entryIds))) {
        const target = state.journalEntries.find((j) => j.id === entryId);
        if (!target || target.status === 'Void') continue;
        const lockCheck = isDateInClosedPeriod(target.entryDate, state.periodClosings, state.accountingPeriods);
        if (lockCheck.locked) {
          lockedSkipped += 1;
          continue;
        }
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord('journalEntries', entryId, { status: 'Void' }, false, activeCompanyId);
          } catch (err) {
            toast.error(`Gagal void jurnal ${target.entryNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            continue;
          }
        }
        updatedIds.add(entryId);
      }

      if (updatedIds.size > 0) {
        setState((prev) => ({
          ...prev,
          journalEntries: prev.journalEntries.map((j) =>
            updatedIds.has(j.id) ? { ...j, status: 'Void', updatedAt: now } : j
          ),
        }));
        await recordAudit('Accounting', 'Void Massal Jurnal', 'bulk_void_jrn', `${updatedIds.size} jurnal`);
        toast.success(
          lockedSkipped > 0
            ? `${updatedIds.size} jurnal di-Void. ${lockedSkipped} jurnal periode tertutup dilewati.`
            : `${updatedIds.size} jurnal berhasil dibatalkan (Void).`
        );
      } else {
        toast.info(
          lockedSkipped > 0
            ? 'Semua jurnal terpilih berada di periode akuntansi tertutup.'
            : 'Tidak ada jurnal berstatus Posted yang dipilih.'
        );
      }
      return updatedIds.size;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.accountingPeriods, state.journalEntries, state.periodClosings]
  );

  const bulkDeleteJournalEntries = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('journalEntries', 'journalEntries', ids, 'Accounting', 'Jurnal Akuntansi'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteInvoices = useCallback(
    async (invoiceIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus massal Invoice AP/AR.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(invoiceIds)).filter((id) =>
        state.invoices.some((i) => i.id === id)
      );
      if (uniqueIds.length === 0) return 0;
      const idSet = new Set(uniqueIds);
      const prevInvoices = state.invoices;
      setState((prev) => ({
        ...prev,
        invoices: prev.invoices.filter((i) => !idSet.has(i.id)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteInvoicesWithPayments(uniqueIds, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, invoices: prevInvoices }));
          toast.error(`Gagal menghapus massal invoice dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`);
          return 0;
        }
      }
      await recordAudit('Accounting', 'Hapus Massal Invoice AP/AR', 'bulk_inv', `${uniqueIds.length} invoice`);
      toast.success(`${uniqueIds.length} Invoice dihapus permanen.`);
      return uniqueIds.length;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, state.invoices]
  );

  const bulkMarkNotificationsRead = useCallback(
    async (notifIds: string[]): Promise<number> => {
      if (!currentUser) return 0;
      const targetIds = new Set(notifIds);
      const toMark = state.notifications.filter(
        (n) => targetIds.has(n.id) && !(n.readBy || []).includes(currentUser.uid)
      );
      if (toMark.length === 0) {
        toast.info('Notifikasi terpilih sudah berstatus dibaca.');
        return 0;
      }
      const updatedReadMap = new Map<string, string[]>();
      for (const n of toMark) {
        const readBy = Array.from(new Set([...(n.readBy || []), currentUser.uid]));
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await markNotificationReadInSupabase(n.id, readBy, activeCompanyId);
          } catch (err) {
            toast.error(`Gagal menandai notifikasi dibaca: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            continue;
          }
        }
        updatedReadMap.set(n.id, readBy);
      }
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          updatedReadMap.has(n.id) ? { ...n, readBy: updatedReadMap.get(n.id)! } : n
        ),
      }));
      toast.success(`${toMark.length} notifikasi ditandai sudah dibaca.`);
      return toMark.length;
    },
    [activeCompanyId, authMode, currentUser, state.notifications]
  );

  const bulkDeleteNotifications = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('notifications', 'notifications', ids, 'System', 'Notifikasi'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteAuditLogs = useCallback(
    (ids: string[]) => bulkDeleteFlatCollection('auditLogs', 'auditLogs', ids, 'System', 'Audit Log'),
    [bulkDeleteFlatCollection]
  );

  const auditAndSyncErpIntegrations = useCallback(async (): Promise<{
    repairedCount: number;
    summary: string;
  }> => {
    if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
      toast.error('Hanya Akunting atau Direktur yang dapat menjalankan audit & sinkronisasi ERP.');
      return { repairedCount: 0, summary: '' };
    }
    const now = new Date().toISOString();
    const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
    if (lockCheck.locked) {
      toast.error(`Periode ${lockCheck.periodKey} sudah ditutup (Closed). Sinkronisasi jurnal diblokir.`);
      return { repairedCount: 0, summary: '' };
    }

    const newInvoices: AccountingInvoice[] = [];
    const newJournals: JournalEntry[] = [];
    const newMovements: StockMovement[] = [];
    const updatedProductsMap: Record<string, Record<string, number>> = {};
    const updatedPoPatches = new Map<string, PurchaseOrder>();
    const updatedSoPatches = new Map<string, SalesOrder>();

    const workingStocks: Record<string, Record<string, number>> = {};
    let journalOffset = 0;
    let grRepaired = 0;
    let apRepaired = 0;
    let arRepaired = 0;
    let jrnRepaired = 0;

    // 1. Audit PO -> Inventory GR (for Fully Received / Closed) & AP Invoice
    const relevantPos = state.purchaseOrders.filter((p) =>
      ['Partially Received', 'Fully Received', 'Closed'].includes(p.status)
    );
    for (const po of relevantPos) {
      let currentPo = po;
      if (po.status === 'Fully Received' || po.status === 'Closed') {
        let poItemUpdated = false;
        const patchedItems = po.items.map((item, idx) => {
          const remaining = Math.max(0, Number(item.qty || 0) - Number(item.fulfilledQty || 0));
          if (remaining <= 0) return item;
          poItemUpdated = true;
          grRepaired += 1;
          const prod = state.products.find((p) => p.id === item.productId);
          const isService = Boolean(item.isService || prod?.isService);
          if (!isService && prod) {
            const baseStocks = workingStocks[prod.id] || { ...prod.warehouseStocks };
            const beforeQty = baseStocks[po.warehouseId] ?? 0;
            const afterQty = beforeQty + remaining;
            workingStocks[prod.id] = { ...baseStocks, [po.warehouseId]: afterQty };
            updatedProductsMap[prod.id] = workingStocks[prod.id];
            newMovements.push({
              id: makeId('mov'),
              movementNumber: `GR-SYNC-${Date.now().toString().slice(-5)}-${grRepaired}-${idx + 1}`,
              type: 'GOODS_RECEIPT',
              referenceType: 'PO',
              referenceId: po.id,
              referenceNumber: po.poNumber,
              productId: prod.id,
              productSku: prod.sku,
              productName: prod.name,
              warehouseId: po.warehouseId,
              warehouseName: po.warehouseName,
              quantityDelta: remaining,
              beforeQty,
              afterQty,
              unitCost: item.unitPrice,
              notes: `Sync Auto-GR dari ${po.poNumber} (${po.status})`,
              createdBy: currentUser.uid,
              createdByName: currentUser.displayName,
              createdAt: now,
            });
          }
          return { ...item, fulfilledQty: item.qty };
        });
        if (poItemUpdated) {
          currentPo = {
            ...po,
            items: patchedItems,
            updatedAt: now,
            logs: [
              ...(po.logs || []),
              {
                id: makeId('log'),
                action: 'Audit Sync GR / Stok Otomatis',
                actorId: currentUser.uid,
                actorName: currentUser.displayName,
                timestamp: now,
              },
            ],
          };
          updatedPoPatches.set(po.id, currentPo);
        }
      }

      const hasAp = state.invoices.some(
        (inv) => inv.referenceOrderId === po.id && inv.ledgerType === 'AP'
      );
      if (!hasAp) {
        const supplier = state.suppliers.find((s) => s.id === currentPo.supplierId);
        const subtotal = currentPo.subtotal ?? 0;
        const totalAmount = currentPo.totalAmount ?? 0;
        const dueDate = new Date(Date.now() + (supplier?.paymentTermDays ?? 30) * 86400000)
          .toISOString()
          .slice(0, 10);

        const newApInvoice: AccountingInvoice = {
          id: makeId('inv_ap'),
          invoiceNumber: `INV-AP-${Date.now().toString().slice(-6)}_${apRepaired}`,
          ledgerType: 'AP',
          counterpartyId: currentPo.supplierId,
          counterpartyName: currentPo.supplierName,
          referenceOrderId: currentPo.id,
          referenceOrderNumber: currentPo.poNumber,
          currency: currentPo.currency,
          exchangeRate: currentPo.exchangeRate || state.settings.defaultExchangeRateUsdIdr,
          totalAmount,
          paidAmount: 0,
          balanceDue: totalAmount,
          status: 'UNPAID',
          issueDate: now.slice(0, 10),
          dueDate,
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
          payments: [],
        };

        const fxRate = currentPo.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
        const { stockSubtotal, serviceSubtotal } = splitOrderSubtotalByService(
          currentPo.items,
          state.products
        );
        const {
          taxIdr,
          totalIdr: totalApIdr,
          stockSubtotalIdr,
          serviceSubtotalIdr,
        } = computeBalancedIdrSplit(
          subtotal,
          totalAmount,
          currentPo.currency,
          fxRate,
          stockSubtotal,
          serviceSubtotal
        );
        const serviceNames = currentPo.items
          .filter((it) => isServiceOrderItem(it, state.products))
          .map((it) => it.productName)
          .filter(Boolean);

        const autoJournal = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Pembelian (AP)',
          referenceType: 'INVOICE_AP',
          referenceId: newApInvoice.id,
          referenceNumber: newApInvoice.invoiceNumber,
          description: `Sync PO-to-GL ${currentPo.poNumber} — ${currentPo.supplierName || 'Supplier'}`,
          sequenceOffset: journalOffset,
          rawLines: [
            {
              preferredAccountId: 'coa_1301',
              fallbackCode: '1301',
              fallbackName: 'Persediaan Barang Dagang',
              debitIdr: stockSubtotalIdr,
              creditIdr: 0,
              memo: `Persediaan PO ${currentPo.poNumber}`,
            },
            {
              preferredAccountId: 'coa_6103',
              fallbackCode: '6103',
              fallbackName: 'Beban Ekspedisi & Pengiriman',
              debitIdr: serviceSubtotalIdr,
              creditIdr: 0,
              memo:
                serviceNames.length > 0
                  ? `${serviceNames.join(', ')} (${currentPo.poNumber})`
                  : `Beban Jasa / Non-Stok (${currentPo.poNumber})`,
            },
            ...(taxIdr > 0
              ? [
                  {
                    preferredAccountId: 'coa_1401',
                    fallbackCode: '1401',
                    fallbackName: 'PPN Masukan',
                    debitIdr: taxIdr,
                    creditIdr: 0,
                    memo: `PPN Masukan ${newApInvoice.invoiceNumber}`,
                  },
                ]
              : []),
            {
              preferredAccountId: 'coa_2101',
              fallbackCode: '2101',
              fallbackName: 'Hutang Usaha (AP)',
              debitIdr: 0,
              creditIdr: totalApIdr,
              memo: `Hutang ${currentPo.supplierName || ''}`,
            },
          ],
        });

        newInvoices.push(newApInvoice);
        apRepaired += 1;
        if (autoJournal) {
          newJournals.push(autoJournal);
          journalOffset += 1;
          jrnRepaired += 1;
        }
      }
    }

    // 2. Audit SO (Invoiced / Closed) -> AR Invoice & AR/COGS Journals
    const relevantSos = state.salesOrders.filter((s) =>
      ['Invoiced', 'Closed'].includes(s.status)
    );
    for (const so of relevantSos) {
      const existingAr = state.invoices.find(
        (inv) =>
          inv.ledgerType === 'AR' &&
          (inv.referenceOrderId === so.id ||
            (so.invoiceNumber && inv.invoiceNumber === so.invoiceNumber))
      );
      if (!existingAr) {
        const invNo = so.invoiceNumber || `INV-AR-${Date.now().toString().slice(-6)}_${arRepaired}`;
        const createdAr: AccountingInvoice = {
          id: makeId('inv_ar'),
          invoiceNumber: invNo,
          ledgerType: 'AR',
          counterpartyId: so.customerId,
          counterpartyName: so.customerName,
          referenceOrderId: so.id,
          referenceOrderNumber: so.soNumber,
          currency: so.currency,
          exchangeRate: state.settings.defaultExchangeRateUsdIdr,
          totalAmount: so.totalAmount,
          paidAmount: 0,
          balanceDue: so.totalAmount,
          status: 'UNPAID',
          issueDate: now.slice(0, 10),
          dueDate: so.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
          payments: [],
        };
        if (!so.invoiceNumber) {
          updatedSoPatches.set(so.id, { ...so, invoiceNumber: invNo, updatedAt: now });
        }

        const fxRate = state.settings.defaultExchangeRateUsdIdr;
        const { stockSubtotal, serviceSubtotal } = splitOrderSubtotalByService(
          so.items,
          state.products
        );
        const {
          taxIdr: ppnOutIdr,
          totalIdr: totalArIdr,
          stockSubtotalIdr,
          serviceSubtotalIdr,
        } = computeBalancedIdrSplit(
          so.subtotal ?? so.totalAmount,
          so.totalAmount,
          so.currency,
          fxRate,
          stockSubtotal,
          serviceSubtotal
        );
        const arJournal = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Penjualan (AR)',
          referenceType: 'INVOICE_AR',
          referenceId: createdAr.id,
          referenceNumber: createdAr.invoiceNumber,
          description: `Sync AR ${so.soNumber} — ${so.customerName || 'Customer'}`,
          sequenceOffset: journalOffset,
          rawLines: [
            {
              preferredAccountId: 'coa_1201',
              fallbackCode: '1201',
              fallbackName: 'Piutang Usaha (AR)',
              debitIdr: totalArIdr,
              creditIdr: 0,
              memo: `Piutang ${so.customerName || ''}`,
            },
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: 0,
              creditIdr: stockSubtotalIdr + serviceSubtotalIdr,
              memo: `Pendapatan Penjualan ${so.soNumber}`,
            },
            ...(ppnOutIdr > 0
              ? [
                  {
                    preferredAccountId: 'coa_2201',
                    fallbackCode: '2201',
                    fallbackName: 'PPN Keluaran',
                    debitIdr: 0,
                    creditIdr: ppnOutIdr,
                    memo: `PPN Keluaran ${createdAr.invoiceNumber}`,
                  },
                ]
              : []),
          ],
        });
        newInvoices.push(createdAr);
        arRepaired += 1;
        if (arJournal) {
          newJournals.push(arJournal);
          journalOffset += 1;
          jrnRepaired += 1;
        }
      }
    }

    // 3. Audit Existing Invoices missing GL Journal Entries (excluding Void journals)
    const activeJournals = state.journalEntries.filter((j) => j.status !== 'Void');
    for (const inv of state.invoices) {
      const hasJournal = activeJournals.some(
        (j) =>
          j.referenceId === inv.id ||
          (inv.invoiceNumber && j.referenceNumber === inv.invoiceNumber)
      );
      if (hasJournal) continue;

      const fxRate = inv.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
      if (inv.ledgerType === 'AP') {
        const linkedPo = state.purchaseOrders.find(
          (p) => p.id === inv.referenceOrderId || p.poNumber === inv.referenceOrderNumber
        );
        const subtotalOrigin = linkedPo?.subtotal ?? inv.totalAmount;
        const { stockSubtotal, serviceSubtotal } = linkedPo
          ? splitOrderSubtotalByService(linkedPo.items, state.products)
          : { stockSubtotal: subtotalOrigin, serviceSubtotal: 0 };
        const {
          taxIdr,
          totalIdr: totalApIdr,
          stockSubtotalIdr,
          serviceSubtotalIdr,
        } = computeBalancedIdrSplit(
          subtotalOrigin,
          inv.totalAmount,
          inv.currency,
          fxRate,
          stockSubtotal,
          serviceSubtotal
        );
        const jrn = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Pembelian (AP)',
          referenceType: 'INVOICE_AP',
          referenceId: inv.id,
          referenceNumber: inv.invoiceNumber,
          description: `Sync Jurnal AP ${inv.invoiceNumber}${inv.referenceOrderNumber ? ` (${inv.referenceOrderNumber})` : ''} — ${inv.counterpartyName || 'Supplier'}`,
          sequenceOffset: journalOffset,
          rawLines: [
            {
              preferredAccountId: 'coa_1301',
              fallbackCode: '1301',
              fallbackName: 'Persediaan Barang Dagang',
              debitIdr: stockSubtotalIdr,
              creditIdr: 0,
              memo: `Persediaan ${inv.referenceOrderNumber || inv.invoiceNumber}`,
            },
            {
              preferredAccountId: 'coa_6103',
              fallbackCode: '6103',
              fallbackName: 'Beban Ekspedisi & Pengiriman',
              debitIdr: serviceSubtotalIdr,
              creditIdr: 0,
              memo: `Beban Jasa / Non-Stok (${inv.referenceOrderNumber || inv.invoiceNumber})`,
            },
            ...(taxIdr > 0
              ? [
                  {
                    preferredAccountId: 'coa_1401',
                    fallbackCode: '1401',
                    fallbackName: 'PPN Masukan',
                    debitIdr: taxIdr,
                    creditIdr: 0,
                    memo: `PPN Masukan ${inv.invoiceNumber}`,
                  },
                ]
              : []),
            {
              preferredAccountId: 'coa_2101',
              fallbackCode: '2101',
              fallbackName: 'Hutang Usaha (AP)',
              debitIdr: 0,
              creditIdr: totalApIdr,
              memo: `Hutang ${inv.counterpartyName || ''}`,
            },
          ],
        });
        if (jrn) {
          newJournals.push(jrn);
          journalOffset += 1;
          jrnRepaired += 1;
        }
      } else {
        const linkedSo = state.salesOrders.find(
          (s) => s.id === inv.referenceOrderId || s.soNumber === inv.referenceOrderNumber
        );
        const subtotalOrigin = linkedSo?.subtotal ?? inv.totalAmount;
        const {
          subtotalIdr,
          taxIdr: ppnOutIdr,
          totalIdr: totalArIdr,
        } = computeBalancedIdrSplit(subtotalOrigin, inv.totalAmount, inv.currency, fxRate);
        const jrn = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Penjualan (AR)',
          referenceType: 'INVOICE_AR',
          referenceId: inv.id,
          referenceNumber: inv.invoiceNumber,
          description: `Sync Jurnal AR ${inv.invoiceNumber}${inv.referenceOrderNumber ? ` (${inv.referenceOrderNumber})` : ''} — ${inv.counterpartyName || 'Customer'}`,
          sequenceOffset: journalOffset,
          rawLines: [
            {
              preferredAccountId: 'coa_1201',
              fallbackCode: '1201',
              fallbackName: 'Piutang Usaha (AR)',
              debitIdr: totalArIdr,
              creditIdr: 0,
              memo: `Piutang ${inv.counterpartyName || ''}`,
            },
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: 0,
              creditIdr: subtotalIdr,
              memo: `Pendapatan Penjualan ${inv.referenceOrderNumber || inv.invoiceNumber}`,
            },
            ...(ppnOutIdr > 0
              ? [
                  {
                    preferredAccountId: 'coa_2201',
                    fallbackCode: '2201',
                    fallbackName: 'PPN Keluaran',
                    debitIdr: 0,
                    creditIdr: ppnOutIdr,
                    memo: `PPN Keluaran ${inv.invoiceNumber}`,
                  },
                ]
              : []),
          ],
        });
        if (jrn) {
          newJournals.push(jrn);
          journalOffset += 1;
          jrnRepaired += 1;
        }
      }
    }

    const totalActions = grRepaired + apRepaired + arRepaired + jrnRepaired;
    if (totalActions === 0) {
      toast.info('Seluruh data PO, SO, Inventory, AP/AR, dan Jurnal Buku Besar sudah sinkron.');
      return { repairedCount: 0, summary: 'Semua modul sinkron (0 perbaikan).' };
    }

    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        updatedProductsMap[p.id] ? { ...p, warehouseStocks: updatedProductsMap[p.id], updatedAt: now } : p
      ),
      purchaseOrders: prev.purchaseOrders.map((p) => updatedPoPatches.get(p.id) || p),
      salesOrders: prev.salesOrders.map((s) => updatedSoPatches.get(s.id) || s),
      stockMovements: newMovements.length > 0 ? [...newMovements, ...prev.stockMovements] : prev.stockMovements,
      invoices: newInvoices.length > 0 ? [...newInvoices, ...prev.invoices] : prev.invoices,
      journalEntries: newJournals.length > 0 ? [...newJournals, ...prev.journalEntries] : prev.journalEntries,
    }));

    if (authMode === 'supabase' && activeCompanyId) {
      try {
        for (const [pid, stocks] of Object.entries(updatedProductsMap)) {
          await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
        }
        for (const mov of newMovements) {
          await createImmutableRecord('stockMovements', mov.id, { ...mov }, activeCompanyId);
        }
        for (const po of updatedPoPatches.values()) {
          await saveSupabaseRecord('purchaseOrders', po.id, { items: po.items }, false, activeCompanyId);
          const lastLog = po.logs?.[po.logs.length - 1];
          if (lastLog) await appendPoLog(po.id, lastLog, activeCompanyId);
        }
        for (const so of updatedSoPatches.values()) {
          await saveSupabaseRecord('salesOrders', so.id, { invoiceNumber: so.invoiceNumber }, false, activeCompanyId);
        }
        for (const inv of newInvoices) {
          const invPayload = { ...inv };
          delete (invPayload as any).payments;
          await saveSupabaseRecord('invoices', inv.id, invPayload, true, activeCompanyId);
        }
        for (const jrn of newJournals) {
          await saveSupabaseRecord('journalEntries', jrn.id, { ...jrn }, true, activeCompanyId);
        }
      } catch (dbErr) {
        console.error('[ERP Sync error]', dbErr);
        setState(prevSnapshot);
        toast.error(
          `Gagal menyimpan sinkronisasi ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
        );
        return { repairedCount: 0, summary: 'Gagal menyinkronkan ke database.' };
      }
    }

    const summary = `GR/Stok: ${grRepaired} · AP Invoice: ${apRepaired} · AR Invoice: ${arRepaired} · Jurnal GL: ${jrnRepaired}`;
    await recordAudit('Accounting', 'Audit & Sinkronisasi Integrasi ERP', 'sync_erp_all', summary);
    toast.success(`Sinkronisasi ERP selesai (${summary}).`);
    return { repairedCount: totalActions, summary };
  }, [
    activeCompanyId,
    authMode,
    buildResolvedJournalEntry,
    currentUser,
    recordAudit,
    state,
    state.invoices,
    state.journalEntries,
    state.periodClosings,
    state.products,
    state.purchaseOrders,
    state.salesOrders,
    state.settings.defaultExchangeRateUsdIdr,
    state.suppliers,
  ]);

  const syncMissingPoApInvoices = useCallback(async (): Promise<number> => {
    const res = await auditAndSyncErpIntegrations();
    return res.repairedCount;
  }, [auditAndSyncErpIntegrations]);

  useEffect(() => {
    if (authMode !== 'preview' && authMode !== 'supabase') return;
    if (state.catalogCategories.length === 0 && state.catalogItems.length === 0) return;
    savePublicCatalogCache({
      company: buildPublicCompanyProfile(state.settings),
      categories: state.catalogCategories,
      items: state.catalogItems,
      brands: state.settings.catalogBrands || [],
      updatedAt: new Date().toISOString(),
    });
  }, [authMode, state.catalogCategories, state.catalogItems, state.settings]);

  const markPreviewCatalogCustomized = useCallback(() => {
    if (authMode === 'preview' && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem('domestiq_preview_catalog_customized', '1');
      } catch {
        // Ignore storage errors
      }
    }
  }, [authMode]);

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
      markPreviewCatalogCustomized,
      recordAudit,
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
    markPreviewCatalogCustomized,
    recordAudit,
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
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, recordAudit, state.settings.catalogBrands]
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
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, recordAudit, state.settings.catalogBrands]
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
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, recordAudit, state.catalogCategories, state.catalogItems]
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
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, recordAudit, state.catalogItems]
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
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, state.catalogItems]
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
    [activeCompanyId, authMode, currentUser, markPreviewCatalogCustomized, state.catalogItems]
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
      markPreviewCatalogCustomized,
      recordAudit,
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
      state.catalogCategories,
      state.catalogItems,
      state.products,
    ]
  );

  const resetTotalDatabase = useCallback(async (): Promise<boolean> => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang berhak mengosongkan seluruh database.');
      return false;
    }
    const targetCompanyId = activeCompanyId || state.settings.id || 'company';
    try {
      if (authMode === 'supabase' && activeCompanyId) {
        await resetTotalDatabaseInSupabase(activeCompanyId, currentUser.uid, state.settings);
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('domestiq_preview_catalog_customized');
        window.localStorage.removeItem('domestiq_public_catalog_v1');
      }
      setState((prev) => ({
        ...createEmptyErpState(),
        users: prev.users,
        settings: {
          ...prev.settings,
          id: targetCompanyId,
          initialSeedCompleted: true,
        },
      }));
      toast.success('Seluruh database transaksi, master, gudang, & akuntansi berhasil dikosongkan total.');
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengosongkan database total.');
      return false;
    }
  }, [activeCompanyId, authMode, currentUser, state.settings]);

  return {
    authMode,
    authBusy,
    currentUser,
    activeModule,
    setActiveModule: selectActiveModule,
    state,
    authError,
    authInfo,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    sendPasswordReset,
    sendEmployeeInviteLink,
    enterPreviewMode,
    switchPreviewRole,
    logout,
    saveSupplier,
    saveSupplierCategories,
    verifySupplier,
    bulkImportSuppliers,
    saveCustomer,
    approveBuyerWithCreditLimit,
    saveCustomerContractPrices,
    saveWarehouse,
    saveCategory,
    saveUom,
    saveProduct,
    bulkImportProducts,
    deleteProduct,
    deleteSupplier,
    deleteCustomer,
    deleteWarehouse,
    deleteCategory,
    deleteUom,
    clearDummyMasterData,
    updateUserRole,
    saveUserAccount,
    deleteUserAccount,
    createPurchaseOrder,
    transitionPurchaseOrder,
    deletePurchaseOrder,
    clearDummyPurchaseOrders,
    receiveGoodsFromPo,
    issueGoods,
    transferStock,
    recordStockOpname,
    createSalesOrder,
    transitionSalesOrder,
    deliverSalesOrder,
    deleteSalesOrder,
    clearDummySalesOrders,
    recordInvoicePayment,
    saveChartAccount,
    createJournalEntry,
    voidJournalEntry,
    deleteJournalEntry,
    clearDummyJournalEntries,
    updateCompanySettings,
    markNotificationRead,
    saveSalesQuotation,
    updateQuotationStatus,
    convertQuotationToSo,
    deleteSalesQuotation,
    saveVendorRfq,
    submitVendorRfqQuote,
    awardRfqToPo,
    deleteVendorRfq,
    saveGoodsReturn,
    completeGoodsReturn,
    cancelGoodsReturn,
    deleteGoodsReturn,
    saveInventoryBatch,
    deleteInventoryBatch,
    deleteStockMovement,
    deleteChartAccount,
    deleteInvoice,
    togglePeriodClosing,
    deletePeriodClosing,
    savePostingPeriod,
    transitionPostingPeriodStatus,
    deletePostingPeriod,
    saveGlAccountDetermination,
    saveBudget,
    deleteBudget,
    updateInvoiceTaxNumber,
    deleteAuditLog,
    deleteNotification,
    bulkDeletePurchaseOrders,
    bulkApprovePurchaseOrders,
    bulkDeleteSalesOrders,
    bulkConfirmSalesOrders,
    bulkDeleteQuotations,
    bulkUpdateQuotationStatuses,
    bulkDeleteGoodsReturns,
    bulkCompleteGoodsReturns,
    bulkCancelGoodsReturns,
    bulkDeleteVendorRfqs,
    bulkDeleteProducts,
    bulkDeleteSuppliers,
    bulkVerifySuppliers,
    bulkDeleteCustomers,
    bulkDeleteUsers,
    bulkDeleteStockMovements,
    bulkDeleteInventoryBatches,
    bulkDeleteChartAccounts,
    bulkVoidJournalEntries,
    bulkDeleteJournalEntries,
    bulkDeleteInvoices,
    bulkMarkNotificationsRead,
    bulkDeleteNotifications,
    bulkDeleteAuditLogs,
    seedingDatabase,
    seedInitialData,
    resetTotalDatabase,
    syncMissingPoApInvoices,
    auditAndSyncErpIntegrations,
    saveCatalogCategory,
    deleteCatalogCategory,
    migrateLegacyCategoriesToHierarchy,
    saveCatalogBrand,
    deleteCatalogBrand,
    saveCatalogItem,
    deleteCatalogItem,
    toggleCatalogItemPublished,
    toggleCatalogItemFeatured,
    addMasterProductsToCatalog,
    syncCatalogItemsFromMasterData,
    updateProductValuationMethod,
    createAndPostLandedCost,
  };
}
export type ErpController = ReturnType<typeof useErpController>;
