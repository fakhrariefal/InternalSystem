import type {
  BankStatementLine,
  FixedAssetRecord,
  WithholdingTaxRecord,
  WithholdingTaxType,
} from '../../../models/enterpriseProTypes';
import type { AccountingInvoice, Customer, Supplier } from '../../../models/types';

export const WHT_RATE_META: Record<
  WithholdingTaxType,
  { labelId: string; baseRatePct: number; nonNpwpMultiplier: number }
> = {
  PPH23: { labelId: 'PPh 23 — Jasa / Freight / Instalasi', baseRatePct: 2, nonNpwpMultiplier: 2 },
  PPH4_2_SEWA: { labelId: 'PPh 4(2) — Sewa Tanah/Bangunan', baseRatePct: 10, nonNpwpMultiplier: 1 },
  PPH4_2_KONSTRUKSI: { labelId: 'PPh 4(2) — Jasa Konstruksi', baseRatePct: 2, nonNpwpMultiplier: 1 },
  PPH21_JASA: { labelId: 'PPh 21 — Tenaga Ahli / Perorangan', baseRatePct: 2.5, nonNpwpMultiplier: 1.2 },
};

export function formatNsfpNumber(prefix: string, seq: number): string {
  const cleanPrefix = prefix.trim().endsWith('.') ? prefix.trim() : `${prefix.trim()}.`;
  const padded = String(Math.max(0, Math.floor(seq))).padStart(8, '0');
  return `${cleanPrefix}${padded}`;
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (str.includes(',') || str.includes('"') || str.includes(';')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function normalizeNpwpDigits(npwp?: string): string {
  const digits = String(npwp || '').replace(/\D/g, '');
  return digits.padEnd(15, '0').slice(0, 15);
}

/**
 * Generates DJP e-Faktur Pajak Keluaran CSV (FK + OF rows).
 */
export function buildEfakturKeluaranCsv(params: {
  invoices: AccountingInvoice[];
  customers: Customer[];
  nsfpMap: Record<string, string>;
  taxRatePercent: number;
  exchangeRateUsdIdr: number;
}): { csv: string; rowCount: number; totalDppIdr: number; totalPpnIdr: number } {
  const { invoices, customers, nsfpMap, taxRatePercent, exchangeRateUsdIdr } = params;
  const custById = new Map(customers.map((c) => [c.id, c]));
  const arInvoices = invoices.filter(
    (inv) => inv.ledgerType === 'AR' && inv.totalAmount > 0
  );

  const lines: string[] = [
    'FK,KD_JENIS_TRANSAKSI,FG_PENGGANTI,NOMOR_FAKTUR,MASA_PAJAK,TAHUN_PAJAK,TANGGAL_FAKTUR,NPWP,NAMA,ALAMAT_LENGKAP,JUMLAH_DPP,JUMLAH_PPN,JUMLAH_PPNBM,ID_KETERANGAN_TAMBAHAN,FG_UANG_MUKA,UANG_MUKA_DPP,UANG_MUKA_PPN,UANG_MUKA_PPNBM,REFERENSI',
    'OF,KODE_OBJEK,NAMA,HARGA_SATUAN,JUMLAH_BARANG,HARGA_TOTAL,DISKON,DPP,PPN,TARIF_PPNBM,PPNBM',
  ];

  let totalDppIdr = 0;
  let totalPpnIdr = 0;
  const divisor = 1 + (taxRatePercent > 0 ? taxRatePercent / 100 : 0.11);

  for (const inv of arInvoices) {
    const cust = custById.get(inv.counterpartyId);
    const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
    const totalIdr = Math.round(inv.totalAmount * fx);
    const dpp = Math.round(totalIdr / divisor);
    const ppn = Math.max(0, totalIdr - dpp);
    totalDppIdr += dpp;
    totalPpnIdr += ppn;

    const issueDate = (inv.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const [yyyy, mm, dd] = issueDate.split('-');
    const dateFormatted = dd && mm && yyyy ? `${dd}/${mm}/${yyyy}` : issueDate;
    const nsfpDigits = (nsfpMap[inv.id] || inv.taxInvoiceNumber || '').replace(/\D/g, '').slice(0, 13);

    lines.push(
      [
        'FK',
        '01',
        '0',
        nsfpDigits || '0000000000000',
        Number(mm) || 1,
        Number(yyyy) || 2026,
        dateFormatted,
        normalizeNpwpDigits(cust?.npwp),
        inv.counterpartyName,
        cust?.billingAddress || cust?.address || '-',
        dpp,
        ppn,
        0,
        '',
        0,
        0,
        0,
        0,
        inv.invoiceNumber,
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    lines.push(
      [
        'OF',
        inv.referenceOrderNumber || inv.invoiceNumber,
        `Penjualan sesuai ${inv.referenceOrderNumber || inv.invoiceNumber}`,
        dpp,
        1,
        dpp,
        0,
        dpp,
        ppn,
        0,
        0,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return {
    csv: lines.join('\n'),
    rowCount: arInvoices.length,
    totalDppIdr,
    totalPpnIdr,
  };
}

/**
 * Generates DJP e-Faktur Pajak Masukan CSV (FM rows).
 */
export function buildEfakturMasukanCsv(params: {
  invoices: AccountingInvoice[];
  suppliers: Supplier[];
  taxRatePercent: number;
  exchangeRateUsdIdr: number;
}): { csv: string; rowCount: number; totalDppIdr: number; totalPpnIdr: number } {
  const { invoices, suppliers, taxRatePercent, exchangeRateUsdIdr } = params;
  const supById = new Map(suppliers.map((s) => [s.id, s]));
  const apInvoices = invoices.filter(
    (inv) => inv.ledgerType === 'AP' && inv.totalAmount > 0
  );

  const lines: string[] = [
    'FM,KD_JENIS_TRANSAKSI,FG_PENGGANTI,NOMOR_FAKTUR,MASA_PAJAK,TAHUN_PAJAK,TANGGAL_FAKTUR,NPWP,NAMA,ALAMAT_LENGKAP,JUMLAH_DPP,JUMLAH_PPN,JUMLAH_PPNBM,IS_CREDITABLE',
  ];
  const divisor = 1 + (taxRatePercent > 0 ? taxRatePercent / 100 : 0.11);
  let totalDppIdr = 0;
  let totalPpnIdr = 0;

  for (const inv of apInvoices) {
    const sup = supById.get(inv.counterpartyId);
    const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
    const totalIdr = Math.round(inv.totalAmount * fx);
    const dpp = Math.round(totalIdr / divisor);
    const ppn = Math.max(0, totalIdr - dpp);
    totalDppIdr += dpp;
    totalPpnIdr += ppn;

    const issueDate = (inv.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const [yyyy, mm, dd] = issueDate.split('-');
    const dateFormatted = dd && mm && yyyy ? `${dd}/${mm}/${yyyy}` : issueDate;
    const nsfpDigits = (inv.taxInvoiceNumber || '').replace(/\D/g, '').slice(0, 13);

    lines.push(
      [
        'FM',
        '01',
        '0',
        nsfpDigits || '0000000000000',
        Number(mm) || 1,
        Number(yyyy) || 2026,
        dateFormatted,
        normalizeNpwpDigits(sup?.npwp),
        inv.counterpartyName,
        sup?.address || '-',
        dpp,
        ppn,
        0,
        1,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return {
    csv: lines.join('\n'),
    rowCount: apInvoices.length,
    totalDppIdr,
    totalPpnIdr,
  };
}

export function calculateWithholdingTax(params: {
  taxType: WithholdingTaxType;
  taxBaseIdr: number;
  hasNpwp: boolean;
  customRatePct?: number;
}): { effectiveRatePct: number; taxAmountIdr: number; netPayableIdr: number } {
  const meta = WHT_RATE_META[params.taxType];
  const base = Math.max(0, Number(params.taxBaseIdr) || 0);
  const baseRate =
    typeof params.customRatePct === 'number' && params.customRatePct >= 0
      ? params.customRatePct
      : meta.baseRatePct;
  const effectiveRatePct = params.hasNpwp ? baseRate : baseRate * meta.nonNpwpMultiplier;
  const taxAmountIdr = Math.round((base * effectiveRatePct) / 100);
  return {
    effectiveRatePct: Number(effectiveRatePct.toFixed(2)),
    taxAmountIdr,
    netPayableIdr: Math.max(0, Math.round(base - taxAmountIdr)),
  };
}

export function buildEbupotCsv(records: WithholdingTaxRecord[]): string {
  const header =
    'NO_BUPOT,MASA_PAJAK,JENIS_PAJAK,NO_INVOICE,NAMA_REKANAN,NPWP,STATUS_NPWP,DPP_IDR,TARIF_PERSEN,PPH_DIPOTONG_IDR,NET_BAYAR_IDR,STATUS';
  const rows = records.map((r) =>
    [
      r.bupotNumber,
      r.taxPeriod,
      r.taxType,
      r.invoiceNumber,
      r.supplierName,
      normalizeNpwpDigits(r.supplierNpwp),
      r.hasNpwp ? 'NPWP' : 'NON-NPWP',
      r.taxBaseIdr,
      r.ratePercent,
      r.taxAmountIdr,
      r.netPayableIdr,
      r.status,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Parses bank statement CSV (generic auto-detect for BCA/Mandiri/BRI/BNI formats).
 */
export function parseBankStatementCsv(
  csvText: string,
  bankName: string
): Omit<BankStatementLine, 'id'>[] {
  const rawLines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const results: Omit<BankStatementLine, 'id'>[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    // skip header lines
    if (i === 0 && /tanggal|date|keterangan|description|nominal|amount/i.test(line)) {
      continue;
    }
    const cols = line
      .split(/[,;]/)
      .map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;

    const txDate = cols[0] || new Date().toISOString().slice(0, 10);
    const description = cols[1] || 'Mutasi Bank';
    const amountRaw = (cols[2] || '0').replace(/[^0-9.-]/g, '');
    const parsedAmt = Math.abs(Number(amountRaw) || 0);
    if (parsedAmt <= 0) continue;

    const typeToken = (cols[3] || '').toUpperCase();
    const isDebit =
      typeToken === 'DB' ||
      typeToken === 'D' ||
      typeToken === 'DEBIT' ||
      typeToken === 'OUT' ||
      (cols[2] || '').trim().startsWith('-');

    results.push({
      bankName: bankName.trim() || 'BCA',
      txDate,
      description,
      referenceNo: cols[4] || undefined,
      direction: isDebit ? 'DEBIT' : 'CREDIT',
      amountIdr: Math.round(parsedAmt),
      matchStatus: 'UNMATCHED',
    });
  }
  return results;
}

export function autoMatchBankStatements(
  lines: BankStatementLine[],
  invoices: AccountingInvoice[],
  exchangeRateUsdIdr: number
): BankStatementLine[] {
  const openInvoices = invoices.filter((inv) => inv.status !== 'PAID' && inv.balanceDue > 0);
  const usedIds = new Set(lines.filter((l) => l.matchStatus === 'MATCHED' && l.matchedInvoiceId).map((l) => l.matchedInvoiceId!));

  return lines.map((line) => {
    if (line.matchStatus === 'MATCHED' || line.matchStatus === 'IGNORED') return line;
    const expectedLedger = line.direction === 'CREDIT' ? 'AR' : 'AP';
    const descUpper = `${line.description} ${line.referenceNo || ''}`.toUpperCase();

    let best: { inv: AccountingInvoice; confidence: number } | null = null;
    for (const inv of openInvoices) {
      if (inv.ledgerType !== expectedLedger || usedIds.has(inv.id)) continue;
      const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
      const dueIdr = Math.round(inv.balanceDue * fx);
      let score = 0;

      if (inv.invoiceNumber && descUpper.includes(inv.invoiceNumber.toUpperCase())) {
        score += 65;
      }
      if (inv.counterpartyName && descUpper.includes(inv.counterpartyName.toUpperCase().slice(0, 12))) {
        score += 20;
      }
      const diff = Math.abs(dueIdr - line.amountIdr);
      if (diff <= 100) {
        score += 45;
      } else if (dueIdr > 0 && diff / dueIdr <= 0.025) {
        score += 25;
      }

      if (score >= 40 && (!best || score > best.confidence)) {
        best = { inv, confidence: Math.min(100, score) };
      }
    }

    if (best) {
      return {
        ...line,
        matchedInvoiceId: best.inv.id,
        matchedInvoiceNumber: best.inv.invoiceNumber,
        matchStatus: 'AUTO_SUGGESTED',
        matchConfidence: best.confidence,
      };
    }

    return {
      ...line,
      matchedInvoiceId: undefined,
      matchedInvoiceNumber: undefined,
      matchStatus: 'UNMATCHED',
      matchConfidence: 0,
    };
  });
}

export function computeMonthlyDepreciation(asset: FixedAssetRecord): number {
  if (asset.status !== 'ACTIVE' || asset.usefulLifeMonths <= 0) return 0;
  const depreciableBase = Math.max(0, asset.acquisitionCostIdr - asset.residualValueIdr);
  const remaining = Math.max(0, depreciableBase - asset.accumulatedDepreciationIdr);
  if (remaining <= 0) return 0;
  const monthly = Math.round(depreciableBase / asset.usefulLifeMonths);
  return Math.min(remaining, monthly);
}

export function computeNetBookValue(asset: FixedAssetRecord): number {
  return Math.max(asset.residualValueIdr, asset.acquisitionCostIdr - asset.accumulatedDepreciationIdr);
}

export interface FxRevaluationRow {
  invoiceId: string;
  invoiceNumber: string;
  ledgerType: 'AR' | 'AP';
  counterpartyName: string;
  balanceUsd: number;
  bookedRate: number;
  closingRate: number;
  bookedValueIdr: number;
  revaluedValueIdr: number;
  /** Positive = Gain, Negative = Loss */
  unrealizedGainLossIdr: number;
}

export function computeFxRevaluation(
  invoices: AccountingInvoice[],
  closingRate: number
): { rows: FxRevaluationRow[]; totalGainLossIdr: number } {
  const safeClosing = Math.max(1, Number(closingRate) || 1);
  const openUsd = invoices.filter(
    (inv) => inv.currency === 'USD' && inv.status !== 'PAID' && inv.balanceDue > 0
  );
  const rows: FxRevaluationRow[] = openUsd.map((inv) => {
    const bookedRate = Number(inv.exchangeRate) > 0 ? Number(inv.exchangeRate) : safeClosing;
    const bookedValueIdr = Math.round(inv.balanceDue * bookedRate);
    const revaluedValueIdr = Math.round(inv.balanceDue * safeClosing);
    const diff = revaluedValueIdr - bookedValueIdr;
    // AR: higher closing rate => gain (+diff). AP: higher closing rate => loss (-diff).
    const unrealizedGainLossIdr = inv.ledgerType === 'AR' ? diff : -diff;
    return {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      ledgerType: inv.ledgerType,
      counterpartyName: inv.counterpartyName,
      balanceUsd: inv.balanceDue,
      bookedRate,
      closingRate: safeClosing,
      bookedValueIdr,
      revaluedValueIdr,
      unrealizedGainLossIdr,
    };
  });

  return {
    rows,
    totalGainLossIdr: rows.reduce((sum, r) => sum + r.unrealizedGainLossIdr, 0),
  };
}
