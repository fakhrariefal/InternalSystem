import ExcelJS from 'exceljs';
import {
  formatCurrency,
  getEffectiveTaxRatePercent,
  isCompanyPkp,
  type BalanceSheetSummary,
  type IncomeStatementSummary,
  type MonthlyPerformanceSummary,
  type VatReconciliationSummary,
} from '../models/erpLogic';
import type { PdfHeaderStyle } from '../models/pdfHelpers';
import {
  buildBalanceSheetPrintDoc,
  buildBuyerRegistrationPrintDoc,
  buildExecutiveBoardPrintDoc,
  buildIncomeStatementPrintDoc,
  buildMonthlyPerformancePrintDoc,
  buildPaymentReceiptPrintDoc,
  buildPurchaseOrderPrintDoc,
  buildSalesInvoicePrintDoc,
  buildSalesOrderPrintDoc,
  buildSalesQuotationPrintDoc,
  buildSupplierRegistrationPrintDoc,
  buildSuratJalanPrintDoc,
  buildTableReportPrintDoc,
  buildVendorRfqPrintDoc,
  terbilangIdLocal,
  type ExecutiveBoardPrintInput,
} from '../models/printDocumentModel';
import type {
  AccountingInvoice,
  CompanySettings,
  Customer,
  InventoryBatch,
  InvoicePayment,
  Product,
  PurchaseOrder,
  SalesOrder,
  SalesQuotation,
  StockMovement,
  Supplier,
  VendorRfq,
  Warehouse,
} from '../models/types';
import { exportPrintableDocumentToPdf } from './pdfEngine';

export function terbilangId(n: number): string {
  return terbilangIdLocal(n);
}

function escapeCsvCell(val: string | number | undefined | null): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportTableToCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function normalizeExcelSheetName(sheetName: string): string {
  const sanitized = (sheetName || 'Sheet')
    .replace(/[\\/*?:[\]]/g, ' ')
    .trim();
  return (sanitized || 'Sheet').slice(0, 31);
}

export async function buildExcelWorkbookBuffer(
  sheetName: string,
  rows: Record<string, string | number>[]
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Domestiq Hub System';
  workbook.created = new Date();
  const worksheet = workbook.addWorksheet(normalizeExcelSheetName(sheetName));

  const columns: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key);
    }
  }

  if (columns.length > 0) {
    worksheet.columns = columns.map((key) => ({
      header: key,
      key,
      width: Math.min(48, Math.max(14, key.length + 4)),
    }));
    worksheet.getRow(1).font = { bold: true };
    for (const row of rows) {
      worksheet.addRow(row);
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  if (buffer instanceof ArrayBuffer) {
    return buffer;
  }
  const bytes = new Uint8Array(buffer);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export async function exportTableToExcel(
  filename: string,
  sheetName: string,
  rows: Record<string, string | number>[]
): Promise<void> {
  const arrayBuffer = await buildExcelWorkbookBuffer(sheetName, rows);
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${filename}.xlsx`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const DEFAULT_FALLBACK_COMPANY: CompanySettings = {
  id: 'company',
  companyName: 'PT Domestiq Hub Indonesia',
  tagline: 'Internal Procurement, Inventory & Accounting System',
  address: 'Jakarta, Indonesia',
  phone: '-',
  email: '-',
  npwp: '-',
  bankName: 'Bank Mandiri (KCP Sunter Danau)',
  bankAccountNumber: '120-0088-771290-8',
  bankAccountHolder: 'PT Domestiq Hub Indonesia',
  managerApprovalLimitIdr: 25000000,
  defaultExchangeRateUsdIdr: 16200,
  isPkp: false,
  taxRatePercent: 11,
  updatedBy: '',
  updatedAt: '',
};

export async function exportTableToPdf(params: {
  filename: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number)[][];
  company?: CompanySettings;
  orientation?: 'landscape' | 'portrait';
  headerStyle?: PdfHeaderStyle;
}): Promise<void> {
  const company = params.company || DEFAULT_FALLBACK_COMPANY;
  const docData = buildTableReportPrintDoc({
    documentTitle: params.title.toUpperCase(),
    documentNumber: params.filename.toUpperCase(),
    filenameBase: params.filename,
    subtitle: params.subtitle,
    company,
    orientation: params.orientation,
    headerStyle: params.headerStyle,
    columns: params.headers.map((header) => ({ header, align: 'left' })),
    rows: params.rows.map((r) => r.map((c) => String(c ?? '-'))),
  });
  await exportPrintableDocumentToPdf(docData, params.headerStyle);
}

export async function exportIncomeStatementPdf(
  summary: IncomeStatementSummary,
  company: CompanySettings,
  periodLabel: string,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildIncomeStatementPrintDoc(summary, company, periodLabel);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportBalanceSheetPdf(
  summary: BalanceSheetSummary,
  company: CompanySettings,
  periodLabel: string,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildBalanceSheetPrintDoc(summary, company, periodLabel);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportMonthlyPerformancePdf(
  summary: MonthlyPerformanceSummary,
  company: CompanySettings,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildMonthlyPerformancePrintDoc(summary, company);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportPurchaseOrderPdf(
  po: PurchaseOrder,
  company: CompanySettings,
  supplier?: Supplier,
  warehouse?: Warehouse,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildPurchaseOrderPrintDoc(po, company, supplier, warehouse);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export function exportPurchaseOrderCsv(po: PurchaseOrder): void {
  exportTableToCsv(
    po.poNumber,
    [
      'No PO',
      'Tanggal',
      'Supplier',
      'Gudang',
      'Status',
      'Mata Uang',
      'SKU',
      'Nama Barang',
      'Satuan',
      'Qty Order',
      'Qty Diterima',
      'Harga Satuan',
      'Total Baris',
    ],
    po.items.map((item) => [
      po.poNumber,
      (po.createdAt || '').slice(0, 10),
      po.supplierName || po.supplierId,
      po.warehouseName || po.warehouseId,
      po.status,
      po.currency,
      item.sku,
      item.productName,
      item.uomCode,
      item.qty,
      item.fulfilledQty,
      item.unitPrice,
      item.lineTotal,
    ])
  );
}

export async function exportSalesOrderPdf(
  so: SalesOrder,
  company: CompanySettings,
  customer?: Customer,
  warehouse?: Warehouse,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildSalesOrderPrintDoc(so, company, customer, warehouse);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export function exportSalesOrderCsv(so: SalesOrder): void {
  exportTableToCsv(
    so.soNumber,
    [
      'No SO',
      'Tanggal',
      'Customer',
      'Gudang',
      'Status',
      'Jatuh Tempo',
      'Invoice',
      'Mata Uang',
      'SKU',
      'Nama Barang',
      'Satuan',
      'Qty Order',
      'Terkirim',
      'Harga Satuan',
      'Total Baris',
    ],
    so.items.map((item) => [
      so.soNumber,
      (so.createdAt || '').slice(0, 10),
      so.customerName || so.customerId,
      so.warehouseName || so.warehouseId,
      so.status,
      so.dueDate || '-',
      so.invoiceNumber || '-',
      so.currency,
      item.sku,
      item.productName,
      item.uomCode,
      item.qty,
      item.fulfilledQty,
      item.unitPrice,
      item.lineTotal,
    ])
  );
}

export async function exportSuratJalanPdf(
  so: SalesOrder,
  company: CompanySettings,
  customer?: Customer,
  warehouse?: Warehouse,
  movement?: StockMovement,
  products: Product[] = [],
  batches: InventoryBatch[] = [],
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildSuratJalanPrintDoc(
    so,
    company,
    customer,
    warehouse,
    movement,
    products,
    batches
  );
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export function exportSuratJalanCsv(so: SalesOrder, movement?: StockMovement): void {
  const sjNumber = movement
    ? `SJ-${movement.movementNumber}`
    : `SJ-${so.soNumber.replace(/^SO-/, '')}`;

  const rows = movement
    ? [
        [
          sjNumber,
          so.soNumber,
          (movement.createdAt || '').slice(0, 10),
          so.customerName || so.customerId,
          movement.warehouseName || so.warehouseName || so.warehouseId,
          movement.productSku || '-',
          movement.productName || '-',
          so.items.find((i) => i.productId === movement.productId)?.uomCode || 'Unit',
          Math.abs(movement.quantityDelta),
          movement.notes || '-',
        ],
      ]
    : so.items.map((it) => [
        sjNumber,
        so.soNumber,
        (so.updatedAt || so.createdAt || '').slice(0, 10),
        so.customerName || so.customerId,
        so.warehouseName || so.warehouseId,
        it.sku,
        it.productName,
        it.uomCode,
        it.fulfilledQty > 0 ? it.fulfilledQty : it.qty,
        so.notes || '-',
      ]);

  exportTableToCsv(
    sjNumber,
    [
      'No Surat Jalan',
      'Referensi SO',
      'Tanggal Kirim',
      'Customer',
      'Gudang Asal',
      'SKU',
      'Nama Barang',
      'Satuan',
      'Qty Dikirim',
      'Catatan',
    ],
    rows
  );
}

export async function exportExecutiveBoardPdf(
  params: ExecutiveBoardPrintInput & { headerStyle?: PdfHeaderStyle }
): Promise<void> {
  const docData = buildExecutiveBoardPrintDoc(params);
  await exportPrintableDocumentToPdf(docData, params.headerStyle);
}

export async function exportSalesQuotationPdf(
  qt: SalesQuotation,
  company: CompanySettings,
  customer?: Customer,
  warehouse?: Warehouse,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildSalesQuotationPrintDoc(qt, company, customer, warehouse);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportVendorRfqPdf(
  rfq: VendorRfq,
  company: CompanySettings,
  suppliers: Supplier[] = [],
  warehouse?: Warehouse,
  targetSupplier?: Supplier,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildVendorRfqPrintDoc(rfq, company, suppliers, warehouse, targetSupplier);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportSalesInvoicePdf(
  invoice: AccountingInvoice,
  company: CompanySettings,
  customer?: Customer,
  relatedSo?: SalesOrder,
  supplier?: Supplier,
  relatedPo?: PurchaseOrder,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildSalesInvoicePrintDoc(
    invoice,
    company,
    customer,
    relatedSo,
    supplier,
    relatedPo
  );
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportPaymentReceiptPdf(
  invoice: AccountingInvoice,
  payment: InvoicePayment,
  company: CompanySettings,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildPaymentReceiptPrintDoc(invoice, payment, company);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportSupplierRegistrationPdf(
  supplier: Supplier,
  company: CompanySettings,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildSupplierRegistrationPrintDoc(supplier, company);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportBuyerRegistrationPdf(
  customer: Customer,
  company: CompanySettings,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const docData = buildBuyerRegistrationPrintDoc(customer, company);
  await exportPrintableDocumentToPdf(docData, headerStyle);
}

export async function exportVatReconciliationPdf(
  summary: VatReconciliationSummary,
  company: CompanySettings,
  headerStyle?: PdfHeaderStyle
): Promise<void> {
  const companyIsPkp = isCompanyPkp(company);
  const ratePct = getEffectiveTaxRatePercent(company);
  await exportTableToPdf({
    filename: `DomestiqHub_Rekap_PPN_${summary.periodMonthKey || 'ALL'}`,
    title: `Laporan Rekonsiliasi PPN Masukan vs Keluaran (${companyIsPkp ? `PKP ${ratePct}%` : 'Non-PKP 0%'}) — Periode ${summary.periodMonthKey}`,
    subtitle: `Net PPN (${summary.statusLabel}): ${formatCurrency(Math.abs(summary.netVatPayableIdr), 'IDR')} | NPWP: ${company.npwp || '-'}`,
    headers: ['Tanggal', 'No. Dokumen', 'Faktur Pajak', 'Jenis', 'Partner', 'DPP (IDR)', 'PPN (IDR)'],
    rows: [
      ...summary.details.map((d) => [
        d.date,
        d.docNumber,
        d.taxInvoiceNumber || '-',
        d.type,
        d.counterpartyName,
        formatCurrency(d.dppIdr),
        formatCurrency(d.vatIdr),
      ]),
      [
        '-',
        'RINGKASAN',
        '-',
        summary.statusLabel,
        'PPN Keluaran Netto - PPN Masukan Netto',
        '-',
        formatCurrency(summary.netVatPayableIdr),
      ],
    ],
    company,
    orientation: 'landscape',
    headerStyle,
  });
}
