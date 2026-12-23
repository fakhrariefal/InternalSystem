import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarClock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Landmark,
  Plus,
  Printer,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { ModuleTabBar, SegmentedSubToggle } from '../components/SubMenuNav';
import {
  Button,
  Card,
  CardContent,
  StatusLabel,
  Tabs,
  TabsContent,
} from '../components/ui/primitives';
import { computeAccountingAttention, resolvePrimarySubTab } from '../models/navigationModel';
import type { ErpController } from '../controllers/useErpController';
import { AccountingConfirmDialog } from '../features/accounting/components/AccountingConfirmDialog';
import { AccountingPeriodManager } from '../features/accounting/components/AccountingPeriodManager';
import { FinanceTaxProPanel } from '../features/accounting/components/FinanceTaxProPanel';
import {
  isAutoJournalEntry,
  type CoaModalState,
  type ConfirmDialogPayload,
} from '../features/accounting/components/accountingShared';
import { ApArInvoiceSection } from '../features/accounting/components/ApArInvoiceSection';
import {
  ChartAccountFormDialog,
  ChartOfAccountsTable,
} from '../features/accounting/components/ChartOfAccountsTable';
import {
  AgingReportSection,
  FinancialStatementsSection,
} from '../features/accounting/components/FinancialStatementsSection';
import {
  GeneralLedgerSection,
  type GeneralLedgerFlatLine,
} from '../features/accounting/components/GeneralLedgerSection';
import { JournalEntryForm } from '../features/accounting/components/JournalEntryForm';
import {
  JournalEntryTable,
  JournalVoucherDetailDialog,
} from '../features/accounting/components/JournalEntryTable';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useServerPaginatedCollection } from '../hooks/useServerPaginatedCollection';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import {
  computeBalanceSheet,
  computeBudgetVsActual,
  computeIncomeStatement,
  computeLedgerStatement,
  computeMonthlyPerformance,
  computeTrialBalance,
  convertToIdr,
  findSeededDummyAccountingTargets,
  formatCompactIdr,
  formatCurrency,
  getCashBankAccounts,
  isCashBankAccount,
  resolveGlAccountMapping,
  summarizeAgingReport,
  type AgingBucket,
} from '../models/erpLogic';
import {
  computePph23Summary,
  filterByPeriodPreset,
  type TablePeriodPreset,
} from '../models/erpUpgrades';
import { buildTableReportPrintDoc } from '../models/printDocumentModel';
import { hasPermission } from '../models/rbac';
import { createInitialSeedState } from '../models/seedData';
import type { ChartAccount, JournalEntry } from '../models/types';
import {
  exportIncomeStatementPdf,
  exportMonthlyPerformancePdf,
  exportTableToCsv,
  exportTableToExcel,
  exportTableToPdf,
} from '../services/exportService';

export function AccountingView({ erp }: { erp: ErpController }) {
  const { state, currentUser, authMode } = erp;
  const companyId = currentUser?.companyId || state.settings.id || '';
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const { openDetailDrawer, getModuleTab, setModuleTab, quickCreateIntent, clearQuickCreate } =
    useUiPreferences();
  const canWrite = hasPermission(currentUser?.role, 'accounting:write');
  const canClosePeriod = hasPermission(currentUser?.role, 'period:close');
  const canWriteBudget = hasPermission(currentUser?.role, 'budget:write');
  const isDirektur = hasPermission(currentUser?.role, 'master:users');
  const rate = state.settings.defaultExchangeRateUsdIdr;

  const sortedAccounts = useMemo(
    () => state.chartOfAccounts.slice().sort((a, b) => a.code.localeCompare(b.code)),
    [state.chartOfAccounts]
  );

  const cashBankAccounts = useMemo(
    () => getCashBankAccounts(state.chartOfAccounts),
    [state.chartOfAccounts]
  );

  const accountById = useMemo(() => {
    const map = new Map<string, ChartAccount>();
    for (const acc of state.chartOfAccounts) {
      map.set(acc.id, acc);
    }
    return map;
  }, [state.chartOfAccounts]);

  const sortedJournals = useMemo(
    () =>
      state.journalEntries
        .slice()
        .sort((a, b) => {
          if (a.entryDate !== b.entryDate) return b.entryDate.localeCompare(a.entryDate);
          return b.createdAt.localeCompare(a.createdAt);
        }),
    [state.journalEntries]
  );

  // Active tab state (default to Hutang & Piutang for daily AP/AR visibility)
  const activeTab = getModuleTab('accounting', 'invoices');
  const setActiveTab = (tab: string) => setModuleTab('accounting', tab);
  const primaryTab = resolvePrimarySubTab('accounting', activeTab) || 'invoices';
  const accountingAttention = useMemo(
    () => computeAccountingAttention(state.invoices),
    [state.invoices]
  );
  const [isSyncingIntegrations, setIsSyncingIntegrations] = useState(false);

  const integrationAudit = useMemo(() => {
    const activeJournals = state.journalEntries.filter((j) => j.status !== 'Void');
    let poMissingFulfillment = 0;
    let poMissingApOrGl = 0;
    let soMissingArOrGl = 0;
    let invoicesMissingGl = 0;

    state.purchaseOrders.forEach((po) => {
      if (
        (po.status === 'Fully Received' || po.status === 'Closed') &&
        po.items.some((it) => Number(it.fulfilledQty || 0) < Number(it.qty || 0))
      ) {
        poMissingFulfillment += 1;
      }
      if (['Partially Received', 'Fully Received', 'Closed'].includes(po.status)) {
        const linkedAp = state.invoices.find(
          (inv) =>
            inv.ledgerType === 'AP' &&
            (inv.referenceOrderId === po.id || inv.referenceOrderNumber === po.poNumber)
        );
        const hasGl =
          !!linkedAp &&
          activeJournals.some(
            (j) =>
              j.referenceId === linkedAp.id ||
              (linkedAp.invoiceNumber && j.referenceNumber === linkedAp.invoiceNumber)
          );
        if (!linkedAp || !hasGl) {
          poMissingApOrGl += 1;
        }
      }
    });

    state.salesOrders.forEach((so) => {
      if (so.status === 'Invoiced' || so.status === 'Closed') {
        const linkedAr = state.invoices.find(
          (inv) =>
            inv.ledgerType === 'AR' &&
            (inv.referenceOrderId === so.id || inv.referenceOrderNumber === so.soNumber)
        );
        const hasGl =
          !!linkedAr &&
          activeJournals.some(
            (j) =>
              j.referenceId === linkedAr.id ||
              (linkedAr.invoiceNumber && j.referenceNumber === linkedAr.invoiceNumber)
          );
        if (!linkedAr || !hasGl) {
          soMissingArOrGl += 1;
        }
      }
    });

    state.invoices.forEach((inv) => {
      const hasGl = activeJournals.some(
        (j) =>
          (j.referenceType === 'INVOICE_AP' || j.referenceType === 'INVOICE_AR' || !j.referenceType) &&
          (j.referenceId === inv.id || (inv.invoiceNumber && j.referenceNumber === inv.invoiceNumber))
      );
      if (!hasGl) {
        invoicesMissingGl += 1;
      }
    });

    const totalPending =
      poMissingFulfillment + poMissingApOrGl + soMissingArOrGl + invoicesMissingGl;
    return {
      poMissingFulfillment,
      poMissingApOrGl,
      soMissingArOrGl,
      invoicesMissingGl,
      totalPending,
    };
  }, [state.invoices, state.journalEntries, state.purchaseOrders, state.salesOrders]);

  // Ledger (Buku Besar) filters
  const defaultAccountId = useMemo(() => {
    const mandiri = sortedAccounts.find((a) => a.id === 'coa_1102' || a.code === '1102');
    return mandiri?.id || sortedAccounts[0]?.id || 'ALL';
  }, [sortedAccounts]);

  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const effectiveAccountId =
    selectedAccountId &&
    (selectedAccountId === 'ALL' || sortedAccounts.some((a) => a.id === selectedAccountId))
      ? selectedAccountId
      : defaultAccountId;

  const [ledgerStartDate, setLedgerStartDate] = useState<string>('');
  const [ledgerEndDate, setLedgerEndDate] = useState<string>('');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');

  // Journal Umum filters & pagination
  const [journalTypeFilter, setJournalTypeFilter] = useState<string>('ALL');
  const [journalStatusFilter, setJournalStatusFilter] = useState<string>('ALL');
  const [journalSourceFilter, setJournalSourceFilter] = useState<'ALL' | 'AUTO' | 'MANUAL'>('ALL');
  const [journalSearch, setJournalSearch] = useState<string>('');
  const [jnlPeriod, setJnlPeriod] = useState<TablePeriodPreset>('all');
  const [jnlPage, setJnlPage] = useState(1);
  const [jnlPageSize, setJnlPageSize] = useState(25);

  // CoA filters
  const [coaCategoryFilter, setCoaCategoryFilter] = useState<string>('ALL');
  const [coaSearch, setCoaSearch] = useState<string>('');

  // AP/AR filters & pagination
  const [invoiceLedgerFilter, setInvoiceLedgerFilter] = useState<'ALL' | 'AP' | 'AR'>('ALL');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<string>('ALL');
  const [invPeriod, setInvPeriod] = useState<TablePeriodPreset>('all');
  const [invPage, setInvPage] = useState(1);
  const [invPageSize, setInvPageSize] = useState(25);

  // Cross-section modals state
  const [viewJournal, setViewJournal] = useState<JournalEntry | null>(null);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [coaModal, setCoaModal] = useState<CoaModalState>({
    open: false,
    editingAccount: null,
  });
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogPayload | null>(null);

  useEffect(() => {
    if (!quickCreateIntent || quickCreateIntent.kind !== 'create_journal') return;
    clearQuickCreate();
    setModuleTab('accounting', 'journals');
    setShowJournalModal(true);
  }, [clearQuickCreate, quickCreateIntent, setModuleTab]);

  // Core Financial Computations
  const trialBalance = useMemo(
    () =>
      computeTrialBalance(
        state.chartOfAccounts,
        state.journalEntries,
        ledgerStartDate || undefined,
        ledgerEndDate || undefined
      ),
    [ledgerEndDate, ledgerStartDate, state.chartOfAccounts, state.journalEntries]
  );

  const allTimeTrialBalance = useMemo(
    () => computeTrialBalance(state.chartOfAccounts, state.journalEntries),
    [state.chartOfAccounts, state.journalEntries]
  );

  const incomeStatement = useMemo(
    () =>
      computeIncomeStatement(
        state.chartOfAccounts,
        state.journalEntries,
        ledgerStartDate || undefined,
        ledgerEndDate || undefined
      ),
    [ledgerEndDate, ledgerStartDate, state.chartOfAccounts, state.journalEntries]
  );

  const allTimeIncomeStatement = useMemo(
    () => computeIncomeStatement(state.chartOfAccounts, state.journalEntries),
    [state.chartOfAccounts, state.journalEntries]
  );

  const balanceSheet = useMemo(
    () => computeBalanceSheet(state.chartOfAccounts, state.journalEntries, ledgerEndDate || undefined),
    [ledgerEndDate, state.chartOfAccounts, state.journalEntries]
  );

  const monthlyPerformance = useMemo(
    () =>
      computeMonthlyPerformance(
        state.chartOfAccounts,
        state.journalEntries,
        state.purchaseOrders,
        state.salesOrders,
        rate
      ),
    [rate, state.chartOfAccounts, state.journalEntries, state.purchaseOrders, state.salesOrders]
  );

  const budgetRows = useMemo(
    () => computeBudgetVsActual(state.budgets, monthlyPerformance, lang),
    [lang, monthlyPerformance, state.budgets]
  );

  const activeAccount = useMemo(
    () => sortedAccounts.find((a) => a.id === effectiveAccountId) || null,
    [effectiveAccountId, sortedAccounts]
  );

  const activeLedgerStatement = useMemo(() => {
    if (!activeAccount) return null;
    return computeLedgerStatement(
      activeAccount,
      state.journalEntries,
      ledgerStartDate || undefined,
      ledgerEndDate || undefined
    );
  }, [activeAccount, ledgerEndDate, ledgerStartDate, state.journalEntries]);

  const filteredLedgerRows = useMemo(() => {
    if (!activeLedgerStatement) return [];
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return activeLedgerStatement.rows;
    return activeLedgerStatement.rows.filter(
      (r) =>
        r.entryNumber.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.referenceNumber || '').toLowerCase().includes(q) ||
        (r.memo || '').toLowerCase().includes(q)
    );
  }, [activeLedgerStatement, ledgerSearch]);

  const allAccountFlatLines = useMemo<GeneralLedgerFlatLine[]>(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const list: GeneralLedgerFlatLine[] = [];
    const chronological = state.journalEntries
      .filter((j) => j.status === 'Posted')
      .filter(
        (j) =>
          (!ledgerStartDate || j.entryDate >= ledgerStartDate) &&
          (!ledgerEndDate || j.entryDate <= ledgerEndDate)
      )
      .slice()
      .sort((a, b) => {
        if (a.entryDate !== b.entryDate) return a.entryDate.localeCompare(b.entryDate);
        return a.createdAt.localeCompare(b.createdAt);
      });

    for (const entry of chronological) {
      for (const line of entry.lines) {
        const liveAcc = accountById.get(line.accountId);
        const resolvedCode = liveAcc?.code || line.accountCode;
        const resolvedName = liveAcc?.name || line.accountName;
        if (
          q &&
          !entry.entryNumber.toLowerCase().includes(q) &&
          !entry.description.toLowerCase().includes(q) &&
          !resolvedCode.toLowerCase().includes(q) &&
          !resolvedName.toLowerCase().includes(q) &&
          !(line.memo || '').toLowerCase().includes(q)
        ) {
          continue;
        }
        list.push({
          entry,
          accountCode: resolvedCode,
          accountName: resolvedName,
          memo: line.memo,
          debitIdr: line.debitIdr,
          creditIdr: line.creditIdr,
        });
      }
    }
    return list;
  }, [accountById, ledgerEndDate, ledgerSearch, ledgerStartDate, state.journalEntries]);

  // KPI strip values
  const totalCashBankIdr = useMemo(() => {
    return allTimeTrialBalance.rows
      .filter((r) => isCashBankAccount(r.account))
      .reduce((s, r) => s + r.closingBalanceIdr, 0);
  }, [allTimeTrialBalance.rows]);

  const totalArIdr = useMemo(
    () =>
      state.invoices
        .filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0)
        .reduce((sum, i) => sum + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0),
    [rate, state.invoices]
  );

  const totalApIdr = useMemo(
    () =>
      state.invoices
        .filter((i) => i.ledgerType === 'AP' && i.balanceDue > 0)
        .reduce((sum, i) => sum + convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate), 0),
    [rate, state.invoices]
  );

  const sortedPostingPeriods = useMemo(
    () =>
      (state.accountingPeriods || []).slice().sort((a, b) => b.periodCode.localeCompare(a.periodCode)),
    [state.accountingPeriods]
  );

  const periodStatusCounts = useMemo(() => {
    let open = 0;
    let locked = 0;
    let closed = 0;
    for (const p of sortedPostingPeriods) {
      if (p.status === 'Open') open += 1;
      else if (p.status === 'Locked') locked += 1;
      else closed += 1;
    }
    return { open, locked, closed };
  }, [sortedPostingPeriods]);

  const resolvedGlMapping = useMemo(
    () => resolveGlAccountMapping(state.chartOfAccounts, state.glAccountDeterminations),
    [state.chartOfAccounts, state.glAccountDeterminations]
  );

  const autoJournalCount = useMemo(
    () => sortedJournals.filter((j) => isAutoJournalEntry(j)).length,
    [sortedJournals]
  );

  const manualJournalCount = sortedJournals.length - autoJournalCount;

  const grniBalanceIdr = useMemo(() => {
    const grniAccId = resolvedGlMapping.grni.accountId;
    const row = allTimeTrialBalance.rows.find(
      (r) => r.account.id === grniAccId || r.account.code === '2102'
    );
    return row ? row.closingBalanceIdr : 0;
  }, [allTimeTrialBalance.rows, resolvedGlMapping.grni.accountId]);

  const debouncedJournalSearch = useDebouncedValue(journalSearch, 300);

  const filteredJournals = useMemo(() => {
    const q = debouncedJournalSearch.trim().toLowerCase();
    return sortedJournals.filter((j) => {
      if (journalTypeFilter !== 'ALL' && j.journalType !== journalTypeFilter) return false;
      if (journalStatusFilter !== 'ALL' && j.status !== journalStatusFilter) return false;
      const isAuto = isAutoJournalEntry(j);
      if (journalSourceFilter === 'AUTO' && !isAuto) return false;
      if (journalSourceFilter === 'MANUAL' && isAuto) return false;
      if (!filterByPeriodPreset(j.postingDate || j.entryDate, jnlPeriod)) return false;
      if (q) {
        const hit =
          j.entryNumber.toLowerCase().includes(q) ||
          j.description.toLowerCase().includes(q) ||
          (j.referenceNumber || '').toLowerCase().includes(q) ||
          (j.sourceModule || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    debouncedJournalSearch,
    jnlPeriod,
    journalSourceFilter,
    journalStatusFilter,
    journalTypeFilter,
    sortedJournals,
  ]);

  const jnlPagination = useServerPaginatedCollection({
    authMode: journalSourceFilter === 'ALL' ? authMode : 'preview',
    companyId,
    collection: 'journalEntries',
    localItems: filteredJournals,
    page: jnlPage,
    pageSize: jnlPageSize,
    search: journalSearch,
    status: journalStatusFilter,
    journalType: journalTypeFilter,
    periodPreset: jnlPeriod,
  });

  const filteredCoaRows = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    return allTimeTrialBalance.rows.filter((r) => {
      if (coaCategoryFilter !== 'ALL' && r.account.category !== coaCategoryFilter) return false;
      if (q && !r.account.code.toLowerCase().includes(q) && !r.account.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allTimeTrialBalance.rows, coaCategoryFilter, coaSearch]);

  const filteredInvoices = useMemo(() => {
    return state.invoices.filter((i) => {
      if (invoiceLedgerFilter !== 'ALL' && i.ledgerType !== invoiceLedgerFilter) return false;
      if (invoiceStatusFilter !== 'ALL' && i.status !== invoiceStatusFilter) return false;
      if (!filterByPeriodPreset(i.issueDate || i.createdAt, invPeriod)) return false;
      return true;
    });
  }, [invPeriod, invoiceLedgerFilter, invoiceStatusFilter, state.invoices]);

  const invPagination = useServerPaginatedCollection({
    authMode,
    companyId,
    collection: 'invoices',
    localItems: filteredInvoices,
    page: invPage,
    pageSize: invPageSize,
    ledgerType: invoiceLedgerFilter,
    status: invoiceStatusFilter,
    periodPreset: invPeriod,
  });

  const pphSummary = useMemo(
    () => computePph23Summary(state.purchaseOrders, state.salesOrders, state.products, rate),
    [rate, state.products, state.purchaseOrders, state.salesOrders]
  );

  const ledgerSelectableIds = useMemo(() => {
    if (effectiveAccountId !== 'ALL' && activeLedgerStatement) {
      return filteredLedgerRows.map((r, idx) => `sp:${r.entryId}:${idx}`);
    }
    return allAccountFlatLines.map((r, idx) => `all:${r.entry.id}:${idx}`);
  }, [activeLedgerStatement, allAccountFlatLines, effectiveAccountId, filteredLedgerRows]);

  const ledgerSelection = useBulkSelection(ledgerSelectableIds);
  const journalSelection = useBulkSelection(jnlPagination.items.map((j) => j.id));
  const coaSelection = useBulkSelection(filteredCoaRows.map((r) => r.account.id));
  const invoiceSelection = useBulkSelection(invPagination.items.map((inv) => inv.id));

  const dummyJournalCount = useMemo(
    () => findSeededDummyAccountingTargets(state, createInitialSeedState()).length,
    [state]
  );

  const apAging = summarizeAgingReport(state.invoices, 'AP', rate);
  const arAging = summarizeAgingReport(state.invoices, 'AR', rate);
  const agingBuckets: AgingBucket[] = [
    'Belum Jatuh Tempo',
    '1-30 Hari',
    '31-60 Hari',
    '61-90 Hari',
    '> 90 Hari',
  ];

  const handleExportBukuBesarExcel = () => {
    if (effectiveAccountId === 'ALL' || !activeLedgerStatement) {
      exportTableToExcel(
        'DomestiqHub_Buku_Besar_Semua_Akun',
        'Buku Besar',
        allAccountFlatLines.map((row) => ({
          Tanggal: row.entry.entryDate,
          NoJurnal: row.entry.entryNumber,
          KodeAkun: row.accountCode,
          NamaAkun: row.accountName,
          Keterangan: row.entry.description,
          Memo: row.memo || '-',
          DebitIDR: row.debitIdr,
          KreditIDR: row.creditIdr,
        }))
      );
      return;
    }

    exportTableToExcel(
      `Buku_Besar_${activeLedgerStatement.account.code}`,
      `Akun ${activeLedgerStatement.account.code}`,
      [
        {
          Tanggal: ledgerStartDate || '-',
          NoJurnal: 'SALDO-AWAL',
          Referensi: '-',
          Keterangan: `Saldo Awal ${activeLedgerStatement.account.code} — ${activeLedgerStatement.account.name}`,
          DebitIDR: 0,
          KreditIDR: 0,
          SaldoIDR: activeLedgerStatement.openingBalanceIdr,
        },
        ...filteredLedgerRows.map((r) => ({
          Tanggal: r.entryDate,
          NoJurnal: r.entryNumber,
          Referensi: r.referenceNumber || '-',
          Keterangan: r.memo ? `${r.description} (${r.memo})` : r.description,
          DebitIDR: r.debitIdr,
          KreditIDR: r.creditIdr,
          SaldoIDR: r.runningBalanceIdr,
        })),
      ]
    );
  };

  const handleExportBukuBesarPdf = () => {
    if (effectiveAccountId === 'ALL' || !activeLedgerStatement) {
      exportTableToPdf({
        filename: 'DomestiqHub_Buku_Besar_Semua_Akun',
        title: 'Buku Besar Umum (General Ledger) — Semua Akun',
        subtitle: `Periode: ${ledgerStartDate || 'Awal'} s/d ${ledgerEndDate || 'Sekarang'}`,
        headers: ['Tanggal', 'No. Jurnal', 'Kode', 'Akun', 'Keterangan', 'Debit (IDR)', 'Kredit (IDR)'],
        rows: allAccountFlatLines.map((r) => [
          r.entry.entryDate,
          r.entry.entryNumber,
          r.accountCode,
          r.accountName,
          r.entry.description,
          formatCurrency(r.debitIdr),
          formatCurrency(r.creditIdr),
        ]),
        company: state.settings,
      });
      return;
    }

    exportTableToPdf({
      filename: `Buku_Besar_${activeLedgerStatement.account.code}`,
      title: `Buku Besar Akun ${activeLedgerStatement.account.code} — ${activeLedgerStatement.account.name}`,
      subtitle: `Saldo Normal: ${activeLedgerStatement.account.normalBalance} | Saldo Akhir: ${formatCurrency(activeLedgerStatement.closingBalanceIdr)}`,
      headers: ['Tanggal', 'No. Jurnal', 'Ref', 'Keterangan', 'Debit (IDR)', 'Kredit (IDR)', 'Saldo Berjalan (IDR)'],
      rows: [
        [
          ledgerStartDate || '-',
          'SALDO AWAL',
          '-',
          'Saldo Awal Periode',
          '-',
          '-',
          formatCurrency(activeLedgerStatement.openingBalanceIdr),
        ],
        ...filteredLedgerRows.map((r) => [
          r.entryDate,
          r.entryNumber,
          r.referenceNumber || '-',
          r.memo ? `${r.description} — ${r.memo}` : r.description,
          r.debitIdr > 0 ? formatCurrency(r.debitIdr) : '-',
          r.creditIdr > 0 ? formatCurrency(r.creditIdr) : '-',
          formatCurrency(r.runningBalanceIdr),
        ]),
      ],
      company: state.settings,
    });
  };

  const handleExportBukuBesarCsv = () => {
    if (effectiveAccountId === 'ALL' || !activeLedgerStatement) {
      exportTableToCsv(
        'DomestiqHub_Buku_Besar_Semua_Akun',
        ['Tanggal', 'No Jurnal', 'Kode Akun', 'Nama Akun', 'Keterangan', 'Memo', 'Debit (IDR)', 'Kredit (IDR)'],
        allAccountFlatLines.map((row) => [
          row.entry.entryDate,
          row.entry.entryNumber,
          row.accountCode,
          row.accountName,
          row.entry.description,
          row.memo || '-',
          row.debitIdr,
          row.creditIdr,
        ])
      );
      return;
    }

    exportTableToCsv(
      `Buku_Besar_${activeLedgerStatement.account.code}`,
      ['Tanggal', 'No Jurnal', 'Referensi', 'Keterangan', 'Debit (IDR)', 'Kredit (IDR)', 'Saldo Berjalan (IDR)'],
      [
        [
          ledgerStartDate || '-',
          'SALDO-AWAL',
          '-',
          `Saldo Awal ${activeLedgerStatement.account.code} - ${activeLedgerStatement.account.name}`,
          0,
          0,
          activeLedgerStatement.openingBalanceIdr,
        ],
        ...filteredLedgerRows.map((r) => [
          r.entryDate,
          r.entryNumber,
          r.referenceNumber || '-',
          r.memo ? `${r.description} (${r.memo})` : r.description,
          r.debitIdr,
          r.creditIdr,
          r.runningBalanceIdr,
        ]),
      ]
    );
  };

  const handleExportTrialBalanceExcel = () => {
    exportTableToExcel(
      'DomestiqHub_Neraca_Saldo',
      'Neraca Saldo',
      trialBalance.rows.map((r) => ({
        Kode: r.account.code,
        NamaAkun: r.account.name,
        Kategori: r.account.category,
        SaldoAwal: r.openingBalanceIdr,
        MutasiDebit: r.periodDebitIdr,
        MutasiKredit: r.periodCreditIdr,
        SaldoAkhirDebit: r.endingDebitIdr,
        SaldoAkhirKredit: r.endingCreditIdr,
      }))
    );
  };

  const handleExportTrialBalanceCsv = () => {
    exportTableToCsv(
      'DomestiqHub_Neraca_Saldo',
      ['Kode', 'Nama Akun', 'Kategori', 'Saldo Awal', 'Mutasi Debit', 'Mutasi Kredit', 'Saldo Akhir Debit', 'Saldo Akhir Kredit'],
      [
        ...trialBalance.rows.map((r) => [
          r.account.code,
          r.account.name,
          r.account.category,
          r.openingBalanceIdr,
          r.periodDebitIdr,
          r.periodCreditIdr,
          r.endingDebitIdr,
          r.endingCreditIdr,
        ]),
        [
          'TOTAL',
          'TOTAL NERACA SALDO',
          '-',
          '-',
          trialBalance.totalPeriodDebitIdr,
          trialBalance.totalPeriodCreditIdr,
          trialBalance.totalEndingDebitIdr,
          trialBalance.totalEndingCreditIdr,
        ],
      ]
    );
  };

  const handleExportTrialBalancePdf = () => {
    exportTableToPdf({
      filename: 'DomestiqHub_Neraca_Saldo',
      title: 'Neraca Saldo (Trial Balance)',
      subtitle: `Periode: ${ledgerStartDate || 'Awal'} s/d ${ledgerEndDate || 'Sekarang'} | Status: ${
        trialBalance.isBalanced ? 'Seimbang (Balanced)' : 'Selisih Terdeteksi'
      }`,
      headers: ['Kode', 'Nama Akun', 'Kategori', 'Saldo Awal', 'Mutasi Debit', 'Mutasi Kredit', 'Akhir Debit', 'Akhir Kredit'],
      rows: [
        ...trialBalance.rows.map((r) => [
          r.account.code,
          r.account.name,
          r.account.category,
          formatCurrency(r.openingBalanceIdr),
          formatCurrency(r.periodDebitIdr),
          formatCurrency(r.periodCreditIdr),
          r.endingDebitIdr > 0 ? formatCurrency(r.endingDebitIdr) : '-',
          r.endingCreditIdr > 0 ? formatCurrency(r.endingCreditIdr) : '-',
        ]),
        [
          '',
          'TOTAL NERACA SALDO',
          '',
          '',
          formatCurrency(trialBalance.totalPeriodDebitIdr),
          formatCurrency(trialBalance.totalPeriodCreditIdr),
          formatCurrency(trialBalance.totalEndingDebitIdr),
          formatCurrency(trialBalance.totalEndingCreditIdr),
        ],
      ],
      company: state.settings,
      orientation: 'landscape',
    });
  };

  const incomePeriodLabel = `${ledgerStartDate || 'Awal'} s/d ${ledgerEndDate || 'Sekarang'}`;

  const handleExportIncomeStatementCsv = () => {
    exportTableToCsv(
      'DomestiqHub_Laporan_Laba_Rugi',
      ['Bagian', 'Kode Akun', 'Nama Pos / Akun', 'Nominal (IDR)'],
      [
        ...incomeStatement.revenues.map((r) => ['Pendapatan Usaha', r.code, r.name, r.amountIdr]),
        ['Subtotal', '', 'Total Pendapatan Usaha', incomeStatement.totalRevenueIdr],
        ...incomeStatement.cogs.map((r) => ['Harga Pokok Penjualan (HPP)', r.code, r.name, r.amountIdr]),
        ['Subtotal', '', 'Laba Kotor (Gross Profit)', incomeStatement.grossProfitIdr],
        ...incomeStatement.expenses.map((r) => ['Beban Operasional', r.code, r.name, r.amountIdr]),
        ['Subtotal', '', 'Total Beban Operasional', incomeStatement.totalExpensesIdr],
        ['Ringkasan', '', 'LABA BERSIH PERIODE BERJALAN', incomeStatement.netIncomeIdr],
      ]
    );
  };

  const handleExportIncomeStatementExcel = () => {
    exportTableToExcel('DomestiqHub_Laporan_Laba_Rugi', 'Laba Rugi', [
      ...incomeStatement.revenues.map((r) => ({
        Bagian: 'Pendapatan Usaha',
        KodeAkun: r.code,
        NamaAkun: r.name,
        NominalIDR: r.amountIdr,
      })),
      {
        Bagian: 'Subtotal',
        KodeAkun: '-',
        NamaAkun: 'Total Pendapatan Usaha',
        NominalIDR: incomeStatement.totalRevenueIdr,
      },
      ...incomeStatement.cogs.map((r) => ({
        Bagian: 'Harga Pokok Penjualan (HPP)',
        KodeAkun: r.code,
        NamaAkun: r.name,
        NominalIDR: r.amountIdr,
      })),
      {
        Bagian: 'Subtotal',
        KodeAkun: '-',
        NamaAkun: 'Laba Kotor (Gross Profit)',
        NominalIDR: incomeStatement.grossProfitIdr,
      },
      ...incomeStatement.expenses.map((r) => ({
        Bagian: 'Beban Operasional',
        KodeAkun: r.code,
        NamaAkun: r.name,
        NominalIDR: r.amountIdr,
      })),
      {
        Bagian: 'Subtotal',
        KodeAkun: '-',
        NamaAkun: 'Total Beban Operasional',
        NominalIDR: incomeStatement.totalExpensesIdr,
      },
      {
        Bagian: 'Ringkasan',
        KodeAkun: '-',
        NamaAkun: 'LABA BERSIH PERIODE BERJALAN',
        NominalIDR: incomeStatement.netIncomeIdr,
      },
    ]);
  };

  const handleExportIncomeStatementPdf = () => {
    exportIncomeStatementPdf(incomeStatement, state.settings, incomePeriodLabel);
  };

  const handleExportMonthlyCsv = () => {
    exportTableToCsv(
      'DomestiqHub_Performa_Bulanan',
      ['Bulan', 'Omzet (IDR)', 'HPP (IDR)', 'Laba Kotor (IDR)', 'Margin Kotor (%)', 'Beban OpEx (IDR)', 'Laba Bersih (IDR)', 'Jumlah PO', 'Nilai PO (IDR)', 'Jumlah SO', 'Nilai SO (IDR)'],
      [
        ...monthlyPerformance.months.map((m) => [
          m.monthLabel,
          m.revenueIdr,
          m.cogsIdr,
          m.grossProfitIdr,
          Number(m.grossMarginPercent.toFixed(1)),
          m.operatingExpensesIdr,
          m.netIncomeIdr,
          m.poCount,
          m.poTotalIdr,
          m.soCount,
          m.soTotalIdr,
        ]),
        [
          'TOTAL AKUMULASI',
          monthlyPerformance.totalRevenueIdr,
          monthlyPerformance.totalCogsIdr,
          monthlyPerformance.totalGrossProfitIdr,
          monthlyPerformance.totalRevenueIdr > 0
            ? Number(((monthlyPerformance.totalGrossProfitIdr / monthlyPerformance.totalRevenueIdr) * 100).toFixed(1))
            : 0,
          monthlyPerformance.totalOperatingExpensesIdr,
          monthlyPerformance.totalNetIncomeIdr,
          monthlyPerformance.months.reduce((s, m) => s + m.poCount, 0),
          monthlyPerformance.totalPoIdr,
          monthlyPerformance.months.reduce((s, m) => s + m.soCount, 0),
          monthlyPerformance.totalSoIdr,
        ],
      ]
    );
  };

  const handleExportMonthlyExcel = () => {
    exportTableToExcel(
      'DomestiqHub_Performa_Bulanan',
      'Performa Bulanan',
      monthlyPerformance.months.map((m) => ({
        Bulan: m.monthLabel,
        OmzetIDR: m.revenueIdr,
        HPPIDR: m.cogsIdr,
        LabaKotorIDR: m.grossProfitIdr,
        MarginKotorPersen: Number(m.grossMarginPercent.toFixed(1)),
        BebanOpExIDR: m.operatingExpensesIdr,
        LabaBersihIDR: m.netIncomeIdr,
        JumlahPO: m.poCount,
        NilaiPOIDR: m.poTotalIdr,
        JumlahSO: m.soCount,
        NilaiSOIDR: m.soTotalIdr,
      }))
    );
  };

  const handleExportMonthlyPdf = () => {
    exportMonthlyPerformancePdf(monthlyPerformance, state.settings);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100">
            {tr('Accounting & Buku Besar (General Ledger)', 'Accounting & General Ledger')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {tr(
              'Pembukuan double-entry otomatis, buku besar per akun, jurnal umum, neraca saldo, laporan keuangan & hutang-piutang.',
              'Automated double-entry bookkeeping, account ledger, general journal, trial balance, financial statements & AP/AR.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <div className="hidden sm:inline-flex items-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] px-2.5 py-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
            {tr('Kurs', 'FX')}: 1 USD = {formatCurrency(rate, 'IDR')}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Export Buku Besar CSV"
            onClick={handleExportBukuBesarCsv}
            className="whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
            Export CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Export Buku Besar Excel"
            onClick={handleExportBukuBesarExcel}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
            Excel
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Cetak Preview Buku Besar"
            onClick={() => {
              if (effectiveAccountId === 'ALL' || !activeLedgerStatement) {
                openPrintPreview(
                  buildTableReportPrintDoc({
                    documentTitle: 'BUKU BESAR UMUM (GENERAL LEDGER) — SEMUA AKUN',
                    documentNumber: `GL-ALL-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
                    filenameBase: 'DomestiqHub_Buku_Besar_Semua_Akun',
                    subtitle: `Periode: ${ledgerStartDate || 'Awal'} s/d ${ledgerEndDate || 'Sekarang'}`,
                    company: state.settings,
                    orientation: 'landscape',
                    columns: [
                      { header: 'Tanggal', align: 'left', mono: true },
                      { header: 'No. Jurnal', align: 'left', mono: true },
                      { header: 'Kode', align: 'left', mono: true },
                      { header: 'Akun', align: 'left' },
                      { header: 'Keterangan', align: 'left' },
                      { header: 'Debit (IDR)', align: 'right', mono: true },
                      { header: 'Kredit (IDR)', align: 'right', mono: true },
                    ],
                    rows: allAccountFlatLines.map((r) => [
                      r.entry.entryDate,
                      r.entry.entryNumber,
                      r.accountCode,
                      r.accountName,
                      r.entry.description,
                      r.debitIdr > 0 ? formatCurrency(r.debitIdr) : '-',
                      r.creditIdr > 0 ? formatCurrency(r.creditIdr) : '-',
                    ]),
                  }),
                  handleExportBukuBesarPdf
                );
                return;
              }

              openPrintPreview(
                buildTableReportPrintDoc({
                  documentTitle: `BUKU BESAR AKUN ${activeLedgerStatement.account.code} — ${activeLedgerStatement.account.name}`,
                  documentNumber: `GL-${activeLedgerStatement.account.code}`,
                  filenameBase: `Buku_Besar_${activeLedgerStatement.account.code}`,
                  subtitle: `Saldo Normal: ${activeLedgerStatement.account.normalBalance} | Saldo Akhir: ${formatCurrency(activeLedgerStatement.closingBalanceIdr)}`,
                  company: state.settings,
                  orientation: 'landscape',
                  columns: [
                    { header: 'Tanggal', align: 'left', mono: true },
                    { header: 'No. Jurnal', align: 'left', mono: true },
                    { header: 'Ref', align: 'left', mono: true },
                    { header: 'Keterangan', align: 'left' },
                    { header: 'Debit (IDR)', align: 'right', mono: true },
                    { header: 'Kredit (IDR)', align: 'right', mono: true },
                    { header: 'Saldo Berjalan (IDR)', align: 'right', mono: true, bold: true },
                  ],
                  rows: [
                    [
                      ledgerStartDate || '-',
                      'SALDO AWAL',
                      '-',
                      'Saldo Awal Periode',
                      '-',
                      '-',
                      formatCurrency(activeLedgerStatement.openingBalanceIdr),
                    ],
                    ...filteredLedgerRows.map((r) => [
                      r.entryDate,
                      r.entryNumber,
                      r.referenceNumber || '-',
                      r.memo ? `${r.description} — ${r.memo}` : r.description,
                      r.debitIdr > 0 ? formatCurrency(r.debitIdr) : '-',
                      r.creditIdr > 0 ? formatCurrency(r.creditIdr) : '-',
                      formatCurrency(r.runningBalanceIdr),
                    ]),
                  ],
                  totals: [
                    { label: 'Total Debit', value: formatCurrency(activeLedgerStatement.totalDebitIdr) },
                    { label: 'Total Kredit', value: formatCurrency(activeLedgerStatement.totalCreditIdr) },
                    {
                      label: 'Saldo Akhir',
                      value: formatCurrency(activeLedgerStatement.closingBalanceIdr),
                      isGrandTotal: true,
                    },
                  ],
                }),
                handleExportBukuBesarPdf
              );
            }}
          >
            <Printer className="h-3.5 w-3.5 text-[#0B1B3A] dark:text-slate-100" />
            Cetak Preview
          </Button>
          {canWrite && (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => setShowJournalModal(true)}
              className="w-full sm:w-auto"
            >
              <Plus className="h-4 w-4" />
              {tr('Buat Jurnal Umum', 'Create Journal Entry')}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip (2x2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400">
                {tr('Kas & Bank', 'Cash & Bank')}
              </span>
              <Landmark className="h-4 w-4 text-[#1B5E99] dark:text-sky-400 shrink-0" />
            </div>
            <div className="mt-1.5 text-sm sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums truncate">
              {formatCompactIdr(totalCashBankIdr, lang)}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {tr('Akun', 'Accounts')}{' '}
              {cashBankAccounts.length > 0
                ? cashBankAccounts.map((a) => a.code).join(', ')
                : '-'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400">
                {tr('Piutang (AR)', 'Receivables (AR)')}
              </span>
              <BookOpen className="h-4 w-4 text-[#1B5E99] dark:text-sky-400 shrink-0" />
            </div>
            <div className="mt-1.5 text-sm sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums truncate">
              {formatCompactIdr(totalArIdr, lang)}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {state.invoices.filter((i) => i.ledgerType === 'AR' && i.balanceDue > 0).length}{' '}
              {tr('invoice berjalan', 'open invoices')}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400">
                {tr('Hutang (AP)', 'Payables (AP)')}
              </span>
              <CreditCard className="h-4 w-4 text-[#B88918] dark:text-amber-300 shrink-0" />
            </div>
            <div className="mt-1.5 text-sm sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100 font-mono tabular-nums truncate">
              {formatCompactIdr(totalApIdr, lang)}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {state.invoices.filter((i) => i.ledgerType === 'AP' && i.balanceDue > 0).length}{' '}
              {tr('tagihan terbuka', 'open bills')}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400">
                {tr('Laba Bersih', 'Net Income')}
              </span>
              <Scale className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            </div>
            <div
              className={`mt-1.5 text-sm sm:text-xl font-bold font-mono tabular-nums truncate ${
                allTimeIncomeStatement.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-rose-400'
              }`}
            >
              {formatCompactIdr(allTimeIncomeStatement.netIncomeIdr, lang)}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {tr('Omzet', 'Revenue')} {formatCompactIdr(allTimeIncomeStatement.totalRevenueIdr, lang)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Cross-Module ERP Integration Audit & Sync Strip */}
      {integrationAudit.totalPending > 0 ? (
        <Card className="border-amber-200 dark:border-amber-500/25 bg-amber-50/50">
          <CardContent className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2 rounded-lg shrink-0 bg-amber-100 dark:bg-amber-500/18 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs sm:text-sm font-bold text-[#0B1B3A] dark:text-slate-100">
                    Audit Integrasi ERP (PO / SO / Gudang / GL)
                  </span>
                  <StatusLabel
                    status={`${integrationAudit.totalPending} Item Belum Sinkron`}
                    tone="warning"
                  />
                </div>
                <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">
                  {`Ditemukan data tertinggal — PO belum GR/Stok: ${integrationAudit.poMissingFulfillment}, PO tanpa AP/GL: ${integrationAudit.poMissingApOrGl}, SO tanpa AR/GL: ${integrationAudit.soMissingArOrGl}, Invoice tanpa Jurnal GL: ${integrationAudit.invoicesMissingGl}.`}
                </p>
              </div>
            </div>

            {canWrite && (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  disabled={isSyncingIntegrations}
                  onClick={async () => {
                    setIsSyncingIntegrations(true);
                    try {
                      await erp.auditAndSyncErpIntegrations();
                    } finally {
                      setIsSyncingIntegrations(false);
                    }
                  }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncingIntegrations ? 'animate-spin' : ''}`} />
                  {isSyncingIntegrations ? 'Menyinkronkan...' : 'Sinkronkan Semua Integrasi'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.04] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
              {tr('Audit Integrasi ERP', 'ERP Integration Audit')}
            </span>
            <StatusLabel status={tr('Tersinkronisasi 100%', '100% Synced')} tone="success" />
          </div>
          {canWrite && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSyncingIntegrations}
              onClick={async () => {
                setIsSyncingIntegrations(true);
                try {
                  await erp.auditAndSyncErpIntegrations();
                } finally {
                  setIsSyncingIntegrations(false);
                }
              }}
              className="h-7 px-2.5 text-xs text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncingIntegrations ? 'animate-spin' : ''}`} />
              {isSyncingIntegrations ? tr('Sinkronisasi...', 'Syncing...') : tr('Re-Sync', 'Re-Sync')}
            </Button>
          )}
        </div>
      )}

      {/* Main Navigation Tabs (5 clean tabs + inner segmented toggles) */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <ModuleTabBar
          lang={lang}
          activeValue={primaryTab}
          onSelect={(val) => {
            if (val === 'invoices') setActiveTab('invoices');
            else if (val === 'statements') setActiveTab('statements');
            else setActiveTab(val);
          }}
          items={[
            {
              value: 'invoices',
              label: tr('Hutang & Piutang', 'AP & AR'),
              icon: CreditCard,
              badge:
                accountingAttention.totalOpenCount > 0
                  ? {
                      count: accountingAttention.totalOpenCount,
                      tone: accountingAttention.totalOverdueCount > 0 ? 'danger' : 'warning',
                      tooltipId: `${accountingAttention.unpaidApCount} hutang & ${accountingAttention.unpaidArCount} piutang belum lunas (${accountingAttention.totalOverdueCount} terlambat)`,
                      tooltipEn: `${accountingAttention.unpaidApCount} open AP & ${accountingAttention.unpaidArCount} open AR (${accountingAttention.totalOverdueCount} overdue)`,
                    }
                  : null,
            },
            {
              value: 'journals',
              label: tr('Jurnal', 'Journals'),
              icon: BookOpen,
            },
            {
              value: 'ledger',
              label: tr('Buku Besar', 'General Ledger'),
              icon: Scale,
            },
            {
              value: 'statements',
              label: tr('Laporan & Akun', 'Statements & CoA'),
              icon: BarChart3,
            },
            {
              value: 'closing',
              label: tr('Tutup Buku', 'Period Close'),
              icon: CalendarClock,
            },
          ]}
        />

        {primaryTab === 'invoices' && (
          <SegmentedSubToggle
            lang={lang}
            value={activeTab === 'aging' ? 'aging' : 'invoices'}
            onChange={setActiveTab}
            options={[
              {
                value: 'invoices',
                label: tr('Daftar Hutang & Piutang', 'AP & AR Invoices'),
                badge:
                  accountingAttention.totalOpenCount > 0
                    ? {
                        count: accountingAttention.totalOpenCount,
                        tone: accountingAttention.totalOverdueCount > 0 ? 'danger' : 'warning',
                        tooltipId: `${accountingAttention.totalOverdueCount} terlambat`,
                        tooltipEn: `${accountingAttention.totalOverdueCount} overdue`,
                      }
                    : null,
              },
              {
                value: 'aging',
                label: tr('Aging Report', 'Aging Report'),
                badge:
                  accountingAttention.totalOverdueCount > 0
                    ? {
                        count: accountingAttention.totalOverdueCount,
                        tone: 'danger',
                        tooltipId: `${accountingAttention.totalOverdueCount} faktur lewat jatuh tempo`,
                        tooltipEn: `${accountingAttention.totalOverdueCount} overdue invoices`,
                      }
                    : null,
              },
            ]}
          />
        )}

        {primaryTab === 'statements' && (
          <SegmentedSubToggle
            lang={lang}
            value={activeTab === 'coa' ? 'coa' : 'statements'}
            onChange={setActiveTab}
            options={[
              { value: 'statements', label: tr('Neraca & Laporan', 'Financial Statements') },
              { value: 'coa', label: tr('Daftar Akun (CoA)', 'Chart of Accounts') },
            ]}
          />
        )}

        {primaryTab === 'closing' && (
          <SegmentedSubToggle
            lang={lang}
            value={activeTab === 'tax-pro' ? 'tax-pro' : 'closing'}
            onChange={setActiveTab}
            options={[
              { value: 'closing', label: tr('Tutup Buku', 'Period Close') },
              { value: 'tax-pro', label: tr('Pajak, Bank & Aset', 'Tax, Bank & Assets') },
            ]}
          />
        )}

        <GeneralLedgerSection
          sortedAccounts={sortedAccounts}
          journalEntries={state.journalEntries}
          effectiveAccountId={effectiveAccountId}
          ledgerStartDate={ledgerStartDate}
          ledgerEndDate={ledgerEndDate}
          ledgerSearch={ledgerSearch}
          activeLedgerStatement={activeLedgerStatement}
          filteredLedgerRows={filteredLedgerRows}
          allAccountFlatLines={allAccountFlatLines}
          isDirektur={isDirektur}
          selection={ledgerSelection}
          onSelectedAccountIdChange={setSelectedAccountId}
          onLedgerStartDateChange={setLedgerStartDate}
          onLedgerEndDateChange={setLedgerEndDate}
          onLedgerSearchChange={setLedgerSearch}
          onResetFilters={() => {
            setLedgerStartDate('');
            setLedgerEndDate('');
            setLedgerSearch('');
          }}
          onViewJournal={setViewJournal}
          onBulkDeleteJournalEntries={erp.bulkDeleteJournalEntries}
          onDeleteJournalEntry={erp.deleteJournalEntry}
          onRequestConfirm={setConfirmDialog}
        />

        <JournalEntryTable
          items={jnlPagination.items}
          filteredJournals={filteredJournals}
          totalSortedCount={sortedJournals.length}
          autoJournalCount={autoJournalCount}
          manualJournalCount={manualJournalCount}
          grniAccountCode={resolvedGlMapping.grni.accountCode}
          grniBalanceIdr={grniBalanceIdr}
          dummyJournalCount={dummyJournalCount}
          canWrite={canWrite}
          isDirektur={isDirektur}
          journalSearch={journalSearch}
          journalTypeFilter={journalTypeFilter}
          journalStatusFilter={journalStatusFilter}
          journalSourceFilter={journalSourceFilter}
          jnlPeriod={jnlPeriod}
          selection={journalSelection}
          pagination={jnlPagination}
          onJournalSearchChange={setJournalSearch}
          onJournalTypeFilterChange={setJournalTypeFilter}
          onJournalStatusFilterChange={setJournalStatusFilter}
          onJournalSourceFilterChange={setJournalSourceFilter}
          onPeriodChange={setJnlPeriod}
          onPageChange={setJnlPage}
          onPageSizeChange={setJnlPageSize}
          onOpenCreateJournal={() => setShowJournalModal(true)}
          onViewJournal={setViewJournal}
          onOpenDetailDrawer={(id) => openDetailDrawer({ entityType: 'journal_entry', id })}
          onBulkVoidJournalEntries={erp.bulkVoidJournalEntries}
          onBulkDeleteJournalEntries={erp.bulkDeleteJournalEntries}
          onClearDummyJournalEntries={erp.clearDummyJournalEntries}
          onVoidJournalEntry={erp.voidJournalEntry}
          onDeleteJournalEntry={erp.deleteJournalEntry}
          onRequestConfirm={setConfirmDialog}
        />

        <FinancialStatementsSection
          trialBalance={trialBalance}
          incomeStatement={incomeStatement}
          balanceSheet={balanceSheet}
          monthlyPerformance={monthlyPerformance}
          companySettings={state.settings}
          ledgerStartDate={ledgerStartDate}
          ledgerEndDate={ledgerEndDate}
          incomePeriodLabel={incomePeriodLabel}
          onSelectAccountForLedger={(id) => {
            setSelectedAccountId(id);
            setActiveTab('ledger');
          }}
          onExportTrialBalanceCsv={handleExportTrialBalanceCsv}
          onExportTrialBalanceExcel={handleExportTrialBalanceExcel}
          onExportTrialBalancePdf={handleExportTrialBalancePdf}
          onExportIncomeStatementCsv={handleExportIncomeStatementCsv}
          onExportIncomeStatementExcel={handleExportIncomeStatementExcel}
          onExportIncomeStatementPdf={handleExportIncomeStatementPdf}
          onExportMonthlyCsv={handleExportMonthlyCsv}
          onExportMonthlyExcel={handleExportMonthlyExcel}
          onExportMonthlyPdf={handleExportMonthlyPdf}
          onOpenPrintPreview={openPrintPreview}
        />

        <ChartOfAccountsTable
          filteredCoaRows={filteredCoaRows}
          coaSearch={coaSearch}
          coaCategoryFilter={coaCategoryFilter}
          canWrite={canWrite}
          isDirektur={isDirektur}
          selection={coaSelection}
          onCoaSearchChange={setCoaSearch}
          onCoaCategoryFilterChange={setCoaCategoryFilter}
          onOpenCreateCoa={() => setCoaModal({ open: true, editingAccount: null })}
          onOpenEditCoa={(acc) => setCoaModal({ open: true, editingAccount: acc })}
          onOpenLedgerForAccount={(id) => {
            setSelectedAccountId(id);
            setActiveTab('ledger');
          }}
          onBulkDeleteChartAccounts={erp.bulkDeleteChartAccounts}
          onDeleteChartAccount={erp.deleteChartAccount}
          onRequestConfirm={setConfirmDialog}
        />

        <ApArInvoiceSection
          items={invPagination.items}
          allInvoices={state.invoices}
          customers={state.customers}
          suppliers={state.suppliers}
          salesOrders={state.salesOrders}
          purchaseOrders={state.purchaseOrders}
          sortedAccounts={sortedAccounts}
          cashBankAccounts={cashBankAccounts}
          accountById={accountById}
          companySettings={state.settings}
          rate={rate}
          pphSummary={pphSummary}
          canWrite={canWrite}
          isDirektur={isDirektur}
          invoiceLedgerFilter={invoiceLedgerFilter}
          invoiceStatusFilter={invoiceStatusFilter}
          invPeriod={invPeriod}
          selection={invoiceSelection}
          pagination={invPagination}
          onInvoiceLedgerFilterChange={setInvoiceLedgerFilter}
          onInvoiceStatusFilterChange={setInvoiceStatusFilter}
          onPeriodChange={setInvPeriod}
          onPageChange={setInvPage}
          onPageSizeChange={setInvPageSize}
          onOpenDetailDrawer={(id) => openDetailDrawer({ entityType: 'invoice', id })}
          onOpenPrintPreview={openPrintPreview}
          onRecordInvoicePayment={erp.recordInvoicePayment}
          onUpdateInvoiceTaxNumber={erp.updateInvoiceTaxNumber}
          onDeleteInvoice={erp.deleteInvoice}
          onBulkDeleteInvoices={erp.bulkDeleteInvoices}
          onRequestConfirm={setConfirmDialog}
        />

        <AgingReportSection agingBuckets={agingBuckets} apAging={apAging} arAging={arAging} />

        <AccountingPeriodManager
          sortedPostingPeriods={sortedPostingPeriods}
          periodStatusCounts={periodStatusCounts}
          sortedAccounts={sortedAccounts}
          cashBankAccounts={cashBankAccounts}
          glAccountDeterminations={state.glAccountDeterminations}
          resolvedGlMapping={resolvedGlMapping}
          budgets={state.budgets}
          budgetRows={budgetRows}
          canClosePeriod={canClosePeriod}
          canWrite={canWrite}
          canWriteBudget={canWriteBudget}
          isDirektur={isDirektur}
          onSavePostingPeriod={erp.savePostingPeriod}
          onTransitionPostingPeriodStatus={erp.transitionPostingPeriodStatus}
          onDeletePostingPeriod={erp.deletePostingPeriod}
          onSaveGlAccountDetermination={erp.saveGlAccountDetermination}
          onSaveBudget={erp.saveBudget}
          onDeleteBudget={erp.deleteBudget}
          onRequestConfirm={setConfirmDialog}
        />

        <TabsContent value="tax-pro">
          <FinanceTaxProPanel
            state={state}
            sortedAccounts={sortedAccounts}
            cashBankAccounts={cashBankAccounts}
            exchangeRateUsdIdr={rate}
            taxRatePercent={state.settings.taxRatePercent ?? 11}
            canWrite={canWrite}
            onCreateJournalEntry={erp.createJournalEntry}
            onRecordInvoicePayment={erp.recordInvoicePayment}
          />
        </TabsContent>
      </Tabs>

      <JournalEntryForm
        open={showJournalModal}
        onOpenChange={setShowJournalModal}
        sortedAccounts={sortedAccounts}
        periodClosings={state.periodClosings}
        accountingPeriods={state.accountingPeriods || []}
        onCreateJournalEntry={erp.createJournalEntry}
      />

      <JournalVoucherDetailDialog
        journal={viewJournal}
        canWrite={canWrite}
        isDirektur={isDirektur}
        onClose={() => setViewJournal(null)}
        onVoidJournalEntry={erp.voidJournalEntry}
        onDeleteJournalEntry={erp.deleteJournalEntry}
        onRequestConfirm={setConfirmDialog}
      />

      <ChartAccountFormDialog
        open={coaModal.open}
        editingAccount={coaModal.editingAccount}
        onClose={() => setCoaModal({ open: false, editingAccount: null })}
        onSaveChartAccount={erp.saveChartAccount}
      />

      <AccountingConfirmDialog
        confirmDialog={confirmDialog}
        onClose={() => setConfirmDialog(null)}
      />
    </div>
  );
}
