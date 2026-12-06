import {
  type AccountCategory,
  type AccountingInvoice,
  type AccountingPeriod,
  type AccountingPeriodLock,
  type ApInvoice,
  type ArInvoice,
  type ChartAccount,
  type CurrencyCode,
  type DeliveryOrder,
  type GlAccountDetermination,
  type GoodsReceipt,
  type GoodsReturn,
  type InvoiceStatus,
  type JournalEntry,
  type JournalLine,
  type LandedCost,
  type MonthlyBudget,
  type PostingPeriodStatus,
  type Product,
} from '../../../models/types';
import { convertToIdr, formatCurrency, type SapValidationResult } from '../../../models/erpShared';

export function computeInvoiceStatus(
  totalAmount: number,
  paidAmount: number,
  dueDateIso: string,
  nowDate: Date = new Date()
): { balanceDue: number; status: InvoiceStatus } {
  const safeTotal = Math.max(0, totalAmount);
  const safePaid = Math.max(0, Math.min(safeTotal, paidAmount));
  const balanceDue = Math.max(0, Math.round((safeTotal - safePaid) * 100) / 100);

  if (balanceDue <= 0.001) {
    return { balanceDue: 0, status: 'PAID' };
  }

  const dueTime = new Date(dueDateIso).getTime();
  const isOverdue = Number.isFinite(dueTime) && dueTime < nowDate.getTime();

  if (safePaid > 0) {
    return { balanceDue, status: isOverdue ? 'OVERDUE' : 'PARTIAL' };
  }
  return { balanceDue, status: isOverdue ? 'OVERDUE' : 'UNPAID' };
}

export type AgingBucket = 'Belum Jatuh Tempo' | '1-30 Hari' | '31-60 Hari' | '61-90 Hari' | '> 90 Hari';

export function getAgingBucket(dueDateIso: string, nowDate: Date = new Date()): AgingBucket {
  const due = new Date(dueDateIso);
  if (Number.isNaN(due.getTime())) return 'Belum Jatuh Tempo';
  const diffMs = nowDate.getTime() - due.getTime();
  const daysPastDue = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (daysPastDue <= 0) return 'Belum Jatuh Tempo';
  if (daysPastDue <= 30) return '1-30 Hari';
  if (daysPastDue <= 60) return '31-60 Hari';
  if (daysPastDue <= 90) return '61-90 Hari';
  return '> 90 Hari';
}

export function summarizeAgingReport(
  invoices: AccountingInvoice[],
  ledgerType: 'AP' | 'AR',
  usdToIdrRate: number,
  nowDate: Date = new Date()
): Record<AgingBucket, number> {
  const summary: Record<AgingBucket, number> = {
    'Belum Jatuh Tempo': 0,
    '1-30 Hari': 0,
    '31-60 Hari': 0,
    '61-90 Hari': 0,
    '> 90 Hari': 0,
  };

  for (const inv of invoices) {
    if (inv.ledgerType !== ledgerType || inv.balanceDue <= 0) continue;
    const bucket = getAgingBucket(inv.dueDate, nowDate);
    const rate = inv.exchangeRate || usdToIdrRate;
    summary[bucket] += convertToIdr(inv.balanceDue, inv.currency, rate);
  }
  return summary;
}

// =========================================================================
// General Ledger (Buku Besar) & Financial Statements Engine
// =========================================================================

export function validateBalancedJournalLines(
  lines: Array<Pick<JournalLine, 'accountId' | 'debitIdr' | 'creditIdr'>>
): {
  valid: boolean;
  totalDebitIdr: number;
  totalCreditIdr: number;
  differenceIdr: number;
  error?: string;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      totalDebitIdr: 0,
      totalCreditIdr: 0,
      differenceIdr: 0,
      error: 'Jurnal wajib memiliki minimal 2 baris akun (Debit & Kredit).',
    };
  }
  if (lines.length > 30) {
    return {
      valid: false,
      totalDebitIdr: 0,
      totalCreditIdr: 0,
      differenceIdr: 0,
      error: 'Maksimal 30 baris akun per dokumen jurnal.',
    };
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.accountId) {
      return {
        valid: false,
        totalDebitIdr: totalDebit,
        totalCreditIdr: totalCredit,
        differenceIdr: Math.abs(totalDebit - totalCredit),
        error: `Baris ${i + 1}: Akun belum dipilih.`,
      };
    }
    const d = Math.round(Number(line.debitIdr) || 0);
    const c = Math.round(Number(line.creditIdr) || 0);
    if (d < 0 || c < 0) {
      return {
        valid: false,
        totalDebitIdr: totalDebit,
        totalCreditIdr: totalCredit,
        differenceIdr: Math.abs(totalDebit - totalCredit),
        error: `Baris ${i + 1}: Nominal Debit/Kredit tidak boleh negatif.`,
      };
    }
    if ((d === 0 && c === 0) || (d > 0 && c > 0)) {
      return {
        valid: false,
        totalDebitIdr: totalDebit,
        totalCreditIdr: totalCredit,
        differenceIdr: Math.abs(totalDebit - totalCredit),
        error: `Baris ${i + 1}: Isi salah satu nominal Debit atau Kredit (> 0).`,
      };
    }
    totalDebit += d;
    totalCredit += c;
  }

  const diff = Math.abs(totalDebit - totalCredit);
  if (totalDebit <= 0) {
    return {
      valid: false,
      totalDebitIdr: totalDebit,
      totalCreditIdr: totalCredit,
      differenceIdr: diff,
      error: 'Total nominal jurnal harus lebih besar dari Rp 0.',
    };
  }
  if (diff !== 0) {
    return {
      valid: false,
      totalDebitIdr: totalDebit,
      totalCreditIdr: totalCredit,
      differenceIdr: diff,
      error: `Jurnal belum seimbang (selisih ${formatCurrency(diff, 'IDR')}).`,
    };
  }

  return {
    valid: true,
    totalDebitIdr: totalDebit,
    totalCreditIdr: totalCredit,
    differenceIdr: 0,
  };
}

export function isCashBankAccount(account: Pick<ChartAccount, 'id' | 'code' | 'name' | 'category'>): boolean {
  if (account.category !== 'Aset') return false;
  const code = (account.code || '').trim().toLowerCase();
  const name = (account.name || '').trim().toLowerCase();

  // Exclude non-cash standard current asset keywords unless explicitly prefixed as cash/bank
  const isReceivableOrStockOrTax =
    name.includes('piutang') ||
    name.includes('persediaan') ||
    name.includes('ppn') ||
    name.includes('pajak') ||
    name.includes('inventori') ||
    name.includes('inventory');
  if (isReceivableOrStockOrTax) return false;

  if (
    account.id === 'coa_1101' ||
    account.id === 'coa_1102' ||
    account.id === 'coa_1103' ||
    code.startsWith('11') ||
    code.startsWith('1-11') ||
    code.startsWith('1.11')
  ) {
    return true;
  }

  return (
    name.includes('kas') ||
    name.includes('cash') ||
    name.includes('bank') ||
    name.includes('giro') ||
    name.includes('petty') ||
    name.includes('rekening') ||
    name.includes('dompet') ||
    name.includes('ewallet') ||
    name.includes('e-wallet') ||
    name.includes('treasury')
  );
}

export function getCashBankAccounts(accounts: ChartAccount[]): ChartAccount[] {
  const active = accounts
    .filter((a) => a.active)
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code));
  const cashBank = active.filter(isCashBankAccount);
  if (cashBank.length > 0) return cashBank;
  // Graceful fallback if user uses custom numbering outside 11xx without cash/bank keywords
  return active.filter((a) => a.category === 'Aset');
}

export function pickCashBankAccountId(paymentMethod: string, accounts?: ChartAccount[]): string {
  const lower = (paymentMethod || '').toLowerCase();
  if (accounts && accounts.length > 0) {
    const candidates = getCashBankAccounts(accounts);
    const byCode = candidates.find((a) => a.code && lower.includes(a.code.toLowerCase()));
    if (byCode) return byCode.id;
    const byName = candidates.find((a) => a.name && lower.includes(a.name.toLowerCase()));
    if (byName) return byName.id;
  }
  if (lower.includes('kas') || lower.includes('tunai')) {
    const fallbackKas = accounts?.find((a) => a.id === 'coa_1101' || a.code === '1101');
    return fallbackKas?.id || 'coa_1101';
  }
  if (lower.includes('bca')) {
    const fallbackBca = accounts?.find((a) => a.id === 'coa_1103' || a.code === '1103');
    return fallbackBca?.id || 'coa_1103';
  }
  const fallbackBank = accounts?.find((a) => a.id === 'coa_1102' || a.code === '1102');
  return fallbackBank?.id || 'coa_1102';
}

export interface LedgerTransactionRow {
  entryId: string;
  entryNumber: string;
  entryDate: string;
  journalType: JournalEntry['journalType'];
  referenceNumber?: string;
  description: string;
  memo?: string;
  debitIdr: number;
  creditIdr: number;
  runningBalanceIdr: number;
}

export interface AccountLedgerStatement {
  account: ChartAccount;
  openingBalanceIdr: number;
  totalDebitIdr: number;
  totalCreditIdr: number;
  closingBalanceIdr: number;
  rows: LedgerTransactionRow[];
}

export function computeLedgerStatement(
  account: ChartAccount,
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string,
  knownAccountIds?: Set<string>
): AccountLedgerStatement {
  const posted = entries
    .filter((e) => e.status === 'Posted')
    .slice()
    .sort((a, b) => {
      if (a.entryDate !== b.entryDate) return a.entryDate.localeCompare(b.entryDate);
      return a.createdAt.localeCompare(b.createdAt);
    });

  let opening = Math.round(Number(account.openingBalanceIdr) || 0);
  const rows: LedgerTransactionRow[] = [];
  let periodDebit = 0;
  let periodCredit = 0;

  const applyDelta = (bal: number, d: number, c: number) =>
    account.normalBalance === 'Debit' ? bal + d - c : bal + c - d;

  for (const entry of posted) {
    if (endDate && entry.entryDate > endDate) continue;
    for (const line of entry.lines) {
      const exactMatch = line.accountId === account.id;
      const unmappedCodeMatch =
        Boolean(account.code) &&
        line.accountCode === account.code &&
        (!knownAccountIds || !knownAccountIds.has(line.accountId));
      if (!exactMatch && !unmappedCodeMatch) continue;
      const d = Math.round(Number(line.debitIdr) || 0);
      const c = Math.round(Number(line.creditIdr) || 0);
      if (startDate && entry.entryDate < startDate) {
        opening = applyDelta(opening, d, c);
      } else {
        periodDebit += d;
        periodCredit += c;
        const prevBalance =
          rows.length > 0 ? rows[rows.length - 1].runningBalanceIdr : opening;
        const runningBalanceIdr = applyDelta(prevBalance, d, c);
        rows.push({
          entryId: entry.id,
          entryNumber: entry.entryNumber,
          entryDate: entry.entryDate,
          journalType: entry.journalType,
          referenceNumber: entry.referenceNumber,
          description: entry.description,
          memo: line.memo,
          debitIdr: d,
          creditIdr: c,
          runningBalanceIdr,
        });
      }
    }
  }

  const closingBalanceIdr =
    rows.length > 0 ? rows[rows.length - 1].runningBalanceIdr : opening;

  return {
    account,
    openingBalanceIdr: opening,
    totalDebitIdr: periodDebit,
    totalCreditIdr: periodCredit,
    closingBalanceIdr,
    rows,
  };
}

export interface TrialBalanceRow {
  account: ChartAccount;
  openingBalanceIdr: number;
  periodDebitIdr: number;
  periodCreditIdr: number;
  closingBalanceIdr: number;
  endingDebitIdr: number;
  endingCreditIdr: number;
}

export interface TrialBalanceSummary {
  rows: TrialBalanceRow[];
  totalPeriodDebitIdr: number;
  totalPeriodCreditIdr: number;
  totalEndingDebitIdr: number;
  totalEndingCreditIdr: number;
  isBalanced: boolean;
}

export function computeTrialBalance(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string
): TrialBalanceSummary {
  const knownAccountIds = new Set(accounts.map((a) => a.id));
  const sortedAccounts = accounts
    .filter((a) => a.active)
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code));

  let totalPeriodDebitIdr = 0;
  let totalPeriodCreditIdr = 0;
  let totalEndingDebitIdr = 0;
  let totalEndingCreditIdr = 0;

  const rows: TrialBalanceRow[] = sortedAccounts.map((acc) => {
    const stmt = computeLedgerStatement(acc, entries, startDate, endDate, knownAccountIds);
    totalPeriodDebitIdr += stmt.totalDebitIdr;
    totalPeriodCreditIdr += stmt.totalCreditIdr;

    let endingDebitIdr = 0;
    let endingCreditIdr = 0;
    if (acc.normalBalance === 'Debit') {
      if (stmt.closingBalanceIdr >= 0) {
        endingDebitIdr = stmt.closingBalanceIdr;
      } else {
        endingCreditIdr = Math.abs(stmt.closingBalanceIdr);
      }
    } else {
      if (stmt.closingBalanceIdr >= 0) {
        endingCreditIdr = stmt.closingBalanceIdr;
      } else {
        endingDebitIdr = Math.abs(stmt.closingBalanceIdr);
      }
    }

    totalEndingDebitIdr += endingDebitIdr;
    totalEndingCreditIdr += endingCreditIdr;

    return {
      account: acc,
      openingBalanceIdr: stmt.openingBalanceIdr,
      periodDebitIdr: stmt.totalDebitIdr,
      periodCreditIdr: stmt.totalCreditIdr,
      closingBalanceIdr: stmt.closingBalanceIdr,
      endingDebitIdr,
      endingCreditIdr,
    };
  });

  return {
    rows,
    totalPeriodDebitIdr,
    totalPeriodCreditIdr,
    totalEndingDebitIdr,
    totalEndingCreditIdr,
    isBalanced: Math.round(totalEndingDebitIdr) === Math.round(totalEndingCreditIdr),
  };
}

export interface FinancialLineSummary {
  accountId: string;
  code: string;
  name: string;
  category: AccountCategory;
  amountIdr: number;
}

export interface IncomeStatementSummary {
  revenues: FinancialLineSummary[];
  cogs: FinancialLineSummary[];
  expenses: FinancialLineSummary[];
  totalRevenueIdr: number;
  totalCogsIdr: number;
  grossProfitIdr: number;
  totalExpensesIdr: number;
  netIncomeIdr: number;
}

export function computeIncomeStatement(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  startDate?: string,
  endDate?: string
): IncomeStatementSummary {
  const tb = computeTrialBalance(accounts, entries, startDate, endDate);
  const revenues: FinancialLineSummary[] = [];
  const cogs: FinancialLineSummary[] = [];
  const expenses: FinancialLineSummary[] = [];

  for (const r of tb.rows) {
    if (r.account.category === 'Pendapatan') {
      revenues.push({
        accountId: r.account.id,
        code: r.account.code,
        name: r.account.name,
        category: r.account.category,
        amountIdr: r.closingBalanceIdr,
      });
    } else if (r.account.category === 'Beban') {
      const target = r.account.code.startsWith('5') ? cogs : expenses;
      target.push({
        accountId: r.account.id,
        code: r.account.code,
        name: r.account.name,
        category: r.account.category,
        amountIdr: r.closingBalanceIdr,
      });
    }
  }

  const totalRevenueIdr = revenues.reduce((s, x) => s + x.amountIdr, 0);
  const totalCogsIdr = cogs.reduce((s, x) => s + x.amountIdr, 0);
  const grossProfitIdr = totalRevenueIdr - totalCogsIdr;
  const totalExpensesIdr = expenses.reduce((s, x) => s + x.amountIdr, 0);
  const netIncomeIdr = grossProfitIdr - totalExpensesIdr;

  return {
    revenues,
    cogs,
    expenses,
    totalRevenueIdr,
    totalCogsIdr,
    grossProfitIdr,
    totalExpensesIdr,
    netIncomeIdr,
  };
}

export interface BalanceSheetSummary {
  assets: FinancialLineSummary[];
  liabilities: FinancialLineSummary[];
  equities: FinancialLineSummary[];
  currentPeriodEarningsIdr: number;
  totalAssetsIdr: number;
  totalLiabilitiesIdr: number;
  totalEquityIdr: number;
  isBalanced: boolean;
}

export function computeBalanceSheet(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  asOfDate?: string
): BalanceSheetSummary {
  const tb = computeTrialBalance(accounts, entries, undefined, asOfDate);
  const pnl = computeIncomeStatement(accounts, entries, undefined, asOfDate);

  const assets: FinancialLineSummary[] = [];
  const liabilities: FinancialLineSummary[] = [];
  const equities: FinancialLineSummary[] = [];

  for (const r of tb.rows) {
    const item: FinancialLineSummary = {
      accountId: r.account.id,
      code: r.account.code,
      name: r.account.name,
      category: r.account.category,
      amountIdr: r.closingBalanceIdr,
    };
    if (r.account.category === 'Aset') assets.push(item);
    else if (r.account.category === 'Kewajiban') liabilities.push(item);
    else if (r.account.category === 'Ekuitas') equities.push(item);
  }

  const totalAssetsIdr = assets.reduce((s, x) => s + x.amountIdr, 0);
  const totalLiabilitiesIdr = liabilities.reduce((s, x) => s + x.amountIdr, 0);
  const baseEquity = equities.reduce((s, x) => s + x.amountIdr, 0);
  const totalEquityIdr = baseEquity + pnl.netIncomeIdr;

  return {
    assets,
    liabilities,
    equities,
    currentPeriodEarningsIdr: pnl.netIncomeIdr,
    totalAssetsIdr,
    totalLiabilitiesIdr,
    totalEquityIdr,
    isBalanced: Math.round(totalAssetsIdr) === Math.round(totalLiabilitiesIdr + totalEquityIdr),
  };
}

export function findSeededDummyAccountingTargets(
  current: { journalEntries: Array<{ id: string }> },
  seed: { journalEntries: Array<{ id: string }> }
): string[] {
  const seedIds = new Set(seed.journalEntries.map((j) => j.id));
  return current.journalEntries.filter((j) => seedIds.has(j.id)).map((j) => j.id);
}

const MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const MONTH_NAMES_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatMonthKeyLabel(monthKey: string, lang: 'id' | 'en' = 'id'): string {
  const [yr, mo] = monthKey.split('-');
  const mIdx = Number(mo) - 1;
  if (!yr || Number.isNaN(mIdx) || mIdx < 0 || mIdx > 11) return monthKey;
  const names = lang === 'en' ? MONTH_NAMES_EN : MONTH_NAMES_ID;
  return `${names[mIdx]} ${yr}`;
}

export interface MonthlyPerformanceRow {
  monthKey: string;
  monthLabel: string;
  revenueIdr: number;
  cogsIdr: number;
  grossProfitIdr: number;
  grossMarginPercent: number;
  operatingExpensesIdr: number;
  netIncomeIdr: number;
  netMarginPercent: number;
  poCount: number;
  poTotalIdr: number;
  soCount: number;
  soTotalIdr: number;
}

export interface MonthlyPerformanceSummary {
  months: MonthlyPerformanceRow[];
  totalRevenueIdr: number;
  totalCogsIdr: number;
  totalGrossProfitIdr: number;
  totalOperatingExpensesIdr: number;
  totalNetIncomeIdr: number;
  totalPoIdr: number;
  totalSoIdr: number;
}

export function computeMonthlyPerformance(
  accounts: ChartAccount[],
  entries: JournalEntry[],
  purchaseOrders: Array<{
    status: string;
    totalAmount: number;
    currency: CurrencyCode;
    exchangeRate?: number;
    createdAt: string;
  }>,
  salesOrders: Array<{
    totalAmount: number;
    currency: CurrencyCode;
    createdAt: string;
  }>,
  defaultExchangeRateUsdIdr: number
): MonthlyPerformanceSummary {
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const monthSet = new Set<string>();

  const postedEntries = entries.filter((e) => e.status === 'Posted');
  for (const e of postedEntries) {
    if (e.entryDate && e.entryDate.length >= 7) {
      monthSet.add(e.entryDate.slice(0, 7));
    }
  }
  for (const po of purchaseOrders) {
    if (po.status !== 'Cancelled' && po.createdAt && po.createdAt.length >= 7) {
      monthSet.add(po.createdAt.slice(0, 7));
    }
  }
  for (const so of salesOrders) {
    if (so.createdAt && so.createdAt.length >= 7) {
      monthSet.add(so.createdAt.slice(0, 7));
    }
  }

  const sortedMonths = Array.from(monthSet).sort();

  const months: MonthlyPerformanceRow[] = sortedMonths.map((monthKey) => {
    let revenueIdr = 0;
    let cogsIdr = 0;
    let operatingExpensesIdr = 0;

    for (const entry of postedEntries) {
      if ((entry.entryDate || '').slice(0, 7) !== monthKey) continue;
      for (const line of entry.lines) {
        const acc = accMap.get(line.accountId);
        if (!acc || !acc.active) continue;
        const debit = Math.round(Number(line.debitIdr) || 0);
        const credit = Math.round(Number(line.creditIdr) || 0);
        if (acc.category === 'Pendapatan') {
          revenueIdr += acc.normalBalance === 'Kredit' ? credit - debit : debit - credit;
        } else if (acc.category === 'Beban') {
          const delta = acc.normalBalance === 'Debit' ? debit - credit : credit - debit;
          if (acc.code.startsWith('5')) {
            cogsIdr += delta;
          } else {
            operatingExpensesIdr += delta;
          }
        }
      }
    }

    const grossProfitIdr = revenueIdr - cogsIdr;
    const netIncomeIdr = grossProfitIdr - operatingExpensesIdr;
    const grossMarginPercent =
      revenueIdr > 0 ? Math.round((grossProfitIdr / revenueIdr) * 1000) / 10 : 0;
    const netMarginPercent =
      revenueIdr > 0 ? Math.round((netIncomeIdr / revenueIdr) * 1000) / 10 : 0;

    const monthPos = purchaseOrders.filter(
      (p) => p.status !== 'Cancelled' && (p.createdAt || '').slice(0, 7) === monthKey
    );
    const poTotalIdr = monthPos.reduce(
      (s, p) => s + convertToIdr(p.totalAmount, p.currency, p.exchangeRate || defaultExchangeRateUsdIdr),
      0
    );

    const monthSos = salesOrders.filter((s) => (s.createdAt || '').slice(0, 7) === monthKey);
    const soTotalIdr = monthSos.reduce(
      (s, so) => s + convertToIdr(so.totalAmount, so.currency, defaultExchangeRateUsdIdr),
      0
    );

    return {
      monthKey,
      monthLabel: formatMonthKeyLabel(monthKey),
      revenueIdr,
      cogsIdr,
      grossProfitIdr,
      grossMarginPercent,
      operatingExpensesIdr,
      netIncomeIdr,
      netMarginPercent,
      poCount: monthPos.length,
      poTotalIdr,
      soCount: monthSos.length,
      soTotalIdr,
    };
  });

  return {
    months,
    totalRevenueIdr: months.reduce((s, m) => s + m.revenueIdr, 0),
    totalCogsIdr: months.reduce((s, m) => s + m.cogsIdr, 0),
    totalGrossProfitIdr: months.reduce((s, m) => s + m.grossProfitIdr, 0),
    totalOperatingExpensesIdr: months.reduce((s, m) => s + m.operatingExpensesIdr, 0),
    totalNetIncomeIdr: months.reduce((s, m) => s + m.netIncomeIdr, 0),
    totalPoIdr: months.reduce((s, m) => s + m.poTotalIdr, 0),
    totalSoIdr: months.reduce((s, m) => s + m.soTotalIdr, 0),
  };
}

export interface VatLineDetail {
  id: string;
  docNumber: string;
  taxInvoiceNumber?: string;
  date: string;
  counterpartyName: string;
  type: 'PPN_KELUARAN' | 'PPN_MASUKAN' | 'RETUR_PENJUALAN' | 'RETUR_PEMBELIAN';
  dppIdr: number;
  vatIdr: number;
}

export interface VatReconciliationSummary {
  periodMonthKey: string;
  ppnKeluaranGrossIdr: number;
  ppnMasukanGrossIdr: number;
  salesReturnVatIdr: number;
  purchaseReturnVatIdr: number;
  netPpnKeluaranIdr: number;
  netPpnMasukanIdr: number;
  netVatPayableIdr: number;
  statusLabel: 'Kurang Bayar' | 'Lebih Bayar' | 'Nihil';
  details: VatLineDetail[];
}

export function computeVatReconciliation(
  invoices: AccountingInvoice[],
  goodsReturns: GoodsReturn[],
  defaultUsdToIdrRate: number,
  periodMonthKey: string = 'ALL',
  options?: {
    isPkp?: boolean;
    taxRatePercent?: number;
    orders?: Array<{ id: string; number?: string; subtotal?: number; taxAmount?: number }>;
  }
): VatReconciliationSummary {
  const rateFallback = defaultUsdToIdrRate > 0 ? defaultUsdToIdrRate : 16200;
  const isPkp = options?.isPkp ?? true;
  const matchesPeriod = (iso?: string): boolean => {
    if (!periodMonthKey || periodMonthKey === 'ALL') return true;
    return (iso || '').slice(0, 7) === periodMonthKey;
  };

  let ppnKeluaranGrossIdr = 0;
  let ppnMasukanGrossIdr = 0;
  let salesReturnVatIdr = 0;
  let purchaseReturnVatIdr = 0;
  const details: VatLineDetail[] = [];

  invoices.forEach((inv) => {
    const docDate = (inv.issueDate || inv.createdAt || '').slice(0, 10);
    if (!matchesPeriod(docDate)) return;
    const totalIdr = convertToIdr(inv.totalAmount, inv.currency, inv.exchangeRate || rateFallback);
    
    let vatIdr = 0;
    let dppIdr = totalIdr;
    if (isPkp) {
      const linkedOrder = options?.orders?.find(
        (o) => o.id === inv.referenceOrderId || o.number === inv.referenceOrderNumber
      );
      if (linkedOrder?.subtotal !== undefined && linkedOrder?.taxAmount !== undefined) {
        const ordSubIdr = convertToIdr(linkedOrder.subtotal, inv.currency, inv.exchangeRate || rateFallback);
        const ordTaxIdr = convertToIdr(linkedOrder.taxAmount, inv.currency, inv.exchangeRate || rateFallback);
        dppIdr = ordSubIdr;
        vatIdr = ordTaxIdr;
      } else {
        const rate = options?.taxRatePercent ?? 11;
        const factor = 1 + rate / 100;
        dppIdr = Math.round(totalIdr / factor);
        vatIdr = totalIdr - dppIdr;
      }
    }

    if (inv.ledgerType === 'AR') {
      ppnKeluaranGrossIdr += vatIdr;
      details.push({
        id: inv.id,
        docNumber: inv.invoiceNumber,
        taxInvoiceNumber: inv.taxInvoiceNumber,
        date: docDate,
        counterpartyName: inv.counterpartyName || '-',
        type: 'PPN_KELUARAN',
        dppIdr,
        vatIdr,
      });
    } else {
      ppnMasukanGrossIdr += vatIdr;
      details.push({
        id: inv.id,
        docNumber: inv.invoiceNumber,
        taxInvoiceNumber: inv.taxInvoiceNumber,
        date: docDate,
        counterpartyName: inv.counterpartyName || '-',
        type: 'PPN_MASUKAN',
        dppIdr,
        vatIdr,
      });
    }
  });

  goodsReturns
    .filter((r) => r.status === 'Completed' && matchesPeriod(r.returnDate))
    .forEach((ret) => {
      const dppIdr = convertToIdr(ret.subtotal, ret.currency, rateFallback);
      const vatIdr = convertToIdr(ret.taxAmount, ret.currency, rateFallback);
      if (ret.returnType === 'SALES_RETURN') {
        salesReturnVatIdr += vatIdr;
        details.push({
          id: ret.id,
          docNumber: ret.returnNumber,
          date: ret.returnDate,
          counterpartyName: ret.counterpartyName,
          type: 'RETUR_PENJUALAN',
          dppIdr: -dppIdr,
          vatIdr: -vatIdr,
        });
      } else {
        purchaseReturnVatIdr += vatIdr;
        details.push({
          id: ret.id,
          docNumber: ret.returnNumber,
          date: ret.returnDate,
          counterpartyName: ret.counterpartyName,
          type: 'RETUR_PEMBELIAN',
          dppIdr: -dppIdr,
          vatIdr: -vatIdr,
        });
      }
    });

  const netPpnKeluaranIdr = Math.max(0, ppnKeluaranGrossIdr - salesReturnVatIdr);
  const netPpnMasukanIdr = Math.max(0, ppnMasukanGrossIdr - purchaseReturnVatIdr);
  const netVatPayableIdr = netPpnKeluaranIdr - netPpnMasukanIdr;

  const statusLabel: VatReconciliationSummary['statusLabel'] =
    netVatPayableIdr > 0 ? 'Kurang Bayar' : netVatPayableIdr < 0 ? 'Lebih Bayar' : 'Nihil';

  details.sort((a, b) => b.date.localeCompare(a.date));

  return {
    periodMonthKey,
    ppnKeluaranGrossIdr,
    ppnMasukanGrossIdr,
    salesReturnVatIdr,
    purchaseReturnVatIdr,
    netPpnKeluaranIdr,
    netPpnMasukanIdr,
    netVatPayableIdr,
    statusLabel,
    details,
  };
}

export function isDateInClosedPeriod(
  isoDate: string,
  periodClosings: AccountingPeriodLock[],
  accountingPeriods?: AccountingPeriod[]
): {
  locked: boolean;
  periodKey: string;
  lockRecord?: AccountingPeriodLock;
  postingPeriod?: AccountingPeriod;
  status?: PostingPeriodStatus;
} {
  const datePart = (isoDate || '').slice(0, 10);
  const periodKey = datePart.slice(0, 7);
  if (datePart.length === 10 && accountingPeriods && accountingPeriods.length > 0) {
    const matchedPeriod = accountingPeriods.find(
      (p) =>
        (p.status === 'Locked' || p.status === 'Closed') &&
        datePart >= p.startDate &&
        datePart <= p.endDate
    );
    if (matchedPeriod) {
      return {
        locked: true,
        periodKey: matchedPeriod.periodCode || periodKey,
        postingPeriod: matchedPeriod,
        status: matchedPeriod.status,
      };
    }
  }
  if (!periodKey || periodKey.length !== 7) {
    return { locked: false, periodKey: '' };
  }
  const found = periodClosings.find((p) => p.periodKey === periodKey && p.locked);
  return {
    locked: Boolean(found),
    periodKey,
    lockRecord: found,
    status: found ? 'Locked' : undefined,
  };
}

export interface BudgetVsActualRow {
  periodKey: string;
  monthLabel: string;
  targetRevenueIdr: number;
  actualRevenueIdr: number;
  revenueAttainmentPercent: number;
  maxCogsIdr: number;
  actualCogsIdr: number;
  cogsVarianceIdr: number;
  maxOpexIdr: number;
  actualOpexIdr: number;
  opexVarianceIdr: number;
  targetNetIncomeIdr: number;
  actualNetIncomeIdr: number;
  netIncomeVarianceIdr: number;
  notes?: string;
}

export function computeBudgetVsActual(
  budgets: MonthlyBudget[],
  monthlySummary: MonthlyPerformanceSummary,
  lang: 'id' | 'en' = 'id'
): BudgetVsActualRow[] {
  const actualMap = new Map(monthlySummary.months.map((m) => [m.monthKey, m]));
  return [...budgets]
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
    .map((b) => {
      const actual = actualMap.get(b.periodKey);
      const actualRevenueIdr = actual?.revenueIdr ?? 0;
      const actualCogsIdr = actual?.cogsIdr ?? 0;
      const actualOpexIdr = actual?.operatingExpensesIdr ?? 0;
      const actualNetIncomeIdr = actual?.netIncomeIdr ?? 0;
      const targetNetIncomeIdr = b.targetRevenueIdr - b.maxCogsIdr - b.maxOpexIdr;
      const revenueAttainmentPercent =
        b.targetRevenueIdr > 0 ? (actualRevenueIdr / b.targetRevenueIdr) * 100 : 0;

      return {
        periodKey: b.periodKey,
        monthLabel: formatMonthKeyLabel(b.periodKey, lang),
        targetRevenueIdr: b.targetRevenueIdr,
        actualRevenueIdr,
        revenueAttainmentPercent,
        maxCogsIdr: b.maxCogsIdr,
        actualCogsIdr,
        cogsVarianceIdr: b.maxCogsIdr - actualCogsIdr,
        maxOpexIdr: b.maxOpexIdr,
        actualOpexIdr,
        opexVarianceIdr: b.maxOpexIdr - actualOpexIdr,
        targetNetIncomeIdr,
        actualNetIncomeIdr,
        netIncomeVarianceIdr: actualNetIncomeIdr - targetNetIncomeIdr,
        notes: b.notes,
      };
    });
}

// ============================================================================
// SAP BUSINESS ONE AUTOMATED ACCOUNTING & POSTING PERIODS (TAHAP 2)
// ============================================================================

export function canTransitionPostingPeriodStatus(
  from: PostingPeriodStatus,
  to: PostingPeriodStatus
): boolean {
  if (from === 'Closed') return to === 'Closed';
  if (from === 'Locked') return to === 'Open' || to === 'Closed' || to === 'Locked';
  return to === 'Open' || to === 'Locked' || to === 'Closed';
}

export function validatePostingPeriodRange(params: {
  periodCode: string;
  startDate: string;
  endDate: string;
  existingPeriods: AccountingPeriod[];
  excludeId?: string;
}): SapValidationResult {
  const { periodCode, startDate, endDate, existingPeriods, excludeId } = params;
  const errors: string[] = [];
  const code = periodCode.trim();

  if (!code || code.length < 4) {
    errors.push('Kode periode wajib diisi (contoh: 2026-12).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    errors.push('Format tanggal mulai dan tanggal akhir periode harus YYYY-MM-DD.');
  } else if (startDate > endDate) {
    errors.push('Tanggal mulai periode tidak boleh melebihi tanggal akhir.');
  }

  for (const p of existingPeriods) {
    if (excludeId && p.id === excludeId) continue;
    if (p.periodCode.toLowerCase() === code.toLowerCase()) {
      errors.push(`Kode periode ${code} sudah terdaftar.`);
      break;
    }
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
      /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
      p.startDate <= endDate &&
      p.endDate >= startDate
    ) {
      errors.push(
        `Rentang tanggal ${startDate} s/d ${endDate} bertabrakan dengan periode ${p.periodCode} (${p.startDate} s/d ${p.endDate}).`
      );
      break;
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface ResolvedGlAccountSet {
  inventory: { accountId: string; accountCode: string; accountName: string };
  grni: { accountId: string; accountCode: string; accountName: string };
  cogs: { accountId: string; accountCode: string; accountName: string };
  revenue: { accountId: string; accountCode: string; accountName: string };
  ar: { accountId: string; accountCode: string; accountName: string };
  ap: { accountId: string; accountCode: string; accountName: string };
  ppnMasukan: { accountId: string; accountCode: string; accountName: string };
  ppnKeluaran: { accountId: string; accountCode: string; accountName: string };
  realizedFxGain: { accountId: string; accountCode: string; accountName: string };
  realizedFxLoss: { accountId: string; accountCode: string; accountName: string };
  unrealizedFxGain: { accountId: string; accountCode: string; accountName: string };
  unrealizedFxLoss: { accountId: string; accountCode: string; accountName: string };
  expenseFallback: { accountId: string; accountCode: string; accountName: string };
}

function pickCoaEntry(
  accounts: ChartAccount[],
  preferredId: string | null | undefined,
  fallbackCodes: string[],
  defaultId: string,
  defaultName: string
): { accountId: string; accountCode: string; accountName: string } {
  if (preferredId) {
    const found = accounts.find((a) => a.id === preferredId);
    if (found) {
      return { accountId: found.id, accountCode: found.code, accountName: found.name };
    }
  }
  for (const code of fallbackCodes) {
    const byCode = accounts.find((a) => a.code === code);
    if (byCode) {
      return { accountId: byCode.id, accountCode: byCode.code, accountName: byCode.name };
    }
  }
  return {
    accountId: defaultId,
    accountCode: fallbackCodes[0] || '-',
    accountName: defaultName,
  };
}

export function resolveGlAccountMapping(
  accounts: ChartAccount[],
  determination?: GlAccountDetermination | null
): ResolvedGlAccountSet {
  return {
    inventory: pickCoaEntry(accounts, determination?.inventoryAccountId, ['1301'], 'coa_1301', 'Persediaan Barang Dagang'),
    grni: pickCoaEntry(accounts, determination?.grniAccountId, ['2102', '2101'], 'coa_2102', 'Hutang Penerimaan Belum Ditagih (GRNI)'),
    cogs: pickCoaEntry(accounts, determination?.cogsAccountId, ['5101'], 'coa_5101', 'Harga Pokok Penjualan (HPP)'),
    revenue: pickCoaEntry(accounts, determination?.revenueAccountId, ['4101'], 'coa_4101', 'Penjualan Barang Dagang'),
    ar: pickCoaEntry(accounts, determination?.arAccountId, ['1201'], 'coa_1201', 'Piutang Usaha (AR)'),
    ap: pickCoaEntry(accounts, determination?.apAccountId, ['2101'], 'coa_2101', 'Hutang Usaha (AP)'),
    ppnMasukan: pickCoaEntry(accounts, determination?.ppnMasukanAccountId, ['1401'], 'coa_1401', 'PPN Masukan'),
    ppnKeluaran: pickCoaEntry(accounts, determination?.ppnKeluaranAccountId, ['2201'], 'coa_2201', 'PPN Keluaran'),
    realizedFxGain: pickCoaEntry(accounts, determination?.realizedFxGainAccountId, ['7101'], 'coa_7101', 'Laba Selisih Kurs Terealisasi'),
    realizedFxLoss: pickCoaEntry(accounts, determination?.realizedFxLossAccountId, ['7201', '6104'], 'coa_7201', 'Rugi Selisih Kurs Terealisasi'),
    unrealizedFxGain: pickCoaEntry(accounts, determination?.unrealizedFxGainAccountId, ['7102', '7101'], 'coa_7102', 'Selisih Kurs Belum Terealisasi'),
    unrealizedFxLoss: pickCoaEntry(accounts, determination?.unrealizedFxLossAccountId, ['7201', '6104'], 'coa_7201', 'Rugi Selisih Kurs Terealisasi'),
    expenseFallback: pickCoaEntry(accounts, null, ['6104', '5101'], 'coa_6104', 'Beban Operasional & Bank'),
  };
}

export function buildAutoJournalPreviewForGrpo(params: {
  grpo: GoodsReceipt;
  poNumber?: string;
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { grpo, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const fx = grpo.currency === 'IDR' ? 1 : Math.max(1, Number(grpo.exchangeRate) || 16250);
  const inventoryIdr = Math.round(
    (grpo.items || [])
      .filter((it) => !it.isService)
      .reduce((s, it) => s + (Number(it.receivedQty) || 0) * (Number(it.unitPrice) || 0) * fx, 0) * 100
  ) / 100;

  if (inventoryIdr <= 0) return [];
  return [
    {
      ...gl.inventory,
      debitIdr: inventoryIdr,
      creditIdr: 0,
      memo: `Masuk Persediaan GRPO ${grpo.grpoNumber}`,
    },
    {
      ...gl.grni,
      debitIdr: 0,
      creditIdr: inventoryIdr,
      memo: `Akrual GRNI menunggu A/P Invoice (${params.poNumber || grpo.purchaseOrderNumber})`,
    },
  ];
}

export function buildAutoJournalPreviewForApInvoice(params: {
  apInvoice: ApInvoice;
  goodsReceipts: GoodsReceipt[];
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { apInvoice, goodsReceipts, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const invFx = apInvoice.currency === 'IDR' ? 1 : Math.max(1, Number(apInvoice.exchangeRate) || 16250);

  const grByItemId = new Map<string, { gr: GoodsReceipt; itemUnitPrice: number }>();
  for (const gr of goodsReceipts) {
    for (const gi of gr.items || []) {
      grByItemId.set(gi.id, { gr, itemUnitPrice: Number(gi.unitPrice) || 0 });
    }
  }

  let grniClearIdr = 0;
  let serviceExpIdr = 0;
  for (const line of apInvoice.items || []) {
    const qty = Number(line.qty) || 0;
    const matched = grByItemId.get(line.goodsReceiptItemId);
    const grFx =
      matched && matched.gr.currency !== 'IDR'
        ? Math.max(1, Number(matched.gr.exchangeRate) || invFx)
        : matched?.gr.currency === 'IDR'
          ? 1
          : invFx;
    if (line.isService) {
      serviceExpIdr += Math.round(qty * (Number(line.unitPrice) || 0) * invFx * 100) / 100;
    } else {
      const unitPrice = matched ? matched.itemUnitPrice : Number(line.unitPrice) || 0;
      grniClearIdr += Math.round(qty * unitPrice * grFx * 100) / 100;
    }
  }

  const ppnIdr = Math.round((Number(apInvoice.taxAmount) || 0) * invFx * 100) / 100;
  const apTotalIdr = Math.round((Number(apInvoice.totalAmount) || 0) * invFx * 100) / 100;
  if (apTotalIdr <= 0) return [];

  const lines: JournalLine[] = [];
  if (grniClearIdr > 0) {
    lines.push({
      ...gl.grni,
      debitIdr: grniClearIdr,
      creditIdr: 0,
      memo: `Clearing GRNI oleh ${apInvoice.invoiceNumber}`,
    });
  }
  if (serviceExpIdr > 0) {
    lines.push({
      ...gl.expenseFallback,
      debitIdr: serviceExpIdr,
      creditIdr: 0,
      memo: `Biaya jasa ${apInvoice.invoiceNumber}`,
    });
  }
  if (ppnIdr > 0) {
    lines.push({
      ...gl.ppnMasukan,
      debitIdr: ppnIdr,
      creditIdr: 0,
      memo: `PPN Masukan ${apInvoice.invoiceNumber}`,
    });
  }

  const fxDiffIdr = Math.round((apTotalIdr - (grniClearIdr + serviceExpIdr + ppnIdr)) * 100) / 100;
  if (Math.abs(fxDiffIdr) > 0.05) {
    if (fxDiffIdr > 0) {
      lines.push({
        ...gl.realizedFxLoss,
        debitIdr: fxDiffIdr,
        creditIdr: 0,
        memo: `Selisih kurs GRPO vs A/P ${apInvoice.invoiceNumber}`,
      });
    } else {
      lines.push({
        ...gl.realizedFxGain,
        debitIdr: 0,
        creditIdr: Math.abs(fxDiffIdr),
        memo: `Laba selisih kurs GRPO vs A/P ${apInvoice.invoiceNumber}`,
      });
    }
  }

  lines.push({
    ...gl.ap,
    debitIdr: 0,
    creditIdr: apTotalIdr,
    memo: `Hutang Usaha ${apInvoice.supplierName}`,
  });

  return lines;
}

export function buildAutoJournalPreviewForDo(params: {
  deliveryOrder: DeliveryOrder;
  products: Product[];
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { deliveryOrder, products, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const productById = new Map(products.map((p) => [p.id, p]));

  const cogsIdr = Math.round(
    (deliveryOrder.items || [])
      .filter((it) => !it.isService && Boolean(it.productId))
      .reduce((sum, it) => {
        if (it.cogsLocked && (Number(it.totalCogsIdr) || 0) > 0) {
          return sum + Number(it.totalCogsIdr);
        }
        const prod = it.productId ? productById.get(it.productId) : undefined;
        const unitCost =
          prod && (Number(prod.movingAvgCostIdr) || 0) > 0
            ? Number(prod.movingAvgCostIdr)
            : prod && prod.buyPrice > 0
              ? prod.buyPrice
              : Number(it.unitPrice) || 0;
        return sum + (Number(it.deliveredQty) || 0) * unitCost;
      }, 0) * 100
  ) / 100;

  if (cogsIdr <= 0) return [];
  return [
    {
      ...gl.cogs,
      debitIdr: cogsIdr,
      creditIdr: 0,
      memo: `HPP Pengiriman ${deliveryOrder.doNumber}`,
    },
    {
      ...gl.inventory,
      debitIdr: 0,
      creditIdr: cogsIdr,
      memo: `Pengurangan Persediaan DO ${deliveryOrder.doNumber}`,
    },
  ];
}

export function buildAutoJournalPreviewForArInvoice(params: {
  arInvoice: ArInvoice;
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { arInvoice, chartOfAccounts, determination } = params;
  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const fx = arInvoice.currency === 'IDR' ? 1 : Math.max(1, Number(arInvoice.exchangeRate) || 16250);
  const arTotalIdr = Math.round((Number(arInvoice.totalAmount) || 0) * fx * 100) / 100;
  const ppnIdr = Math.round((Number(arInvoice.taxAmount) || 0) * fx * 100) / 100;
  const revIdr = Math.max(0, Math.round((arTotalIdr - ppnIdr) * 100) / 100);

  if (arTotalIdr <= 0) return [];
  const lines: JournalLine[] = [
    {
      ...gl.ar,
      debitIdr: arTotalIdr,
      creditIdr: 0,
      memo: `Piutang Usaha ${arInvoice.customerName}`,
    },
  ];
  if (revIdr > 0) {
    lines.push({
      ...gl.revenue,
      debitIdr: 0,
      creditIdr: revIdr,
      memo: `Pendapatan Penjualan ${arInvoice.invoiceNumber}`,
    });
  }
  if (ppnIdr > 0) {
    lines.push({
      ...gl.ppnKeluaran,
      debitIdr: 0,
      creditIdr: ppnIdr,
      memo: `PPN Keluaran ${arInvoice.invoiceNumber}`,
    });
  }
  return lines;
}

export function buildAutoJournalPreviewForLandedCost(params: {
  landedCost: LandedCost;
  inventoryCapitalizedIdr?: number;
  cogsAdjustedIdr?: number;
  chartOfAccounts: ChartAccount[];
  determination?: GlAccountDetermination | null;
}): JournalLine[] {
  const { landedCost, chartOfAccounts, determination } = params;
  const totalIdr = Math.round(Math.max(0, landedCost.totalLandedCostIdr) * 100) / 100;
  if (totalIdr <= 0) return [];

  const gl = resolveGlAccountMapping(chartOfAccounts, determination);
  const invPart =
    params.inventoryCapitalizedIdr !== undefined
      ? Math.min(totalIdr, Math.max(0, Math.round(params.inventoryCapitalizedIdr * 100) / 100))
      : totalIdr;
  const cogsPart = Math.max(0, Math.round((totalIdr - invPart) * 100) / 100);

  const creditAccount =
    landedCost.creditAccountType === 'CASH_BANK'
      ? pickCoaEntry(
          chartOfAccounts,
          determination?.defaultCashBankAccountId,
          ['1102', '1103', '1101'],
          'coa_1102',
          'Bank Mandiri Korporat'
        )
      : landedCost.creditAccountType === 'GRNI'
        ? gl.grni
        : gl.ap;

  const lines: JournalLine[] = [];
  if (invPart > 0) {
    lines.push({
      ...gl.inventory,
      debitIdr: invPart,
      creditIdr: 0,
      memo: `Kapitalisasi Landed Cost ${landedCost.landedCostNumber} ke Persediaan`,
    });
  }
  if (cogsPart > 0) {
    lines.push({
      ...gl.cogs,
      debitIdr: cogsPart,
      creditIdr: 0,
      memo: `Penyesuaian HPP porsi stok terjual (${landedCost.landedCostNumber})`,
    });
  }
  lines.push({
    ...creditAccount,
    debitIdr: 0,
    creditIdr: totalIdr,
    memo: `Biaya Landed Cost ${landedCost.vendorName || 'Forwarder / Bea Cukai'} (${landedCost.goodsReceiptNumber})`,
  });

  return lines;
}
