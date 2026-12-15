import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  canDeleteDocumentSafely,
  canTransitionPostingPeriodStatus,
  computeBalancedIdrSplit,
  computeInvoiceStatus,
  convertToIdr,
  findSeededDummyAccountingTargets,
  isDateInClosedPeriod,
  isServiceOrderItem,
  pickCashBankAccountId,
  sanitizeString,
  splitOrderSubtotalByService,
  validateBalancedJournalLines,
  validatePostingPeriodRange,
  validateSupplierForPayment,
} from '../../models/erpLogic';
import { buildNextSequentialDocNumber } from '../../models/orderTerms';
import { hasPermission } from '../../models/rbac';
import { createInitialSeedState } from '../../models/seedData';
import { remapSeedStateForCompany } from '../../models/seedRemapper';
import type {
  AccountCategory,
  AccountingInvoice,
  AccountingPeriod,
  AccountingPeriodLock,
  ChartAccount,
  GlAccountDetermination,
  JournalEntry,
  JournalEntryType,
  JournalLine,
  MonthlyBudget,
  NormalBalance,
  PostingPeriodStatus,
  PurchaseOrder,
  SalesOrder,
  StockMovement,
} from '../../models/types';
import {
  appendPoLog,
  createImmutableRecord,
  deleteInvoicesWithPayments,
  deletePostingPeriodInSupabase,
  deleteSupabaseMixedEntries,
  deleteSupabaseRecord,
  managePostingPeriodRpc,
  postJournalAtomicRpc,
  recordInvoicePaymentAtomicRpc,
  saveSupabaseRecord,
  upsertGlDeterminationRpc,
  upsertPeriodOrBudget,
} from '../../services/supabaseService';
import type { DomainControllerDeps } from './controllerTypes';

export function useFinanceController(deps: DomainControllerDeps) {
  const {
    activeCompanyId,
    authMode,
    buildResolvedJournalEntry,
    bulkDeleteFlatCollection,
    currentUser,
    ensureSeedLocked,
    makeId,
    recordAudit,
    setState,
    state,
  } = deps;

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
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat mencatat pembayaran.`
        );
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
          toast.error(
            `Gagal menyimpan pembayaran invoice: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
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
      makeId,
      recordAudit,
      setState,
      state,
      state.accountingPeriods,
      state.chartOfAccounts,
      state.invoices,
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
          : prev.chartOfAccounts.map((a) =>
              a.id === targetId ? { ...a, ...account, createdAt: a.createdAt } : a
            ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('chartOfAccounts', targetId, { ...account }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, chartOfAccounts: prevSnapshot }));
          toast.error(
            `Gagal menyimpan akun CoA: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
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
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.chartOfAccounts]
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
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Jurnal tidak dapat diposting.`
        );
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
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.accountingPeriods,
      state.chartOfAccounts,
      state.journalEntries,
      state.periodClosings,
    ]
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
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat mem-Void jurnal.`
        );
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
          toast.error(
            `Gagal mem-Void jurnal: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return;
        }
      }

      await recordAudit(
        'Accounting',
        `Void Jurnal ${target.entryNumber}`,
        entryId,
        target.entryNumber,
        target.description
      );
      toast.success(`Jurnal ${target.entryNumber} dibatalkan (Void). Saldo Buku Besar diperbarui.`);
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      recordAudit,
      setState,
      state.accountingPeriods,
      state.journalEntries,
      state.periodClosings,
    ]
  );

  const deleteJournalEntry = useCallback(
    async (entryId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus permanen dokumen jurnal.');
        return;
      }
      const target = state.journalEntries.find((j) => j.id === entryId);
      if (!target) return;
      const deleteCheck = canDeleteDocumentSafely({
        docLabel: target.entryNumber,
        status: target.status,
      });
      if (!deleteCheck.allowed) {
        toast.error(`${target.entryNumber}: ${deleteCheck.reason}`);
        return;
      }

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
          toast.error(
            `Gagal menghapus jurnal: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return;
        }
      }

      await ensureSeedLocked();
      await recordAudit(
        'Accounting',
        `Hapus Jurnal ${target.entryNumber}`,
        entryId,
        target.entryNumber,
        undefined,
        {
          tableName: 'journal_entries',
          recordId: entryId,
        }
      );
      toast.success(`Jurnal ${target.entryNumber} dihapus permanen.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.journalEntries]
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
        toast.error(
          `Gagal menghapus jurnal dummy: ${err instanceof Error ? err.message : 'Kesalahan database'}`
        );
        return;
      }
    }
    await ensureSeedLocked();
    await recordAudit(
      'Accounting',
      'Hapus Semua Jurnal Dummy',
      'seed_cleanup_jrn',
      `${targetIds.length} jurnal`
    );
    toast.success(`${targetIds.length} jurnal dummy berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state]);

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
          toast.error(
            `Gagal menyimpan kunci periode ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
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
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.periodClosings]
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
        closedBy: input.status === 'Closed' ? currentUser.uid : existing?.closedBy ?? null,
        closedByName:
          input.status === 'Closed' ? currentUser.displayName : existing?.closedByName ?? '',
        closedAt: input.status === 'Closed' ? now : existing?.closedAt ?? null,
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
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.accountingPeriods,
      state.periodClosings,
    ]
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
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.accountingPeriods]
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
        realizedFxGainAccountId:
          config.realizedFxGainAccountId ?? prevDet?.realizedFxGainAccountId ?? null,
        realizedFxLossAccountId:
          config.realizedFxLossAccountId ?? prevDet?.realizedFxLossAccountId ?? null,
        unrealizedFxGainAccountId:
          config.unrealizedFxGainAccountId ?? prevDet?.unrealizedFxGainAccountId ?? null,
        unrealizedFxLossAccountId:
          config.unrealizedFxLossAccountId ?? prevDet?.unrealizedFxLossAccountId ?? null,
        defaultCashBankAccountId:
          config.defaultCashBankAccountId ?? prevDet?.defaultCashBankAccountId ?? null,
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
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.glAccountDeterminations]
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
          toast.error(
            `Gagal menyimpan budget ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Accounting', `Simpan Budget ${input.periodKey}`, docId, input.periodKey);
      toast.success(`Target & Budget periode ${input.periodKey} tersimpan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.budgets]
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
          await saveSupabaseRecord(
            'invoices',
            invoiceId,
            { taxInvoiceNumber: cleanTaxNo },
            false,
            activeCompanyId
          );
          if (linkedSo) {
            await saveSupabaseRecord(
              'salesOrders',
              linkedSo.id,
              { taxInvoiceNumber: cleanTaxNo },
              false,
              activeCompanyId
            );
          }
        } catch (err) {
          setState((prev) => ({ ...prev, invoices: prevInvoices, salesOrders: prevSos }));
          toast.error(
            `Gagal menyimpan Nomor Faktur Pajak ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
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
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.invoices, state.salesOrders]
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
          toast.error(
            `Gagal menghapus akun CoA dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Accounting', `Hapus Akun CoA ${target.code}`, accountId, target.name);
      toast.success(`Akun ${target.code} — ${target.name} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.chartOfAccounts]
  );

  const deleteInvoice = useCallback(
    async (invoiceId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus record Invoice AP/AR.');
        return false;
      }
      const target = state.invoices.find((i) => i.id === invoiceId);
      if (!target) return false;
      const deleteCheck = canDeleteDocumentSafely({
        docLabel: target.invoiceNumber,
        status: target.status,
        paidAmount: target.paidAmount,
      });
      if (!deleteCheck.allowed) {
        toast.error(`${target.invoiceNumber}: ${deleteCheck.reason}`);
        return false;
      }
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
          toast.error(
            `Gagal menghapus invoice dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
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
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.invoices]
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
          toast.error(
            `Gagal menghapus catatan tutup periode: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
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
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.periodClosings]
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
          toast.error(
            `Gagal menghapus budget dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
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
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.budgets]
  );

  const bulkDeleteChartAccounts = useCallback(
    (ids: string[]) =>
      bulkDeleteFlatCollection('chartOfAccounts', 'chartOfAccounts', ids, 'Accounting', 'Akun CoA'),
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
        const lockCheck = isDateInClosedPeriod(
          target.entryDate,
          state.periodClosings,
          state.accountingPeriods
        );
        if (lockCheck.locked) {
          lockedSkipped += 1;
          continue;
        }
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord('journalEntries', entryId, { status: 'Void' }, false, activeCompanyId);
          } catch (err) {
            toast.error(
              `Gagal void jurnal ${target.entryNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`
            );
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
    [
      activeCompanyId,
      authMode,
      currentUser,
      recordAudit,
      setState,
      state.accountingPeriods,
      state.journalEntries,
      state.periodClosings,
    ]
  );

  const bulkDeleteJournalEntries = useCallback(
    async (ids: string[]) => {
      const deletable = ids.filter((id) => {
        const j = state.journalEntries.find((x) => x.id === id);
        return Boolean(
          j && canDeleteDocumentSafely({ docLabel: j.entryNumber, status: j.status }).allowed
        );
      });
      if (deletable.length === 0) {
        toast.error('Jurnal berstatus Posted tidak boleh dihapus langsung. Gunakan tombol Void / Reversal.');
        return 0;
      }
      return bulkDeleteFlatCollection(
        'journalEntries',
        'journalEntries',
        deletable,
        'Accounting',
        'Jurnal Akuntansi'
      );
    },
    [bulkDeleteFlatCollection, state.journalEntries]
  );

  const bulkDeleteInvoices = useCallback(
    async (invoiceIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus massal Invoice AP/AR.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(invoiceIds)).filter((id) => {
        const inv = state.invoices.find((i) => i.id === id);
        return Boolean(
          inv &&
            canDeleteDocumentSafely({
              docLabel: inv.invoiceNumber,
              status: inv.status,
              paidAmount: inv.paidAmount,
            }).allowed
        );
      });
      if (uniqueIds.length === 0) {
        toast.error('Invoice yang sudah berstatus Posted/Partial/Paid tidak boleh dihapus langsung.');
        return 0;
      }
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
          toast.error(
            `Gagal menghapus massal invoice dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return 0;
        }
      }
      await recordAudit('Accounting', 'Hapus Massal Invoice AP/AR', 'bulk_inv', `${uniqueIds.length} invoice`);
      toast.success(`${uniqueIds.length} Invoice dihapus permanen.`);
      return uniqueIds.length;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.invoices]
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

    const relevantSos = state.salesOrders.filter((s) => ['Invoiced', 'Closed'].includes(s.status));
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
      stockMovements:
        newMovements.length > 0 ? [...newMovements, ...prev.stockMovements] : prev.stockMovements,
      invoices: newInvoices.length > 0 ? [...newInvoices, ...prev.invoices] : prev.invoices,
      journalEntries: newJournals.length > 0 ? [...newJournals, ...prev.journalEntries] : prev.journalEntries,
    }));

    if (authMode === 'supabase' && activeCompanyId) {
      try {
        for (const [pid, stocks] of Object.entries(updatedProductsMap)) {
          await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
        }
        for (const mov of newMovements) {
          try {
            await createImmutableRecord('stockMovements', mov.id, { ...mov }, activeCompanyId);
          } catch (movErr) {
            console.warn('[useFinanceController: stock movement fallback]:', movErr);
          }
        }
        for (const po of updatedPoPatches.values()) {
          await saveSupabaseRecord('purchaseOrders', po.id, { items: po.items }, false, activeCompanyId);
          const lastLog = po.logs?.[po.logs.length - 1];
          if (lastLog) await appendPoLog(po.id, lastLog, activeCompanyId);
        }
        for (const so of updatedSoPatches.values()) {
          await saveSupabaseRecord(
            'salesOrders',
            so.id,
            { invoiceNumber: so.invoiceNumber },
            false,
            activeCompanyId
          );
        }
        for (const inv of newInvoices) {
          const invPayload = { ...inv };
          delete (invPayload as Record<string, unknown>).payments;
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
    makeId,
    recordAudit,
    setState,
    state,
    state.accountingPeriods,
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

  return {
    recordInvoicePayment,
    saveChartAccount,
    createJournalEntry,
    voidJournalEntry,
    deleteJournalEntry,
    clearDummyJournalEntries,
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
    bulkDeleteChartAccounts,
    bulkVoidJournalEntries,
    bulkDeleteJournalEntries,
    bulkDeleteInvoices,
    syncMissingPoApInvoices,
    auditAndSyncErpIntegrations,
  };
}
