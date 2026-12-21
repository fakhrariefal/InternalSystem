export type DeckSlideId =
  | 'cover'
  | 'financials'
  | 'growth'
  | 'balance_liquidity'
  | 'commercial'
  | 'operations'
  | 'governance'
  | 'closing';

export interface DeckSlideMeta {
  id: DeckSlideId;
  number: number;
  titleId: string;
  titleEn: string;
  subtitleId: string;
  subtitleEn: string;
}

export const EXECUTIVE_DECK_SLIDES: DeckSlideMeta[] = [
  {
    id: 'cover',
    number: 1,
    titleId: 'Pembuka',
    titleEn: 'Cover',
    subtitleId: 'Laporan Kinerja Eksekutif & Pemegang Saham',
    subtitleEn: 'Executive & Shareholder Briefing',
  },
  {
    id: 'financials',
    number: 2,
    titleId: 'Sorotan Keuangan',
    titleEn: 'Financial Highlights',
    subtitleId: 'Ringkasan profitabilitas & posisi kas periode berjalan',
    subtitleEn: 'Profitability & cash snapshot for the active period',
  },
  {
    id: 'growth',
    number: 3,
    titleId: 'Tren & Profitabilitas',
    titleEn: 'Growth & Margin',
    subtitleId: 'Performa bulanan pendapatan, margin, serta volume order',
    subtitleEn: 'Monthly revenue, margin, and order volume trajectory',
  },
  {
    id: 'balance_liquidity',
    number: 4,
    titleId: 'Neraca & Likuiditas',
    titleEn: 'Balance & Liquidity',
    subtitleId: 'Struktur aset, liabilitas, ekuitas & modal kerja bersih',
    subtitleEn: 'Assets, liabilities, equity & net working capital strength',
  },
  {
    id: 'commercial',
    number: 5,
    titleId: 'Pipeline & Pelanggan',
    titleEn: 'Pipeline & Top Accounts',
    subtitleId: 'Prospek CRM aktif, pelanggan utama & nilai stok per kategori',
    subtitleEn: 'Active CRM pipeline, top customers & stock value by category',
  },
  {
    id: 'operations',
    number: 6,
    titleId: 'Skala Operasional',
    titleEn: 'Operations & Supply',
    subtitleId: 'Kapabilitas rantai pasok, aging AR/AP & top supplier',
    subtitleEn: 'Supply chain footprint, AR/AP aging & key suppliers',
  },
  {
    id: 'governance',
    number: 7,
    titleId: 'Risiko & Fokus Aksi',
    titleEn: 'Governance & Watchlist',
    subtitleId: 'Indikator risiko utama & prioritas tindak lanjut manajemen',
    subtitleEn: 'Key risk indicators & prioritized management actions',
  },
  {
    id: 'closing',
    number: 8,
    titleId: 'Penutup & Diskusi',
    titleEn: 'Closing & Q&A',
    subtitleId: 'Kesimpulan eksekutif dan sesi tanya jawab pemegang saham',
    subtitleEn: 'Executive wrap-up and shareholder Q&A session',
  },
];

export interface DeckFinancialInputs {
  revenueIdr: number;
  grossProfitIdr: number;
  netIncomeIdr: number;
  cashAndBankIdr: number;
  totalArIdr: number;
  totalApIdr: number;
  totalStockValueIdr: number;
  totalAssetsIdr: number;
  totalLiabilitiesIdr: number;
  totalEquityIdr: number;
  topCustomerShares: Array<{ label: string; valueIdr: number }>;
  overdueInvoicesCount: number;
  overdueInvoicesTotalIdr: number;
  lowStockCount: number;
  outOfStockCount: number;
  pendingApprovalCount: number;
  dormantBuyerCount: number;
  crmOpenPipelineIdr: number;
  crmWinRatePct: number;
}

export interface DeckComputedRatios {
  grossMarginPct: number;
  netMarginPct: number;
  currentRatio: number | null;
  cashToApRatio: number | null;
  debtToEquityRatio: number | null;
  netWorkingCapitalIdr: number;
  top3ConcentrationPct: number;
}

export interface DeckInsightItem {
  tone: 'positive' | 'caution' | 'alert' | 'neutral';
  titleId: string;
  titleEn: string;
  detailId: string;
  detailEn: string;
}

export function formatCompactIdrDeck(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000_000).toFixed(2)} T`;
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)} M`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1)} Jt`;
  if (abs >= 1_000) return `${sign}Rp ${(abs / 1_000).toFixed(0)} Rb`;
  return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
}

export function computeDeckRatios(input: DeckFinancialInputs): DeckComputedRatios {
  const grossMarginPct =
    input.revenueIdr > 0 ? (input.grossProfitIdr / input.revenueIdr) * 100 : 0;
  const netMarginPct =
    input.revenueIdr > 0 ? (input.netIncomeIdr / input.revenueIdr) * 100 : 0;

  const currentAssets = input.cashAndBankIdr + input.totalArIdr + input.totalStockValueIdr;
  const currentRatio = input.totalApIdr > 0 ? currentAssets / input.totalApIdr : null;
  const cashToApRatio = input.totalApIdr > 0 ? input.cashAndBankIdr / input.totalApIdr : null;
  const debtToEquityRatio =
    input.totalEquityIdr > 0 ? input.totalLiabilitiesIdr / input.totalEquityIdr : null;
  const netWorkingCapitalIdr = currentAssets - input.totalApIdr;

  const totalRanked = input.topCustomerShares.reduce((s, c) => s + Math.max(0, c.valueIdr), 0);
  const top3Value = input.topCustomerShares
    .slice(0, 3)
    .reduce((s, c) => s + Math.max(0, c.valueIdr), 0);
  const top3ConcentrationPct = totalRanked > 0 ? (top3Value / totalRanked) * 100 : 0;

  return {
    grossMarginPct,
    netMarginPct,
    currentRatio,
    cashToApRatio,
    debtToEquityRatio,
    netWorkingCapitalIdr,
    top3ConcentrationPct,
  };
}

export function buildDeckExecutiveTakeaways(
  input: DeckFinancialInputs,
  ratios: DeckComputedRatios
): DeckInsightItem[] {
  const items: DeckInsightItem[] = [];

  if (input.revenueIdr > 0) {
    items.push({
      tone: ratios.netMarginPct >= 8 ? 'positive' : ratios.netMarginPct >= 0 ? 'caution' : 'alert',
      titleId: ratios.netMarginPct >= 0 ? 'Profitabilitas Terjaga' : 'Tekanan Margin Bersih',
      titleEn: ratios.netMarginPct >= 0 ? 'Positive Profitability' : 'Net Margin Pressure',
      detailId: `Margin kotor ${ratios.grossMarginPct.toFixed(1)}% dengan margin bersih ${ratios.netMarginPct.toFixed(1)}% dari omzet ${formatCompactIdrDeck(input.revenueIdr)}.`,
      detailEn: `Gross margin stands at ${ratios.grossMarginPct.toFixed(1)}% and net margin at ${ratios.netMarginPct.toFixed(1)}% on ${formatCompactIdrDeck(input.revenueIdr)} revenue.`,
    });
  } else {
    items.push({
      tone: 'neutral',
      titleId: 'Belum Ada Transaksi Pendapatan',
      titleEn: 'No Recorded Revenue Yet',
      detailId: 'Pilih rentang waktu lebih panjang atau catat jurnal penjualan untuk melihat tren laba.',
      detailEn: 'Widen the reporting period or post sales journals to inspect profit trends.',
    });
  }

  if (ratios.cashToApRatio !== null) {
    items.push({
      tone:
        ratios.cashToApRatio >= 1.5
          ? 'positive'
          : ratios.cashToApRatio >= 1.0
          ? 'caution'
          : 'alert',
      titleId: ratios.cashToApRatio >= 1.0 ? 'Likuiditas Kas Kuat' : 'Kas di Bawah Hutang Aktif',
      titleEn: ratios.cashToApRatio >= 1.0 ? 'Healthy Cash Coverage' : 'Tight Cash Coverage',
      detailId: `Kas & bank ${formatCompactIdrDeck(input.cashAndBankIdr)} menutup ${ratios.cashToApRatio.toFixed(1)}× hutang usaha aktif (${formatCompactIdrDeck(input.totalApIdr)}).`,
      detailEn: `Cash & bank (${formatCompactIdrDeck(input.cashAndBankIdr)}) covers ${ratios.cashToApRatio.toFixed(1)}× active payables (${formatCompactIdrDeck(input.totalApIdr)}).`,
    });
  } else {
    items.push({
      tone: input.cashAndBankIdr > 0 ? 'positive' : 'neutral',
      titleId: 'Posisi Kas Bersih',
      titleEn: 'Net Cash Position',
      detailId: `Saldo kas & bank ${formatCompactIdrDeck(input.cashAndBankIdr)} tanpa hutang usaha terbuka.`,
      detailEn: `Cash & bank stands at ${formatCompactIdrDeck(input.cashAndBankIdr)} with no open payables.`,
    });
  }

  if (input.crmOpenPipelineIdr > 0) {
    items.push({
      tone: 'positive',
      titleId: 'Mesin Pertumbuhan CRM Aktif',
      titleEn: 'Active CRM Growth Engine',
      detailId: `Pipeline terbuka ${formatCompactIdrDeck(input.crmOpenPipelineIdr)} dengan win rate ${input.crmWinRatePct.toFixed(1)}% siap mendorong pendapatan berikutnya.`,
      detailEn: `${formatCompactIdrDeck(input.crmOpenPipelineIdr)} open pipeline at ${input.crmWinRatePct.toFixed(1)}% win rate supports upcoming revenue.`,
    });
  } else {
    items.push({
      tone: ratios.netWorkingCapitalIdr >= 0 ? 'positive' : 'alert',
      titleId: 'Ketahanan Modal Kerja',
      titleEn: 'Working Capital Resilience',
      detailId: `Modal kerja bersih berada di posisi ${formatCompactIdrDeck(ratios.netWorkingCapitalIdr)} untuk mendukung operasional.`,
      detailEn: `Net working capital stands at ${formatCompactIdrDeck(ratios.netWorkingCapitalIdr)} supporting operations.`,
    });
  }

  return items;
}

export function buildDeckActionPriorities(input: DeckFinancialInputs): DeckInsightItem[] {
  const actions: DeckInsightItem[] = [];

  if (input.overdueInvoicesCount > 0) {
    actions.push({
      tone: 'alert',
      titleId: `Selesaikan ${input.overdueInvoicesCount} Faktur Jatuh Tempo`,
      titleEn: `Resolve ${input.overdueInvoicesCount} Overdue Invoices`,
      detailId: `Total ${formatCompactIdrDeck(input.overdueInvoicesTotalIdr)} perlu penagihan/pembayaran terjadwal agar arus kas tetap sehat.`,
      detailEn: `${formatCompactIdrDeck(input.overdueInvoicesTotalIdr)} requires scheduled collection/settlement to protect cash flow.`,
    });
  }

  if (input.outOfStockCount > 0 || input.lowStockCount > 0) {
    actions.push({
      tone: input.outOfStockCount > 0 ? 'alert' : 'caution',
      titleId: `Amankan ${input.lowStockCount} SKU Stok Kritis`,
      titleEn: `Replenish ${input.lowStockCount} Low-Stock SKUs`,
      detailId:
        input.outOfStockCount > 0
          ? `${input.outOfStockCount} SKU habis total — segera lakukan pengadaan via MRP Wizard.`
          : 'Jadwalkan pemesanan ulang sebelum mengganggu pemenuhan Sales Order.',
      detailEn:
        input.outOfStockCount > 0
          ? `${input.outOfStockCount} SKUs are out of stock — trigger replenishment via MRP Wizard.`
          : 'Schedule reorders early to protect Sales Order fulfillment.',
    });
  }

  if (input.dormantBuyerCount > 0) {
    actions.push({
      tone: 'caution',
      titleId: `Reaktivasi ${input.dormantBuyerCount} Pelanggan Tidak Aktif`,
      titleEn: `Re-engage ${input.dormantBuyerCount} Dormant Buyers`,
      detailId: 'Hubungi pelanggan yang belum memesan > 45 hari lewat panel Customer 360° CRM.',
      detailEn: 'Follow up accounts inactive for > 45 days via CRM Customer 360°.',
    });
  }

  if (input.pendingApprovalCount > 0) {
    actions.push({
      tone: 'caution',
      titleId: `Tinjau ${input.pendingApprovalCount} Antrian Approval`,
      titleEn: `Clear ${input.pendingApprovalCount} Pending Approvals`,
      detailId: 'Percepat persetujuan PO/dokumen agar rantai pasok tidak tertahan.',
      detailEn: 'Expedite PO/document approvals to keep supply chain execution moving.',
    });
  }

  if (actions.length === 0) {
    actions.push({
      tone: 'positive',
      titleId: 'Operasional Berjalan Sehat',
      titleEn: 'Healthy Operational Standing',
      detailId: 'Tidak ada faktur lewat jatuh tempo, stok kritis, atau approval tertunda yang mendesak.',
      detailEn: 'No overdue invoices, critical stockouts, or urgent approval bottlenecks detected.',
    });
  }

  return actions.slice(0, 3);
}
