import type { User as SupabaseUser } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { buildPublicCompanyProfile, loadPublicCatalogCache, savePublicCatalogCache } from '../models/catalogModel';
import {
  formatSupabaseAuthErrorMessage,
  isValidEmailFormat,
  normalizeUserEmail,
  sanitizeString,
  validateBalancedJournalLines,
} from '../models/erpLogic';
import { buildNextSequentialDocNumber } from '../models/orderTerms';
import { canAccessModule, hasPermission } from '../models/rbac';
import { createEmptyErpState, createInitialSeedState } from '../models/seedData';
import { remapSeedStateForCompany } from '../models/seedRemapper';
import type {
  AppModule,
  AuditChangedFieldValue,
  AuditLog,
  ErpState,
  JournalEntry,
  JournalEntryType,
  JournalLine,
  UserProfile,
  UserRole,
} from '../models/types';
import {
  createImmutableRecord,
  deleteSupabaseMixedEntries,
  enrichFieldAuditLogInSupabase,
  ensureAuthenticatedUserProfile,
  loadPreviewPublicRfqLeads,
  makeUuid,
  markSeedCompletedInSupabase,
  requestPasswordReset,
  seedInitialDataToSupabase,
  subscribeErpCollections,
  type LogicalCollectionKey,
} from '../services/supabaseService';
import type { AuthMode, DomainControllerDeps } from './domains/controllerTypes';
import { useCrmController } from './domains/useCrmController';
import { useFinanceController } from './domains/useFinanceController';
import { useInventoryController } from './domains/useInventoryController';
import { useMasterDataController } from './domains/useMasterDataController';
import { useProcurementController } from './domains/useProcurementController';
import { useSalesController } from './domains/useSalesController';
import { useSystemController } from './domains/useSystemController';

export type { AuthMode } from './domains/controllerTypes';

function makeId(_prefix?: string): string {
  return makeUuid();
}

export function useErpController() {
  const [authMode, setAuthMode] = useState<AuthMode>('loading');
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [activeModule, setActiveModuleState] = useState<AppModule>(() => {
    try {
      const saved = window.sessionStorage?.getItem('domestiq_active_module') as AppModule | null;
      if (
        saved &&
        [
          'dashboard',
          'crm',
          'master',
          'catalog',
          'purchasing',
          'mrp',
          'inventory',
          'sales',
          'accounting',
          'reports',
          'system',
        ].includes(saved)
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'dashboard';
  });

  const setActiveModule = useCallback((mod: AppModule) => {
    setActiveModuleState(mod);
    try {
      window.sessionStorage?.setItem('domestiq_active_module', mod);
    } catch {
      // ignore
    }
  }, []);

  const [state, setState] = useState<ErpState>(() => createEmptyErpState());
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [seedingDatabase, setSeedingDatabase] = useState(false);
  const [snapshotReadyCompanyId, setSnapshotReadyCompanyId] = useState<string | null>(null);
  const authModeRef = useRef<AuthMode>('loading');
  const currentUserRef = useRef<UserProfile | null>(null);
  const supabaseUserRef = useRef<SupabaseUser | null>(null);
  const hydratingSessionRef = useRef<{ uid: string; promise: Promise<boolean> } | null>(null);
  const autoSeededCompaniesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    authModeRef.current = authMode;
    currentUserRef.current = currentUser;
    supabaseUserRef.current = supabaseUser;
  }, [authMode, currentUser, supabaseUser]);

  const activeCompanyId = currentUser?.companyId || state.settings.id || '';

  const hydrateSupabaseSession = useCallback(async (user: SupabaseUser): Promise<boolean> => {
    if (hydratingSessionRef.current?.uid === user.id) {
      return hydratingSessionRef.current.promise;
    }

    const run = (async (): Promise<boolean> => {
      setSupabaseUser(user);

      const isAlreadyAuthed =
        authModeRef.current === 'supabase' &&
        Boolean(currentUserRef.current) &&
        (currentUserRef.current?.authUserId === user.id || currentUserRef.current?.uid === user.id);

      // Only transition authMode to 'loading' if not already authenticated.
      // Setting 'loading' while switching tabs unmounts AppShell, destroys active drawers/forms,
      // and causes the entire web app to restart.
      if (!isAlreadyAuthed) {
        setAuthMode((prev) => (prev === 'preview' ? 'preview' : 'loading'));
      }

      try {
        const resolvedEmail = user.email || '';
        if (!resolvedEmail.trim()) {
          if (!isAlreadyAuthed) {
            await supabase.auth.signOut();
            setCurrentUser(null);
            setSupabaseUser(null);
            setAuthError('Email akun tidak terbaca dari sesi Supabase Auth. Silakan masuk ulang.');
            setAuthMode('unauthenticated');
            return false;
          }
          return true;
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
        // If already authed and a background refresh failed (e.g. transient 4G reconnection on tab focus),
        // keep the existing valid session intact!
        if (isAlreadyAuthed) {
          console.warn('[Domestiq Hub] Background session refresh delayed:', err);
          return true;
        }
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
      const queuedRfqs = loadPreviewPublicRfqLeads();
      const baseLeads = seed.crmLeads || [];
      const mergedLeads =
        queuedRfqs.length > 0
          ? [
              ...queuedRfqs.filter(
                (q) => !baseLeads.some((b) => b.externalRefCode && b.externalRefCode === q.externalRefCode)
              ),
              ...baseLeads,
            ]
          : baseLeads;
      setState(
        cachedPublic
          ? {
              ...seed,
              catalogCategories: cachedPublic.categories,
              catalogItems: cachedPublic.items,
              crmLeads: mergedLeads,
            }
          : {
              ...seed,
              crmLeads: mergedLeads,
            }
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

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (cancelled || authModeRef.current === 'preview') return;
      if (session?.user) {
        void hydrateSupabaseSession(session.user);
      } else if (event === 'SIGNED_OUT') {
        setSupabaseUser(null);
        setCurrentUser(null);
        setAuthMode('unauthenticated');
      } else {
        // Tab focus or token exchange may emit an intermediate null session while evaluating.
        // Confirm with getSession() before tearing down the user's active session!
        if (authModeRef.current === 'supabase' && currentUserRef.current) {
          try {
            const { data } = await supabase.auth.getSession();
            if (data.session?.user) {
              void hydrateSupabaseSession(data.session.user);
              return;
            }
          } catch {
            return;
          }
        }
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
    setState((prev) => {
      // Preserve existing loaded ERP state across tab refocus or token refreshes
      if (prev.settings.id === companyId && prev.products.length > 0) {
        return prev;
      }
      return {
        ...createEmptyErpState(),
        settings: { ...prev.settings, id: companyId },
      };
    });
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

  // Keep local E-Catalog public cache synchronized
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
      details?: string,
      meta?: {
        tableName?: string;
        recordId?: string;
        changedFields?: Record<string, AuditChangedFieldValue>;
      }
    ) => {
      if (!currentUser) return;
      const entry: AuditLog = {
        id: makeId('aud'),
        module: sanitizeString(module, 48),
        action: sanitizeString(action, 120),
        targetId,
        targetLabel: targetLabel ? sanitizeString(targetLabel, 160) : undefined,
        ...(meta?.tableName ? { tableName: meta.tableName } : {}),
        ...(meta?.recordId || targetId ? { recordId: meta?.recordId || targetId } : {}),
        ...(meta?.changedFields && Object.keys(meta.changedFields).length > 0
          ? { changedFields: meta.changedFields }
          : {}),
        userId: currentUser.uid,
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
          await createImmutableRecord(
            'auditLogs',
            entry.id,
            {
              id: entry.id,
              module: entry.module,
              action: entry.action,
              targetId: entry.targetId,
              targetLabel: entry.targetLabel,
              actorId: entry.actorId,
              actorEmail: entry.actorEmail,
              actorRole: entry.actorRole,
              details: entry.details,
              createdAt: entry.createdAt,
            },
            activeCompanyId
          );
          if (meta?.tableName || (meta?.changedFields && Object.keys(meta.changedFields).length > 0)) {
            await enrichFieldAuditLogInSupabase({
              auditId: entry.id,
              companyId: activeCompanyId,
              tableName: meta?.tableName,
              recordId: meta?.recordId || targetId,
              changedFields: meta?.changedFields,
              userId: currentUser.uid,
            });
          }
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

  const deps: DomainControllerDeps = useMemo(
    () => ({
      authMode,
      activeCompanyId,
      currentUser,
      state,
      setState,
      makeId,
      recordAudit,
      ensureSeedLocked,
      buildResolvedJournalEntry,
      bulkDeleteFlatCollection,
    }),
    [
      authMode,
      activeCompanyId,
      currentUser,
      state,
      recordAudit,
      ensureSeedLocked,
      buildResolvedJournalEntry,
      bulkDeleteFlatCollection,
    ]
  );

  const crmCtrl = useCrmController(deps);
  const masterDataCtrl = useMasterDataController(deps);
  const procurementCtrl = useProcurementController(deps);
  const inventoryCtrl = useInventoryController(deps);
  const salesCtrl = useSalesController(deps);
  const financeCtrl = useFinanceController(deps);
  const systemCtrl = useSystemController(deps);

  return {
    authMode,
    authBusy,
    currentUser,
    activeModule,
    setActiveModule: selectActiveModule,
    state,
    authError,
    authInfo,
    seedingDatabase,
    seedInitialData,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    sendPasswordReset,
    enterPreviewMode,
    switchPreviewRole,
    logout,
    ...crmCtrl,
    ...masterDataCtrl,
    ...procurementCtrl,
    ...inventoryCtrl,
    ...salesCtrl,
    ...financeCtrl,
    ...systemCtrl,
  };
}

export type ErpController = ReturnType<typeof useErpController>;
