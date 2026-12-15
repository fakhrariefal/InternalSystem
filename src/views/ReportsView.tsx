import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { usePrintDocument } from '../components/PrintableDocumentModal';
import { BulkActionBar, SelectCheckbox } from '../components/ui/BulkActions';
import { DensityToggleButton, TablePaginationBar } from '../components/ui/DataTableEnhancements';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  NativeSelect,
  StatusLabel,
} from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { useBulkSelection } from '../hooks/useBulkSelection';
import { useI18n } from '../lib/i18n';
import {
  computeBudgetVsActual,
  computeIncomeStatement,
  computeMonthlyPerformance,
  computeVatReconciliation,
  convertToIdr,
  formatCurrency,
  getAgingBucket,
  getEffectiveTaxRatePercent,
  getProductLeadTimeDays,
  getTotalProductStock,
  isCompanyPkp,
  isIndentNonStockProduct,
  isLowStockProduct,
} from '../models/erpLogic';
import {
  buildIncomeStatementPrintDoc,
  buildMonthlyPerformancePrintDoc,
  buildTableReportPrintDoc,
} from '../models/printDocumentModel';
import {
  resolveExecutivePeriodDateRange,
  type ExecutivePeriodPreset,
  type ExecutiveSummaryResult,
} from '../models/executiveSummary';
import { paginateItems } from '../models/erpUpgrades';
import {
  exportIncomeStatementPdf,
  exportMonthlyPerformancePdf,
  exportTableToCsv,
  exportTableToExcel,
  exportTableToPdf,
  exportVatReconciliationPdf,
} from '../services/exportService';
import { fetchExecutiveSummaryRpc } from '../services/supabaseService';
import { logger } from '../utils/logger';

type ReportKind =
  | 'valuation'
  | 'movement'
  | 'purchase'
  | 'sales'
  | 'aging'
  | 'income_statement'
  | 'monthly_performance'
  | 'vat_reconciliation'
  | 'budget_vs_actual';

export function ReportsView({ erp }: { erp: ErpController }) {
  const { state, currentUser } = erp;
  const { lang, tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
  const companyId = currentUser?.companyId || state.settings.id || '';
  const rate = state.settings.defaultExchangeRateUsdIdr;
  const companyIsPkp = isCompanyPkp(state.settings);
  const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
  const [activeReport, setActiveReport] = useState<ReportKind>('valuation');
  const [periodPreset, setPeriodPreset] = useState<ExecutivePeriodPreset>('all');
  const [vatMonth, setVatMonth] = useState<string>('ALL');
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [serverSummaryState, setServerSummaryState] = useState<{
    periodKey: string;
    data: ExecutiveSummaryResult;
  } | null>(null);

  const periodRange = useMemo(
    () => resolveExecutivePeriodDateRange(periodPreset),
    [periodPreset]
  );
  const summaryPeriodKey = `${companyId}::${periodRange.startDate || ''}::${periodRange.endDate || ''}`;

  useEffect(() => {
    setPage(1);
  }, [activeReport, periodPreset, vatMonth]);

  useEffect(() => {
    if (erp.authMode !== 'supabase' || !companyId) return;
    let cancelled = false;
    fetchExecutiveSummaryRpc({
      companyId,
      startDate: periodRange.startDate,
      endDate: periodRange.endDate,
    })
      .then((res) => {
        if (!cancelled && res) {
          setServerSummaryState({ periodKey: summaryPeriodKey, data: res });
        }
      })
      .catch((err) => {
        logger.warn('[ReportsView] Server executive summary RPC fallback to local compute', err);
      });
    return () => {
      cancelled = true;
    };
  }, [
    companyId,
    erp.authMode,
    periodRange.endDate,
    periodRange.startDate,
    state.invoices.length,
    state.journalEntries.length,
    state.products.length,
    state.purchaseOrders.length,
    state.salesOrders.length,
    summaryPeriodKey,
  ]);

  const serverSummary =
    erp.authMode === 'supabase' && serverSummaryState?.periodKey === summaryPeriodKey
      ? serverSummaryState.data
      : null;

  const localIncomeStatement = useMemo(
    () =>
      computeIncomeStatement(
        state.chartOfAccounts,
        state.journalEntries,
        periodRange.startDate ?? undefined,
        periodRange.endDate ?? undefined
      ),
    [periodRange.endDate, periodRange.startDate, state.chartOfAccounts, state.journalEntries]
  );
  const incomeStatement = serverSummary ? serverSummary.incomeStatement : localIncomeStatement;

  const localMonthlyPerformance = useMemo(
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
  const monthlyPerformance = useMemo(() => {
    const base =
      serverSummary && serverSummary.monthlyPerformance.months.length > 0
        ? serverSummary.monthlyPerformance
        : localMonthlyPerformance;
    if (!periodRange.startDate && !periodRange.endDate) return base;
    const startYm = (periodRange.startDate || '').slice(0, 7);
    const endYm = (periodRange.endDate || '9999-12').slice(0, 7);
    const filteredMonths = base.months.filter(
      (m) => (!startYm || m.monthKey >= startYm) && (!endYm || m.monthKey <= endYm)
    );
    return {
      months: filteredMonths,
      totalRevenueIdr: filteredMonths.reduce((s, m) => s + m.revenueIdr, 0),
      totalCogsIdr: filteredMonths.reduce((s, m) => s + m.cogsIdr, 0),
      totalGrossProfitIdr: filteredMonths.reduce((s, m) => s + m.grossProfitIdr, 0),
      totalOperatingExpensesIdr: filteredMonths.reduce((s, m) => s + m.operatingExpensesIdr, 0),
      totalNetIncomeIdr: filteredMonths.reduce((s, m) => s + m.netIncomeIdr, 0),
      totalPoIdr: filteredMonths.reduce((s, m) => s + m.poTotalIdr, 0),
      totalSoIdr: filteredMonths.reduce((s, m) => s + m.soTotalIdr, 0),
    };
  }, [localMonthlyPerformance, periodRange.endDate, periodRange.startDate, serverSummary]);

  const vatMonths = useMemo(() => {
    const set = new Set<string>();
    state.invoices.forEach((inv) => {
      const m = (inv.issueDate || inv.createdAt || '').slice(0, 7);
      if (m.length === 7) set.add(m);
    });
    state.goodsReturns.forEach((ret) => {
      const m = (ret.returnDate || '').slice(0, 7);
      if (m.length === 7) set.add(m);
    });
    return Array.from(set).sort().reverse();
  }, [state.goodsReturns, state.invoices]);

  const vatSummary = useMemo(
    () =>
      computeVatReconciliation(state.invoices, state.goodsReturns, rate, vatMonth, {
        isPkp: companyIsPkp,
        taxRatePercent: effectiveTaxRate,
        orders: [
          ...state.purchaseOrders.map((p) => ({
            id: p.id,
            number: p.poNumber,
            subtotal: p.subtotal,
            taxAmount: p.taxAmount,
          })),
          ...state.salesOrders.map((s) => ({
            id: s.id,
            number: s.soNumber,
            subtotal: s.subtotal,
            taxAmount: s.taxAmount,
          })),
        ],
      }),
    [
      companyIsPkp,
      effectiveTaxRate,
      rate,
      state.goodsReturns,
      state.invoices,
      state.purchaseOrders,
      state.salesOrders,
      vatMonth,
    ]
  );

  const budgetRows = useMemo(
    () => computeBudgetVsActual(state.budgets, monthlyPerformance, lang),
    [lang, monthlyPerformance, state.budgets]
  );

  const valuationRows = state.products
    .filter((p) => !p.isService)
    .map((p) => {
      const qty = getTotalProductStock(p);
      const unitIdr = convertToIdr(p.buyPrice, p.currency, rate);
      const totalVal = qty * unitIdr;
      const isIndent = isIndentNonStockProduct(p);
      const leadDays = getProductLeadTimeDays(p);
      const low = isLowStockProduct(p);
      return {
        SKU: p.sku,
        Produk: p.name,
        Kategori: p.categoryName || '-',
        Satuan: p.uomCode,
        KebijakanStok: isIndent ? 'Tidak Wajib Stok (Indent)' : 'Wajib Stok',
        LeadTimeHari: leadDays,
        StatusStok: isIndent
          ? `Indent · LT ${leadDays} hr`
          : low
            ? `Stok Kritis (Min ${p.minStock})`
            : 'Stok Aman',
        StatusTone: isIndent ? ('neutral' as const) : low ? ('warning' as const) : ('success' as const),
        TotalStok: qty,
        HargaBeliIDR: unitIdr,
        NilaiStokIDR: totalVal,
      };
    });

  const movementRows = state.stockMovements.map((m) => ({
    Nomor: m.movementNumber,
    Tipe: m.type,
    SKU: m.productSku || '-',
    Produk: m.productName || '-',
    Gudang: m.warehouseName || '-',
    Delta: m.quantityDelta,
    StokAkhir: m.afterQty,
    Tanggal: (m.createdAt || '').slice(0, 10),
  }));

  const purchaseRows = state.purchaseOrders.map((po) => ({
    NomorPO: po.poNumber,
    Supplier: po.supplierName || '-',
    Gudang: po.warehouseName || '-',
    MataUang: po.currency,
    Total: po.totalAmount,
    EkuivalenIDR: convertToIdr(po.totalAmount, po.currency, po.exchangeRate || rate),
    Status: po.status,
    Tanggal: (po.createdAt || '').slice(0, 10),
  }));

  const salesRows = state.salesOrders.map((so) => ({
    NomorSO: so.soNumber,
    Customer: so.customerName || '-',
    Gudang: so.warehouseName || '-',
    MataUang: so.currency,
    Total: so.totalAmount,
    Status: so.status,
    JatuhTempo: so.dueDate || '-',
  }));

  const agingRows = state.invoices
    .filter((i) => i.balanceDue > 0)
    .map((i) => ({
      Invoice: i.invoiceNumber,
      Tipe: i.ledgerType,
      Partner: i.counterpartyName || '-',
      JatuhTempo: i.dueDate,
      BucketUmur: getAgingBucket(i.dueDate),
      SisaTagihanIDR: convertToIdr(i.balanceDue, i.currency, i.exchangeRate || rate),
      Status: i.status,
    }));

  const incomeStatementRows = [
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
  ];

  const monthlyPerformanceRows = monthlyPerformance.months.map((m) => ({
    monthKey: m.monthKey,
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
  }));

  const activeRowIds = useMemo(() => {
    switch (activeReport) {
      case 'valuation':
        return valuationRows.map((r) => `val:${r.SKU}`);
      case 'movement':
        return movementRows.map((r) => `mov:${r.Nomor}`);
      case 'purchase':
        return purchaseRows.map((r) => `po:${r.NomorPO}`);
      case 'sales':
        return salesRows.map((r) => `so:${r.NomorSO}`);
      case 'aging':
        return agingRows.map((r) => `age:${r.Invoice}`);
      case 'vat_reconciliation':
        return vatSummary.details.map((d) => `vat:${d.id}`);
      case 'budget_vs_actual':
        return budgetRows.map((b) => `bdg:${b.periodKey}`);
      case 'monthly_performance':
        return monthlyPerformanceRows.map((m) => `mp:${m.monthKey}`);
      default:
        return [];
    }
  }, [
    activeReport,
    agingRows,
    budgetRows,
    monthlyPerformanceRows,
    movementRows,
    purchaseRows,
    salesRows,
    valuationRows,
    vatSummary.details,
  ]);

  const rowSelection = useBulkSelection(activeRowIds);

  const pagedReport = useMemo(() => {
    switch (activeReport) {
      case 'valuation':
        return paginateItems(valuationRows, page, pageSize);
      case 'movement':
        return paginateItems(movementRows, page, pageSize);
      case 'purchase':
        return paginateItems(purchaseRows, page, pageSize);
      case 'sales':
        return paginateItems(salesRows, page, pageSize);
      case 'aging':
        return paginateItems(agingRows, page, pageSize);
      case 'monthly_performance':
        return paginateItems(monthlyPerformance.months, page, pageSize);
      case 'vat_reconciliation':
        return paginateItems(vatSummary.details, page, pageSize);
      case 'budget_vs_actual':
        return paginateItems(budgetRows, page, pageSize);
      default:
        return null;
    }
  }, [
    activeReport,
    agingRows,
    budgetRows,
    monthlyPerformance.months,
    movementRows,
    page,
    pageSize,
    purchaseRows,
    salesRows,
    valuationRows,
    vatSummary.details,
  ]);

  const exportSelectedReportRows = (mode: 'csv' | 'excel') => {
    const sel = rowSelection.selectedIds;
    if (sel.size === 0) return;

    if (activeReport === 'valuation') {
      const picked = valuationRows.filter((r) => sel.has(`val:${r.SKU}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Stock_Valuation_Terpilih',
          ['SKU', 'Produk', 'Kategori', 'Satuan', 'Kebijakan Stok', 'Lead Time (Hari)', 'Status Stok', 'Total Stok', 'Harga Beli (IDR)', 'Nilai Stok (IDR)'],
          picked.map((r) => [r.SKU, r.Produk, r.Kategori, r.Satuan, r.KebijakanStok, r.LeadTimeHari, r.StatusStok, r.TotalStok, r.HargaBeliIDR, r.NilaiStokIDR])
        );
      } else {
        exportTableToExcel('Stock_Valuation_Terpilih', 'Stock Valuation', picked);
      }
      toast.success(`${picked.length} baris Stock Valuation diekspor.`);
      return;
    }
    if (activeReport === 'movement') {
      const picked = movementRows.filter((r) => sel.has(`mov:${r.Nomor}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Inventory_Movement_Terpilih',
          ['Nomor', 'Tipe', 'SKU', 'Produk', 'Gudang', 'Delta', 'Stok Akhir', 'Tanggal'],
          picked.map((r) => [r.Nomor, r.Tipe, r.SKU, r.Produk, r.Gudang, r.Delta, r.StokAkhir, r.Tanggal])
        );
      } else {
        exportTableToExcel('Inventory_Movement_Terpilih', 'Movements', picked);
      }
      toast.success(`${picked.length} baris mutasi diekspor.`);
      return;
    }
    if (activeReport === 'purchase') {
      const picked = purchaseRows.filter((r) => sel.has(`po:${r.NomorPO}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Purchase_Report_Terpilih',
          ['Nomor PO', 'Supplier', 'Gudang', 'Mata Uang', 'Total', 'Ekuivalen IDR', 'Status', 'Tanggal'],
          picked.map((r) => [r.NomorPO, r.Supplier, r.Gudang, r.MataUang, r.Total, r.EkuivalenIDR, r.Status, r.Tanggal])
        );
      } else {
        exportTableToExcel('Purchase_Report_Terpilih', 'Purchases', picked);
      }
      toast.success(`${picked.length} baris Purchase Report diekspor.`);
      return;
    }
    if (activeReport === 'sales') {
      const picked = salesRows.filter((r) => sel.has(`so:${r.NomorSO}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Sales_Report_Terpilih',
          ['Nomor SO', 'Customer', 'Gudang', 'Mata Uang', 'Total', 'Status', 'Jatuh Tempo'],
          picked.map((r) => [r.NomorSO, r.Customer, r.Gudang, r.MataUang, r.Total, r.Status, r.JatuhTempo])
        );
      } else {
        exportTableToExcel('Sales_Report_Terpilih', 'Sales', picked);
      }
      toast.success(`${picked.length} baris Sales Report diekspor.`);
      return;
    }
    if (activeReport === 'aging') {
      const picked = agingRows.filter((r) => sel.has(`age:${r.Invoice}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Aging_Terpilih',
          ['Invoice', 'Tipe', 'Partner', 'Jatuh Tempo', 'Umur', 'Sisa Tagihan (IDR)', 'Status'],
          picked.map((r) => [r.Invoice, r.Tipe, r.Partner, r.JatuhTempo, r.BucketUmur, r.SisaTagihanIDR, r.Status])
        );
      } else {
        exportTableToExcel('Aging_Terpilih', 'Aging', picked);
      }
      toast.success(`${picked.length} baris Aging diekspor.`);
      return;
    }
    if (activeReport === 'vat_reconciliation') {
      const picked = vatSummary.details.filter((d) => sel.has(`vat:${d.id}`));
      if (mode === 'csv') {
        exportTableToCsv(
          `Rekap_PPN_${vatMonth}_Terpilih`,
          ['Tanggal', 'No Dokumen', 'Faktur Pajak', 'Jenis', 'Partner', 'DPP (IDR)', 'PPN (IDR)'],
          picked.map((d) => [d.date, d.docNumber, d.taxInvoiceNumber || '-', d.type, d.counterpartyName, d.dppIdr, d.vatIdr])
        );
      } else {
        exportTableToExcel(
          `Rekap_PPN_${vatMonth}_Terpilih`,
          'Rekonsiliasi PPN',
          picked.map((d) => ({
            Tanggal: d.date,
            NoDokumen: d.docNumber,
            FakturPajak: d.taxInvoiceNumber || '-',
            Jenis: d.type,
            Partner: d.counterpartyName,
            DPP_IDR: d.dppIdr,
            PPN_IDR: d.vatIdr,
          }))
        );
      }
      toast.success(`${picked.length} baris Rekonsiliasi PPN diekspor.`);
      return;
    }
    if (activeReport === 'budget_vs_actual') {
      const picked = budgetRows.filter((b) => sel.has(`bdg:${b.periodKey}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Budget_vs_Actual_Terpilih',
          ['Periode', 'Target Omzet (IDR)', 'Aktual Omzet (IDR)', 'Capaian (%)', 'Aktual HPP (IDR)', 'Aktual OpEx (IDR)', 'Target Laba (IDR)', 'Aktual Laba (IDR)'],
          picked.map((b) => [b.monthLabel, b.targetRevenueIdr, b.actualRevenueIdr, Number(b.revenueAttainmentPercent.toFixed(1)), b.actualCogsIdr, b.actualOpexIdr, b.targetNetIncomeIdr, b.actualNetIncomeIdr])
        );
      } else {
        exportTableToExcel(
          'Budget_vs_Actual_Terpilih',
          'Budget vs Actual',
          picked.map((b) => ({
            Periode: b.monthLabel,
            TargetOmzetIDR: b.targetRevenueIdr,
            AktualOmzetIDR: b.actualRevenueIdr,
            CapaianPersen: Number(b.revenueAttainmentPercent.toFixed(1)),
            AktualHPPIDR: b.actualCogsIdr,
            MaxHPPIDR: b.maxCogsIdr,
            AktualOpExIDR: b.actualOpexIdr,
            MaxOpExIDR: b.maxOpexIdr,
            TargetLabaIDR: b.targetNetIncomeIdr,
            AktualLabaIDR: b.actualNetIncomeIdr,
          }))
        );
      }
      toast.success(`${picked.length} periode Budget diekspor.`);
      return;
    }
    if (activeReport === 'monthly_performance') {
      const picked = monthlyPerformanceRows.filter((m) => sel.has(`mp:${m.monthKey}`));
      if (mode === 'csv') {
        exportTableToCsv(
          'Performa_Bulanan_Terpilih',
          ['Bulan', 'Omzet (IDR)', 'HPP (IDR)', 'Laba Kotor (IDR)', 'Margin Kotor (%)', 'Beban OpEx (IDR)', 'Laba Bersih (IDR)', 'Nilai PO (IDR)', 'Nilai SO (IDR)'],
          picked.map((r) => [r.Bulan, r.OmzetIDR, r.HPPIDR, r.LabaKotorIDR, r.MarginKotorPersen, r.BebanOpExIDR, r.LabaBersihIDR, r.NilaiPOIDR, r.NilaiSOIDR])
        );
      } else {
        exportTableToExcel('Performa_Bulanan_Terpilih', 'Performa Bulanan', picked);
      }
      toast.success(`${picked.length} bulan performa diekspor.`);
    }
  };

  const handleExportCsv = () => {
    if (activeReport === 'valuation') {
      exportTableToCsv(
        'DomestiqHub_Stock_Valuation',
        ['SKU', 'Produk', 'Kategori', 'Satuan', 'Kebijakan Stok', 'Lead Time (Hari)', 'Status Stok', 'Total Stok', 'Harga Beli (IDR)', 'Nilai Stok (IDR)'],
        valuationRows.map((r) => [r.SKU, r.Produk, r.Kategori, r.Satuan, r.KebijakanStok, r.LeadTimeHari, r.StatusStok, r.TotalStok, r.HargaBeliIDR, r.NilaiStokIDR])
      );
    } else if (activeReport === 'movement') {
      exportTableToCsv(
        'DomestiqHub_Inventory_Movement',
        ['Nomor', 'Tipe', 'SKU', 'Produk', 'Gudang', 'Delta', 'Stok Akhir', 'Tanggal'],
        movementRows.map((r) => [r.Nomor, r.Tipe, r.SKU, r.Produk, r.Gudang, r.Delta, r.StokAkhir, r.Tanggal])
      );
    } else if (activeReport === 'purchase') {
      exportTableToCsv(
        'DomestiqHub_Purchase_Report',
        ['Nomor PO', 'Supplier', 'Gudang', 'Mata Uang', 'Total', 'Ekuivalen IDR', 'Status', 'Tanggal'],
        purchaseRows.map((r) => [r.NomorPO, r.Supplier, r.Gudang, r.MataUang, r.Total, r.EkuivalenIDR, r.Status, r.Tanggal])
      );
    } else if (activeReport === 'sales') {
      exportTableToCsv(
        'DomestiqHub_Sales_Report',
        ['Nomor SO', 'Customer', 'Gudang', 'Mata Uang', 'Total', 'Status', 'Jatuh Tempo'],
        salesRows.map((r) => [r.NomorSO, r.Customer, r.Gudang, r.MataUang, r.Total, r.Status, r.JatuhTempo])
      );
    } else if (activeReport === 'aging') {
      exportTableToCsv(
        'DomestiqHub_AP_AR_Aging',
        ['Invoice', 'Tipe', 'Partner', 'Jatuh Tempo', 'Umur', 'Sisa Tagihan (IDR)', 'Status'],
        agingRows.map((r) => [r.Invoice, r.Tipe, r.Partner, r.JatuhTempo, r.BucketUmur, r.SisaTagihanIDR, r.Status])
      );
    } else if (activeReport === 'income_statement') {
      exportTableToCsv(
        'DomestiqHub_Laporan_Laba_Rugi',
        ['Bagian', 'Kode Akun', 'Nama Pos / Akun', 'Nominal (IDR)'],
        incomeStatementRows.map((r) => [r.Bagian, r.KodeAkun, r.NamaAkun, r.NominalIDR])
      );
    } else if (activeReport === 'vat_reconciliation') {
      exportTableToCsv(
        `DomestiqHub_Rekap_PPN_${vatMonth}`,
        ['Tanggal', 'No Dokumen', 'Faktur Pajak', 'Jenis', 'Partner', 'DPP (IDR)', 'PPN (IDR)'],
        vatSummary.details.map((d) => [
          d.date,
          d.docNumber,
          d.taxInvoiceNumber || '-',
          d.type,
          d.counterpartyName,
          d.dppIdr,
          d.vatIdr,
        ])
      );
    } else if (activeReport === 'budget_vs_actual') {
      exportTableToCsv(
        'DomestiqHub_Budget_vs_Actual',
        ['Periode', 'Target Omzet (IDR)', 'Aktual Omzet (IDR)', 'Capaian (%)', 'Max HPP (IDR)', 'Aktual HPP (IDR)', 'Max OpEx (IDR)', 'Aktual OpEx (IDR)', 'Target Laba (IDR)', 'Aktual Laba (IDR)'],
        budgetRows.map((b) => [
          b.monthLabel,
          b.targetRevenueIdr,
          b.actualRevenueIdr,
          Number(b.revenueAttainmentPercent.toFixed(1)),
          b.maxCogsIdr,
          b.actualCogsIdr,
          b.maxOpexIdr,
          b.actualOpexIdr,
          b.targetNetIncomeIdr,
          b.actualNetIncomeIdr,
        ])
      );
    } else {
      exportTableToCsv(
        'DomestiqHub_Performa_Bulanan',
        ['Bulan', 'Omzet (IDR)', 'HPP (IDR)', 'Laba Kotor (IDR)', 'Margin Kotor (%)', 'Beban OpEx (IDR)', 'Laba Bersih (IDR)', 'Jumlah PO', 'Nilai PO (IDR)', 'Jumlah SO', 'Nilai SO (IDR)'],
        monthlyPerformanceRows.map((r) => [
          r.Bulan,
          r.OmzetIDR,
          r.HPPIDR,
          r.LabaKotorIDR,
          r.MarginKotorPersen,
          r.BebanOpExIDR,
          r.LabaBersihIDR,
          r.JumlahPO,
          r.NilaiPOIDR,
          r.JumlahSO,
          r.NilaiSOIDR,
        ])
      );
    }
  };

  const handleExportExcel = () => {
    if (activeReport === 'valuation') {
      exportTableToExcel('Stock_Valuation_Report', 'Stock Valuation', valuationRows);
    } else if (activeReport === 'movement') {
      exportTableToExcel('Inventory_Movement_Report', 'Movements', movementRows);
    } else if (activeReport === 'purchase') {
      exportTableToExcel('Purchase_Report', 'Purchases', purchaseRows);
    } else if (activeReport === 'sales') {
      exportTableToExcel('Sales_Report', 'Sales', salesRows);
    } else if (activeReport === 'aging') {
      exportTableToExcel('AP_AR_Aging_Report', 'Aging', agingRows);
    } else if (activeReport === 'income_statement') {
      exportTableToExcel('Laporan_Laba_Rugi', 'Laba Rugi', incomeStatementRows);
    } else if (activeReport === 'vat_reconciliation') {
      exportTableToExcel(
        `Rekap_PPN_${vatMonth}`,
        'Rekonsiliasi PPN',
        vatSummary.details.map((d) => ({
          Tanggal: d.date,
          NoDokumen: d.docNumber,
          FakturPajak: d.taxInvoiceNumber || '-',
          Jenis: d.type,
          Partner: d.counterpartyName,
          DPP_IDR: d.dppIdr,
          PPN_IDR: d.vatIdr,
        }))
      );
    } else if (activeReport === 'budget_vs_actual') {
      exportTableToExcel(
        'Budget_vs_Actual_Report',
        'Budget vs Actual',
        budgetRows.map((b) => ({
          Periode: b.monthLabel,
          TargetOmzetIDR: b.targetRevenueIdr,
          AktualOmzetIDR: b.actualRevenueIdr,
          CapaianPersen: Number(b.revenueAttainmentPercent.toFixed(1)),
          MaxHPP_IDR: b.maxCogsIdr,
          AktualHPP_IDR: b.actualCogsIdr,
          MaxOpEx_IDR: b.maxOpexIdr,
          AktualOpEx_IDR: b.actualOpexIdr,
          TargetLabaIDR: b.targetNetIncomeIdr,
          AktualLabaIDR: b.actualNetIncomeIdr,
        }))
      );
    } else {
      exportTableToExcel('Performa_Bulanan_Report', 'Performa Bulanan', monthlyPerformanceRows);
    }
  };

  const handleOpenPrintPreview = () => {
    const todayStr = new Date().toLocaleDateString('id-ID');
    if (activeReport === 'income_statement') {
      openPrintPreview(
        buildIncomeStatementPrintDoc(incomeStatement, state.settings, 'Semua Periode Berjalan'),
        () => exportIncomeStatementPdf(incomeStatement, state.settings, 'Semua Periode Berjalan')
      );
      return;
    }

    if (activeReport === 'monthly_performance') {
      openPrintPreview(
        buildMonthlyPerformancePrintDoc(monthlyPerformance, state.settings),
        () => exportMonthlyPerformancePdf(monthlyPerformance, state.settings)
      );
      return;
    }

    if (activeReport === 'vat_reconciliation') {
      openPrintPreview(
        buildTableReportPrintDoc({
          documentTitle: `LAPORAN REKONSILIASI PPN (${companyIsPkp ? `PKP ${effectiveTaxRate}%` : 'Non-PKP 0%'})`,
          documentNumber: `PPN-${vatMonth}`,
          filenameBase: `Rekap_PPN_${vatMonth}`,
          subtitle: `Net PPN (${vatSummary.statusLabel}): ${formatCurrency(Math.abs(vatSummary.netVatPayableIdr))}`,
          company: state.settings,
          orientation: 'landscape',
          columns: [
            { header: 'Tanggal', align: 'left', mono: true },
            { header: 'No. Dokumen', align: 'left', mono: true, bold: true },
            { header: 'Faktur Pajak', align: 'left', mono: true },
            { header: 'Jenis', align: 'left' },
            { header: 'Partner', align: 'left' },
            { header: 'DPP (IDR)', align: 'right', mono: true },
            { header: 'PPN (IDR)', align: 'right', mono: true, bold: true },
          ],
          rows: vatSummary.details.map((d) => [
            d.date,
            d.docNumber,
            d.taxInvoiceNumber || '-',
            d.type,
            d.counterpartyName,
            formatCurrency(d.dppIdr),
            formatCurrency(d.vatIdr),
          ]),
          totals: [
            { label: 'PPN Keluaran Netto', value: formatCurrency(vatSummary.netPpnKeluaranIdr) },
            { label: 'PPN Masukan Netto', value: formatCurrency(vatSummary.netPpnMasukanIdr) },
            { label: `Net PPN (${vatSummary.statusLabel})`, value: formatCurrency(Math.abs(vatSummary.netVatPayableIdr)), isGrandTotal: true },
          ],
        }),
        () => exportVatReconciliationPdf(vatSummary, state.settings)
      );
      return;
    }

    const configs: Record<
      Exclude<ReportKind, 'income_statement' | 'monthly_performance' | 'vat_reconciliation'>,
      { title: string; headers: string[]; rows: (string | number)[][] }
    > = {
      valuation: {
        title: 'Laporan Valuasi Stok (Stock Valuation Report)',
        headers: ['SKU', 'Produk', 'Kebijakan & LT', 'Status', 'Stok', 'Harga Beli (IDR)', 'Total Nilai (IDR)'],
        rows: valuationRows.map((r) => [
          r.SKU,
          r.Produk,
          `${r.KebijakanStok} (${r.LeadTimeHari} hr)`,
          r.StatusStok,
          `${r.TotalStok} ${r.Satuan}`,
          formatCurrency(r.HargaBeliIDR),
          formatCurrency(r.NilaiStokIDR),
        ]),
      },
      movement: {
        title: 'Laporan Pergerakan Inventory',
        headers: ['Nomor', 'Tipe', 'SKU', 'Produk', 'Gudang', 'Delta', 'Stok Akhir', 'Tanggal'],
        rows: movementRows.map((r) => [
          r.Nomor,
          r.Tipe,
          r.SKU,
          r.Produk,
          r.Gudang,
          r.Delta,
          r.StokAkhir,
          r.Tanggal,
        ]),
      },
      purchase: {
        title: 'Laporan Pembelian (Purchase Report)',
        headers: ['No PO', 'Supplier', 'Gudang', 'Curr', 'Total', 'IDR Eqv', 'Status', 'Tanggal'],
        rows: purchaseRows.map((r) => [
          r.NomorPO,
          r.Supplier,
          r.Gudang,
          r.MataUang,
          r.Total,
          formatCurrency(r.EkuivalenIDR),
          r.Status,
          r.Tanggal,
        ]),
      },
      sales: {
        title: 'Laporan Penjualan (Sales Report)',
        headers: ['No SO', 'Customer', 'Gudang', 'Curr', 'Total', 'Status', 'Jatuh Tempo'],
        rows: salesRows.map((r) => [
          r.NomorSO,
          r.Customer,
          r.Gudang,
          r.MataUang,
          formatCurrency(r.Total),
          r.Status,
          r.JatuhTempo,
        ]),
      },
      aging: {
        title: 'Laporan Aging Hutang & Piutang',
        headers: ['Invoice', 'Tipe', 'Partner', 'Jatuh Tempo', 'Umur', 'Sisa (IDR)', 'Status'],
        rows: agingRows.map((r) => [
          r.Invoice,
          r.Tipe,
          r.Partner,
          r.JatuhTempo,
          r.BucketUmur,
          formatCurrency(r.SisaTagihanIDR),
          r.Status,
        ]),
      },
      budget_vs_actual: {
        title: 'Laporan Target & Realisasi Budget Bulanan (Budget vs Actual)',
        headers: ['Periode', 'Target Omzet', 'Aktual Omzet', 'Capaian %', 'Aktual HPP', 'Aktual OpEx', 'Target Laba', 'Aktual Laba'],
        rows: budgetRows.map((b) => [
          b.monthLabel,
          formatCurrency(b.targetRevenueIdr),
          formatCurrency(b.actualRevenueIdr),
          `${b.revenueAttainmentPercent.toFixed(1)}%`,
          formatCurrency(b.actualCogsIdr),
          formatCurrency(b.actualOpexIdr),
          formatCurrency(b.targetNetIncomeIdr),
          formatCurrency(b.actualNetIncomeIdr),
        ]),
      },
    };

    const cfg = configs[activeReport];
    openPrintPreview(
      buildTableReportPrintDoc({
        documentTitle: cfg.title.toUpperCase(),
        documentNumber: `RPT-${activeReport.toUpperCase()}`,
        filenameBase: `DomestiqHub_${activeReport}_Report`,
        subtitle: `Dicetak pada ${todayStr}`,
        company: state.settings,
        orientation: cfg.headers.length >= 6 ? 'landscape' : 'portrait',
        columns: cfg.headers.map((h) => ({ header: h, align: 'left' })),
        rows: cfg.rows.map((r) => r.map((cell) => String(cell))),
      }),
      () =>
        exportTableToPdf({
          filename: `DomestiqHub_${activeReport}_Report`,
          title: cfg.title,
          subtitle: `Dicetak pada ${todayStr}`,
          headers: cfg.headers,
          rows: cfg.rows,
          company: state.settings,
          orientation: activeReport === 'budget_vs_actual' ? 'landscape' : 'portrait',
        })
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A] dark:text-slate-100">
            {tr('Pusat Laporan Manajerial', 'Executive Reports Hub')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            {tr(
              'Valuasi stok, pergerakan barang, pembelian, penjualan, aging, laba rugi, dan performa bulanan (CSV, Excel & Cetak Preview).',
              'Stock valuation, warehouse movements, procurement, sales, aging, income statement, and monthly performance (CSV, Excel & Print Preview).'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label="Filter periode laporan eksekutif"
            value={periodPreset}
            onChange={(e) => setPeriodPreset(e.target.value as ExecutivePeriodPreset)}
            className="w-44 h-9 text-xs"
          >
            <option value="all">Semua Periode</option>
            <option value="month">Bulan Berjalan</option>
            <option value="3m">3 Bulan Terakhir</option>
            <option value="6m">6 Bulan Terakhir</option>
            <option value="ytd">Year to Date (YTD)</option>
          </NativeSelect>
          <DensityToggleButton />
          <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-4 w-4 shrink-0 text-slate-700 dark:text-slate-200" />
            CSV
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportExcel}>
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            Excel
          </Button>
          <Button type="button" variant="default" size="sm" onClick={handleOpenPrintPreview}>
            <Printer className="h-4 w-4 shrink-0" />
            Cetak Preview
          </Button>
        </div>
      </div>

      {/* Executive Server Aggregate Summary Strip */}
      <div
        data-testid="reports-executive-summary"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr('Pendapatan', 'Revenue')} ({periodRange.label})
            </div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
              {formatCurrency(incomeStatement.totalRevenueIdr)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr('Laba Kotor / Laba Bersih', 'Gross / Net Profit')}
            </div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatCurrency(incomeStatement.netIncomeIdr)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {tr('Laba Kotor', 'Gross')}: {formatCurrency(incomeStatement.grossProfitIdr)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr('Valuasi Stok Gudang', 'Inventory Valuation')}
            </div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-400">
              {formatCurrency(
                serverSummary
                  ? serverSummary.totalStockValueIdr
                  : valuationRows.reduce((s, r) => s + r.NilaiStokIDR, 0)
              )}
            </div>
            {serverSummary && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {tr('Kas & Bank', 'Cash')}: {formatCurrency(serverSummary.cashAndBankIdr)}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr('PO / SO Outstanding', 'Open PO / SO')}
            </div>
            <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
              {serverSummary
                ? `${serverSummary.outstandingPo.count} PO · ${serverSummary.outstandingSo.count} SO`
                : `${state.purchaseOrders.filter((p) => !['Closed', 'Cancelled', 'Fully Received'].includes(p.status)).length} PO · ${state.salesOrders.filter((s) => s.status !== 'Closed').length} SO`}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {tr('Sumber', 'Source')}: {serverSummary ? 'PostgreSQL Full-DB' : tr('Lokal / Preview', 'Local / Preview')}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Report Selector (scrollable on mobile) */}
      <div className="flex flex-nowrap overflow-x-auto no-scrollbar max-w-full sm:flex-wrap items-center gap-1.5 border border-slate-200/80 dark:border-slate-700 bg-[#EBF3FA]/70 dark:bg-[#10213F] p-1 rounded-lg sm:w-fit">
        {(
          [
            ['valuation', 'Stock Valuation'],
            ['movement', 'Inventory Movement'],
            ['purchase', 'Purchase Report'],
            ['sales', 'Sales Report'],
            ['aging', 'Hutang & Piutang Aging'],
            ['income_statement', 'Laba Rugi'],
            ['monthly_performance', 'Performa Bulanan'],
            ['vat_reconciliation', companyIsPkp ? 'Rekonsiliasi PPN (PKP)' : 'Rekonsiliasi PPN (Non-PKP)'],
            ['budget_vs_actual', 'Budget vs Realisasi'],
          ] as Array<[ReportKind, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveReport(id)}
            className={`px-3 min-h-[38px] rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
              activeReport === id
                ? 'bg-[#0B1B3A] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeReport === 'vat_reconciliation' && (
        <div className="space-y-3">
          {!companyIsPkp && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              <strong>Status Pajak Perusahaan: Non-PKP (0%).</strong> Perusahaan belum berstatus Pengusaha Kena Pajak (PKP), sehingga PPN Masukan maupun PPN Keluaran bernilai Rp 0. Ubah status ke PKP di menu Sistem &amp; Audit jika perusahaan sudah dikukuhkan sebagai PKP.
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-[#0D1A33] border border-slate-200 dark:border-slate-700 rounded-xl p-3.5">
            <div>
              <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
                Rekonsiliasi PPN Masukan vs PPN Keluaran ({companyIsPkp ? `PKP ${effectiveTaxRate}%` : 'Non-PKP · 0%'})
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Otomatis menghitung DPP, PPN Invoice AR/AP, serta koreksi Nota Retur penjualan &amp; pembelian.
              </div>
            </div>
            <NativeSelect
              aria-label="Filter periode PPN"
              value={vatMonth}
              onChange={(e) => setVatMonth(e.target.value)}
              className="w-full sm:w-52"
            >
              <option value="ALL">Semua Periode</option>
              {vatMonths.map((m) => (
                <option key={m} value={m}>
                  Periode {m}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">PPN Keluaran Netto</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                  {formatCurrency(vatSummary.netPpnKeluaranIdr)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">PPN Masukan Netto</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#1B5E99] dark:text-sky-400">
                  {formatCurrency(vatSummary.netPpnMasukanIdr)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Koreksi PPN Retur</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200">
                  {formatCurrency(vatSummary.salesReturnVatIdr + vatSummary.purchaseReturnVatIdr)}
                </div>
              </CardContent>
            </Card>
            <Card className={vatSummary.netVatPayableIdr > 0 ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/30' : 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30'}>
              <CardContent className="p-3.5">
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Net PPN ({vatSummary.statusLabel})
                </div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0B1B3A] dark:text-slate-100">
                  {formatCurrency(Math.abs(vatSummary.netVatPayableIdr))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Bulk Selection Bar */}
      {activeRowIds.length > 0 && (
        <BulkActionBar
          selectedCount={rowSelection.selectedCount}
          itemLabel="baris laporan"
          onClear={rowSelection.clearSelection}
          actions={[
            {
              id: 'bulk-csv',
              label: 'Export Terpilih CSV',
              icon: <Download className="h-3.5 w-3.5" />,
              variant: 'outline',
              onClick: () => exportSelectedReportRows('csv'),
            },
            {
              id: 'bulk-excel',
              label: 'Export Terpilih Excel',
              icon: <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />,
              variant: 'outline',
              onClick: () => exportSelectedReportRows('excel'),
            },
          ]}
        />
      )}

      {/* Mobile Card List View for Reports */}
      <div className="space-y-3 md:hidden">
        {activeRowIds.length > 0 && (
          <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A33] px-3.5 py-2.5 text-xs">
            <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
              <SelectCheckbox
                checked={rowSelection.allVisibleSelected}
                indeterminate={rowSelection.someVisibleSelected}
                onChange={rowSelection.toggleAllVisible}
                ariaLabel="Pilih semua baris laporan"
              />
              <span>Pilih Semua ({activeRowIds.length})</span>
            </label>
            {rowSelection.selectedCount > 0 && (
              <span className="font-mono font-semibold text-[#154C7E] dark:text-sky-300">
                {rowSelection.selectedCount} dipilih
              </span>
            )}
          </div>
        )}
        <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
        {activeReport === 'valuation' &&
          (pagedReport?.items as typeof valuationRows | undefined || valuationRows).map((r) => (
            <Card key={`m_val_${r.SKU}`} className={rowSelection.isSelected(`val:${r.SKU}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <SelectCheckbox
                      checked={rowSelection.isSelected(`val:${r.SKU}`)}
                      onChange={() => rowSelection.toggleOne(`val:${r.SKU}`)}
                      ariaLabel={`Pilih ${r.SKU}`}
                    />
                    <div>
                      <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">{r.Produk}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {r.SKU} · {r.Kategori}
                      </div>
                    </div>
                  </div>
                  <StatusLabel status={r.StatusStok} tone={r.StatusTone} />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>{r.KebijakanStok} · LT {r.LeadTimeHari} hr</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                    {r.TotalStok} {r.Satuan}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Harga Beli</span>
                    <span className="font-mono tabular-nums">{formatCurrency(r.HargaBeliIDR)}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Nilai Valuasi</span>
                    <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                      {formatCurrency(r.NilaiStokIDR)}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}

        {activeReport === 'movement' &&
          (pagedReport?.items as typeof movementRows | undefined || movementRows).map((r) => (
            <Card key={`m_rmov_${r.Nomor}`} className={rowSelection.isSelected(`mov:${r.Nomor}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SelectCheckbox
                      checked={rowSelection.isSelected(`mov:${r.Nomor}`)}
                      onChange={() => rowSelection.toggleOne(`mov:${r.Nomor}`)}
                      ariaLabel={`Pilih mutasi ${r.Nomor}`}
                    />
                    <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{r.Nomor}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{r.Tanggal}</span>
                </div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{r.Produk}</div>
                <div className="flex items-center justify-between text-[11px] bg-[#F4F7FB] dark:bg-[#10213F] rounded-lg p-2.5">
                  <span>{r.Tipe} · {r.Gudang}</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">Delta: {r.Delta}</span>
                </div>
              </CardContent>
            </Card>
          ))}

        {activeReport === 'purchase' &&
          (pagedReport?.items as typeof purchaseRows | undefined || purchaseRows).map((r) => (
            <Card key={`m_rpo_${r.NomorPO}`} className={rowSelection.isSelected(`po:${r.NomorPO}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SelectCheckbox
                      checked={rowSelection.isSelected(`po:${r.NomorPO}`)}
                      onChange={() => rowSelection.toggleOne(`po:${r.NomorPO}`)}
                      ariaLabel={`Pilih ${r.NomorPO}`}
                    />
                    <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{r.NomorPO}</span>
                  </div>
                  <span className="text-[11px] font-medium text-[#1B5E99] dark:text-sky-400">{r.Status}</span>
                </div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{r.Supplier}</div>
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Total Asli</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(r.Total, r.MataUang as 'IDR' | 'USD')}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Ekuivalen IDR</span>
                    <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                      {formatCurrency(r.EkuivalenIDR)}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}

        {activeReport === 'sales' &&
          (pagedReport?.items as typeof salesRows | undefined || salesRows).map((r) => (
            <Card key={`m_rso_${r.NomorSO}`} className={rowSelection.isSelected(`so:${r.NomorSO}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SelectCheckbox
                      checked={rowSelection.isSelected(`so:${r.NomorSO}`)}
                      onChange={() => rowSelection.toggleOne(`so:${r.NomorSO}`)}
                      ariaLabel={`Pilih ${r.NomorSO}`}
                    />
                    <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{r.NomorSO}</span>
                  </div>
                  <span className="text-[11px] font-medium text-[#1B5E99] dark:text-sky-400">{r.Status}</span>
                </div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{r.Customer}</div>
                <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{r.Gudang}</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                    {formatCurrency(r.Total, r.MataUang as 'IDR' | 'USD')}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}

        {activeReport === 'aging' &&
          (pagedReport?.items as typeof agingRows | undefined || agingRows).map((r) => (
            <Card key={`m_rag_${r.Invoice}`} className={rowSelection.isSelected(`age:${r.Invoice}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SelectCheckbox
                      checked={rowSelection.isSelected(`age:${r.Invoice}`)}
                      onChange={() => rowSelection.toggleOne(`age:${r.Invoice}`)}
                      ariaLabel={`Pilih ${r.Invoice}`}
                    />
                    <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">
                      {r.Invoice} ({r.Tipe})
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">{r.BucketUmur}</span>
                </div>
                <div className="font-medium text-slate-800 dark:text-slate-200">{r.Partner}</div>
                <div className="flex items-center justify-between rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Jatuh Tempo: {r.JatuhTempo}</span>
                  <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                    {formatCurrency(r.SisaTagihanIDR)}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}

        {activeReport === 'income_statement' && (
          <Card>
            <CardContent className="p-0 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {incomeStatementRows.map((r, idx) => {
                const isSummary = r.Bagian === 'Ringkasan';
                const isSubtotal = r.Bagian === 'Subtotal';
                return (
                  <div
                    key={`m_is_${idx}`}
                    className={`px-4 py-3 flex items-center justify-between gap-2 ${
                      isSummary
                        ? 'bg-[#0B1B3A] text-white font-bold'
                        : isSubtotal
                        ? 'bg-[#EBF3FA]/70 dark:bg-[#10213F] font-semibold text-[#0B1B3A] dark:text-slate-100'
                        : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{r.NamaAkun}</div>
                      <div
                        className={`text-[10px] ${
                          isSummary ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {r.Bagian} {r.KodeAkun !== '-' ? `· ${r.KodeAkun}` : ''}
                      </div>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-semibold shrink-0 ${
                        isSummary ? 'text-[#D9AA32]' : ''
                      }`}
                    >
                      {formatCurrency(r.NominalIDR)}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        {activeReport === 'monthly_performance' && (
          <div className="space-y-3">
            {(pagedReport?.items as typeof monthlyPerformance.months | undefined || monthlyPerformance.months).map((m) => (
              <Card key={`m_mp_${m.monthKey}`} className={rowSelection.isSelected(`mp:${m.monthKey}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
                <CardContent className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <SelectCheckbox
                        checked={rowSelection.isSelected(`mp:${m.monthKey}`)}
                        onChange={() => rowSelection.toggleOne(`mp:${m.monthKey}`)}
                        ariaLabel={`Pilih ${m.monthLabel}`}
                      />
                      <span className="font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">{m.monthLabel}</span>
                    </div>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      Margin {m.grossMarginPercent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Omzet</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(m.revenueIdr)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Laba Bersih</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          m.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(m.netIncomeIdr)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Nilai PO</span>
                      <span className="font-mono tabular-nums">{formatCurrency(m.poTotalIdr)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Nilai SO</span>
                      <span className="font-mono tabular-nums">{formatCurrency(m.soTotalIdr)}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {activeReport === 'vat_reconciliation' && (
          <div className="space-y-3">
            {(pagedReport?.items as typeof vatSummary.details | undefined || vatSummary.details).map((d) => (
              <Card key={`m_vat_${d.id}`} className={rowSelection.isSelected(`vat:${d.id}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
                <CardContent className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <SelectCheckbox
                        checked={rowSelection.isSelected(`vat:${d.id}`)}
                        onChange={() => rowSelection.toggleOne(`vat:${d.id}`)}
                        ariaLabel={`Pilih dokumen pajak ${d.docNumber}`}
                      />
                      <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100">{d.docNumber}</span>
                    </div>
                    <StatusLabel
                      status={d.type}
                      tone={
                        d.type === 'PPN_KELUARAN'
                          ? 'warning'
                          : d.type === 'PPN_MASUKAN'
                          ? 'info'
                          : 'neutral'
                      }
                    />
                  </div>
                  <div className="font-medium text-slate-800 dark:text-slate-200">{d.counterpartyName}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {d.date} · FP: {d.taxInvoiceNumber || '-'}
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">DPP</span>
                      <span className="font-mono tabular-nums">{formatCurrency(d.dppIdr)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                        PPN ({companyIsPkp ? `${effectiveTaxRate}%` : 'Non-PKP 0%'})
                      </span>
                      <span className="font-mono font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                        {formatCurrency(d.vatIdr)}
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {activeReport === 'budget_vs_actual' && (
          <div className="space-y-3">
            {budgetRows.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada data target budget bulanan. Atur melalui Akunting → Tutup Buku &amp; Budget.
                </CardContent>
              </Card>
            ) : (
              (pagedReport?.items as typeof budgetRows | undefined || budgetRows).map((b) => (
                <Card key={`m_bdg_${b.periodKey}`} className={rowSelection.isSelected(`bdg:${b.periodKey}`) ? 'ring-2 ring-[#1B5E99]/40 bg-[#EFF5FB]/40 dark:bg-[#10213F]' : ''}>
                  <CardContent className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`bdg:${b.periodKey}`)}
                          onChange={() => rowSelection.toggleOne(`bdg:${b.periodKey}`)}
                          ariaLabel={`Pilih budget ${b.monthLabel}`}
                        />
                        <span className="font-bold text-[#0B1B3A] dark:text-slate-100 text-sm">{b.monthLabel}</span>
                      </div>
                      <StatusLabel
                        status={`${b.revenueAttainmentPercent.toFixed(1)}% Omzet`}
                        tone={b.revenueAttainmentPercent >= 90 ? 'success' : 'warning'}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F4F7FB] dark:bg-[#10213F] p-2.5">
                      <div>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Target / Aktual Omzet</span>
                        <span className="font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">
                          {formatCurrency(b.actualRevenueIdr)} / {formatCurrency(b.targetRevenueIdr)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Target / Aktual Laba</span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(b.actualNetIncomeIdr)} / {formatCurrency(b.targetNetIncomeIdr)}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        )}
        </div>
        {pagedReport && (
          <TablePaginationBar
            totalItems={pagedReport.totalItems}
            currentPage={pagedReport.currentPage}
            totalPages={pagedReport.totalPages}
            pageSize={pagedReport.pageSize}
            startIndex={pagedReport.startIndex}
            endIndex={pagedReport.endIndex}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>

      {/* Desktop Report Table */}
      <Card className="hidden md:block">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle>
            {activeReport === 'valuation' && 'Stock Valuation Report'}
            {activeReport === 'movement' && 'Inventory Movement Report'}
            {activeReport === 'purchase' && 'Purchase Report'}
            {activeReport === 'sales' && 'Sales Report'}
            {activeReport === 'aging' && 'Hutang & Piutang Aging Report'}
            {activeReport === 'income_statement' && 'Laporan Laba Rugi (Income Statement)'}
            {activeReport === 'monthly_performance' && 'Laporan Performa Bulanan (Monthly Performance)'}
            {activeReport === 'vat_reconciliation' &&
              `Laporan Rekonsiliasi PPN Masukan vs Keluaran (${companyIsPkp ? `PKP ${effectiveTaxRate}%` : 'Non-PKP 0%'})`}
            {activeReport === 'budget_vs_actual' && 'Laporan Target & Realisasi Budget Bulanan (Budget vs Actual)'}
          </CardTitle>
          {activeRowIds.length > 0 && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <SelectCheckbox
                checked={rowSelection.allVisibleSelected}
                indeterminate={rowSelection.someVisibleSelected}
                onChange={rowSelection.toggleAllVisible}
                ariaLabel="Pilih semua baris laporan"
              />
              <span>Pilih Semua ({activeRowIds.length})</span>
            </label>
          )}
        </CardHeader>
        <CardContent className="p-0">
          <div className="max-h-[520px] overflow-auto erp-table-scroll">
            {activeReport === 'valuation' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua valuasi stok"
                      />
                    </th>
                    <th className="py-3 px-3">SKU</th>
                    <th className="py-3 px-3">Produk</th>
                    <th className="py-3 px-3">Kebijakan &amp; Lead Time</th>
                    <th className="py-3 px-3">Status Stok</th>
                    <th className="py-3 px-3 text-right">Total Stok</th>
                    <th className="py-3 px-3 text-right">Harga Beli (IDR)</th>
                    <th className="py-3 px-4 text-right">Nilai Valuasi (IDR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(pagedReport?.items as typeof valuationRows | undefined || valuationRows).map((r) => (
                    <tr key={r.SKU} className={rowSelection.isSelected(`val:${r.SKU}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-slate-50/70 dark:hover:bg-white/5'}>
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`val:${r.SKU}`)}
                          onChange={() => rowSelection.toggleOne(`val:${r.SKU}`)}
                          ariaLabel={`Pilih ${r.SKU}`}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono">{r.SKU}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{r.Produk}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{r.Kategori}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        <div>{r.KebijakanStok}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Lead Time: {r.LeadTimeHari} hari
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel status={r.StatusStok} tone={r.StatusTone} />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {r.TotalStok} {r.Satuan}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(r.HargaBeliIDR)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(r.NilaiStokIDR)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeReport === 'movement' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua mutasi stok"
                      />
                    </th>
                    <th className="py-3 px-3">Nomor</th>
                    <th className="py-3 px-3">Tipe</th>
                    <th className="py-3 px-3">Produk</th>
                    <th className="py-3 px-3">Gudang</th>
                    <th className="py-3 px-3 text-right">Delta</th>
                    <th className="py-3 px-4 text-right">Tanggal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(pagedReport?.items as typeof movementRows | undefined || movementRows).map((r) => (
                    <tr key={r.Nomor} className={rowSelection.isSelected(`mov:${r.Nomor}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-slate-50/70 dark:hover:bg-white/5'}>
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`mov:${r.Nomor}`)}
                          onChange={() => rowSelection.toggleOne(`mov:${r.Nomor}`)}
                          ariaLabel={`Pilih mutasi ${r.Nomor}`}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono">{r.Nomor}</td>
                      <td className="py-2.5 px-3">{r.Tipe}</td>
                      <td className="py-2.5 px-3 font-medium">{r.Produk}</td>
                      <td className="py-2.5 px-3">{r.Gudang}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.Delta}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.Tanggal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeReport === 'purchase' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua PO"
                      />
                    </th>
                    <th className="py-3 px-3">No. PO</th>
                    <th className="py-3 px-3">Supplier</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Total Asli</th>
                    <th className="py-3 px-4 text-right">Ekuivalen IDR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(pagedReport?.items as typeof purchaseRows | undefined || purchaseRows).map((r) => (
                    <tr key={r.NomorPO} className={rowSelection.isSelected(`po:${r.NomorPO}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-slate-50/70 dark:hover:bg-white/5'}>
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`po:${r.NomorPO}`)}
                          onChange={() => rowSelection.toggleOne(`po:${r.NomorPO}`)}
                          ariaLabel={`Pilih ${r.NomorPO}`}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">{r.NomorPO}</td>
                      <td className="py-2.5 px-3">{r.Supplier}</td>
                      <td className="py-2.5 px-3">{r.Status}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(r.Total, r.MataUang as 'IDR' | 'USD')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(r.EkuivalenIDR)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeReport === 'sales' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua SO"
                      />
                    </th>
                    <th className="py-3 px-3">No. SO</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Gudang</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Nilai Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(pagedReport?.items as typeof salesRows | undefined || salesRows).map((r) => (
                    <tr key={r.NomorSO} className={rowSelection.isSelected(`so:${r.NomorSO}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-slate-50/70 dark:hover:bg-white/5'}>
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`so:${r.NomorSO}`)}
                          onChange={() => rowSelection.toggleOne(`so:${r.NomorSO}`)}
                          ariaLabel={`Pilih ${r.NomorSO}`}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">{r.NomorSO}</td>
                      <td className="py-2.5 px-3">{r.Customer}</td>
                      <td className="py-2.5 px-3">{r.Gudang}</td>
                      <td className="py-2.5 px-3">{r.Status}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(r.Total, r.MataUang as 'IDR' | 'USD')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeReport === 'aging' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua invoice aging"
                      />
                    </th>
                    <th className="py-3 px-3">Invoice</th>
                    <th className="py-3 px-3">Jenis</th>
                    <th className="py-3 px-3">Partner</th>
                    <th className="py-3 px-3">Jatuh Tempo</th>
                    <th className="py-3 px-3">Umur</th>
                    <th className="py-3 px-4 text-right">Sisa (IDR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(pagedReport?.items as typeof agingRows | undefined || agingRows).map((r) => (
                    <tr key={r.Invoice} className={rowSelection.isSelected(`age:${r.Invoice}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-slate-50/70 dark:hover:bg-white/5'}>
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`age:${r.Invoice}`)}
                          onChange={() => rowSelection.toggleOne(`age:${r.Invoice}`)}
                          ariaLabel={`Pilih ${r.Invoice}`}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">{r.Invoice}</td>
                      <td className="py-2.5 px-3 font-mono">{r.Tipe}</td>
                      <td className="py-2.5 px-3">{r.Partner}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">{r.JatuhTempo}</td>
                      <td className="py-2.5 px-3">{r.BucketUmur}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(r.SisaTagihanIDR)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeReport === 'income_statement' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 px-4">Bagian</th>
                    <th className="py-3 px-3">Kode Akun</th>
                    <th className="py-3 px-3">Pos Akun / Keterangan</th>
                    <th className="py-3 px-4 text-right">Nominal (IDR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {incomeStatementRows.map((r, idx) => {
                    const isSummary = r.Bagian === 'Ringkasan';
                    const isSubtotal = r.Bagian === 'Subtotal';
                    return (
                      <tr
                        key={`${r.Bagian}-${r.KodeAkun}-${idx}`}
                        className={
                          isSummary
                            ? 'bg-[#0B1B3A] text-white font-bold'
                            : isSubtotal
                            ? 'bg-[#EBF3FA]/70 dark:bg-[#10213F] font-semibold text-[#0B1B3A] dark:text-slate-100'
                            : ''
                        }
                      >
                        <td className="py-2.5 px-4">{r.Bagian}</td>
                        <td className="py-2.5 px-3 font-mono">{r.KodeAkun}</td>
                        <td className="py-2.5 px-3">{r.NamaAkun}</td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                            isSummary ? 'text-[#D9AA32]' : ''
                          }`}
                        >
                          {formatCurrency(r.NominalIDR)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {activeReport === 'monthly_performance' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua bulan performa"
                      />
                    </th>
                    <th className="py-3 px-3">Bulan</th>
                    <th className="py-3 px-3 text-right">Omzet (IDR)</th>
                    <th className="py-3 px-3 text-right">HPP (IDR)</th>
                    <th className="py-3 px-3 text-right">Laba Kotor</th>
                    <th className="py-3 px-3 text-right">Margin %</th>
                    <th className="py-3 px-3 text-right">Beban OpEx</th>
                    <th className="py-3 px-3 text-right">Laba Bersih</th>
                    <th className="py-3 px-3 text-right">Nilai PO</th>
                    <th className="py-3 px-4 text-right">Nilai SO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(pagedReport?.items as typeof monthlyPerformance.months | undefined || monthlyPerformance.months).map((m) => (
                    <tr
                      key={m.monthKey}
                      className={rowSelection.isSelected(`mp:${m.monthKey}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/5'}
                    >
                      <td className="py-2.5 pl-4 pr-2">
                        <SelectCheckbox
                          checked={rowSelection.isSelected(`mp:${m.monthKey}`)}
                          onChange={() => rowSelection.toggleOne(`mp:${m.monthKey}`)}
                          ariaLabel={`Pilih ${m.monthLabel}`}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#0B1B3A] dark:text-slate-100">{m.monthLabel}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(m.revenueIdr)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatCurrency(m.cogsIdr)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(m.grossProfitIdr)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                        {m.grossMarginPercent.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                        {formatCurrency(m.operatingExpensesIdr)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                          m.netIncomeIdr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(m.netIncomeIdr)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(m.poTotalIdr)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(m.soTotalIdr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="sticky bottom-0 z-10 bg-[#0B1B3A] text-white font-semibold">
                  <tr>
                    <td className="py-3 px-4" colSpan={2}>TOTAL AKUMULASI</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(monthlyPerformance.totalRevenueIdr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(monthlyPerformance.totalCogsIdr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(monthlyPerformance.totalGrossProfitIdr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#D9AA32]">
                      {monthlyPerformance.totalRevenueIdr > 0
                        ? `${((monthlyPerformance.totalGrossProfitIdr / monthlyPerformance.totalRevenueIdr) * 100).toFixed(1)}%`
                        : '0.0%'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(monthlyPerformance.totalOperatingExpensesIdr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#D9AA32]">
                      {formatCurrency(monthlyPerformance.totalNetIncomeIdr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(monthlyPerformance.totalPoIdr)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(monthlyPerformance.totalSoIdr)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}

            {activeReport === 'vat_reconciliation' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua baris PPN"
                      />
                    </th>
                    <th className="py-3 px-3">Tanggal</th>
                    <th className="py-3 px-3">No. Dokumen</th>
                    <th className="py-3 px-3">No. Faktur Pajak</th>
                    <th className="py-3 px-3">Jenis</th>
                    <th className="py-3 px-3">Partner</th>
                    <th className="py-3 px-3 text-right">DPP (IDR)</th>
                    <th className="py-3 px-4 text-right">
                      PPN {companyIsPkp ? `${effectiveTaxRate}%` : '(Non-PKP 0%)'} (IDR)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vatSummary.details.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada dokumen pajak pada periode yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    (pagedReport?.items as typeof vatSummary.details | undefined || vatSummary.details).map((d) => (
                      <tr
                        key={d.id}
                        className={rowSelection.isSelected(`vat:${d.id}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/5'}
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={rowSelection.isSelected(`vat:${d.id}`)}
                            onChange={() => rowSelection.toggleOne(`vat:${d.id}`)}
                            ariaLabel={`Pilih dokumen pajak ${d.docNumber}`}
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">{d.date}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0B1B3A] dark:text-slate-100">{d.docNumber}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{d.taxInvoiceNumber || '-'}</td>
                        <td className="py-2.5 px-3">
                          <StatusLabel
                            status={d.type}
                            tone={
                              d.type === 'PPN_KELUARAN'
                                ? 'warning'
                                : d.type === 'PPN_MASUKAN'
                                ? 'info'
                                : 'neutral'
                            }
                          />
                        </td>
                        <td className="py-2.5 px-3">{d.counterpartyName}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(d.dppIdr)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(d.vatIdr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {activeReport === 'budget_vs_actual' && (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-[#10213F] border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-none">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <SelectCheckbox
                        checked={rowSelection.allVisibleSelected}
                        indeterminate={rowSelection.someVisibleSelected}
                        onChange={rowSelection.toggleAllVisible}
                        ariaLabel="Pilih semua periode budget"
                      />
                    </th>
                    <th className="py-3 px-3">Periode</th>
                    <th className="py-3 px-3 text-right">Target Omzet</th>
                    <th className="py-3 px-3 text-right">Aktual Omzet</th>
                    <th className="py-3 px-3 text-right">Capaian %</th>
                    <th className="py-3 px-3 text-right">Max / Aktual HPP</th>
                    <th className="py-3 px-3 text-right">Max / Aktual OpEx</th>
                    <th className="py-3 px-3 text-right">Target Laba</th>
                    <th className="py-3 px-4 text-right">Aktual Laba</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {budgetRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada target budget bulanan yang ditetapkan.
                      </td>
                    </tr>
                  ) : (
                    (pagedReport?.items as typeof budgetRows | undefined || budgetRows).map((b) => (
                      <tr
                        key={b.periodKey}
                        className={rowSelection.isSelected(`bdg:${b.periodKey}`) ? 'bg-[#EFF5FB]/70 dark:bg-[#10213F]' : 'hover:bg-[#F4F7FB] dark:hover:bg-white/5'}
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <SelectCheckbox
                            checked={rowSelection.isSelected(`bdg:${b.periodKey}`)}
                            onChange={() => rowSelection.toggleOne(`bdg:${b.periodKey}`)}
                            ariaLabel={`Pilih budget ${b.monthLabel}`}
                          />
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#0B1B3A] dark:text-slate-100">{b.monthLabel}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(b.targetRevenueIdr)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#154C7E] dark:text-sky-300">
                          {formatCurrency(b.actualRevenueIdr)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                          {b.revenueAttainmentPercent.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatCurrency(b.actualCogsIdr)} / {formatCurrency(b.maxCogsIdr)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatCurrency(b.actualOpexIdr)} / {formatCurrency(b.maxOpexIdr)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatCurrency(b.targetNetIncomeIdr)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                            b.actualNetIncomeIdr >= b.targetNetIncomeIdr ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {formatCurrency(b.actualNetIncomeIdr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
          {pagedReport && (
            <div className="px-4 pb-4">
              <TablePaginationBar
                totalItems={pagedReport.totalItems}
                currentPage={pagedReport.currentPage}
                totalPages={pagedReport.totalPages}
                pageSize={pagedReport.pageSize}
                startIndex={pagedReport.startIndex}
                endIndex={pagedReport.endIndex}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
