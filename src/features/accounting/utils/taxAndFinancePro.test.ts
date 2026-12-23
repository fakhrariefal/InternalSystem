import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoMatchBankStatements,
  buildEbupotCsv,
  buildEfakturKeluaranCsv,
  calculateWithholdingTax,
  computeFxRevaluation,
  computeMonthlyDepreciation,
  formatNsfpNumber,
  parseBankStatementCsv,
} from './taxAndFinancePro';

test('formatNsfpNumber and buildEfakturKeluaranCsv produce valid DJP schema rows', () => {
  assert.equal(formatNsfpNumber('010.004-26.', 123), '010.004-26.00000123');
  const res = buildEfakturKeluaranCsv({
    invoices: [
      {
        id: 'inv1',
        invoiceNumber: 'INV-2026-001',
        ledgerType: 'AR',
        counterpartyId: 'c1',
        counterpartyName: 'PT Buyer Jaya',
        referenceOrderId: 'so1',
        referenceOrderNumber: 'SO-2026-001',
        currency: 'IDR',
        exchangeRate: 1,
        totalAmount: 11100000,
        paidAmount: 0,
        balanceDue: 11100000,
        status: 'UNPAID',
        issueDate: '2026-12-10',
        dueDate: '2027-01-10',
        payments: [],
        createdBy: 'u1',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ],
    customers: [
      {
        id: 'c1',
        code: 'CUS-001',
        name: 'PT Buyer Jaya',
        npwp: '01.234.567.8-901.000',
        address: 'Jakarta Selatan',
        contactPerson: 'Budi',
        phone: '0812',
        email: 'a@b.co.id',
        paymentScheme: 'CBD',
        creditLimit: 50000000,
        paymentTermDays: 0,
        active: true,
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    nsfpMap: { inv1: '010.004-26.00000123' },
    taxRatePercent: 11,
    exchangeRateUsdIdr: 16250,
  });
  assert.equal(res.rowCount, 1);
  assert.equal(res.totalDppIdr, 10000000);
  assert.equal(res.totalPpnIdr, 1100000);
  assert.ok(res.csv.includes('FK,01,0,0100042600000'));
  assert.ok(res.csv.includes('OF,SO-2026-001'));
});

test('calculateWithholdingTax applies NPWP and Non-NPWP multiplier and builds e-Bupot CSV', () => {
  const npwp = calculateWithholdingTax({ taxType: 'PPH23', taxBaseIdr: 10000000, hasNpwp: true });
  assert.equal(npwp.effectiveRatePct, 2);
  assert.equal(npwp.taxAmountIdr, 200000);
  assert.equal(npwp.netPayableIdr, 9800000);

  const nonNpwp = calculateWithholdingTax({ taxType: 'PPH23', taxBaseIdr: 10000000, hasNpwp: false });
  assert.equal(nonNpwp.effectiveRatePct, 4);
  assert.equal(nonNpwp.taxAmountIdr, 400000);

  const csv = buildEbupotCsv([
    {
      id: 'w1',
      bupotNumber: 'BP-2026-0001',
      invoiceNumber: 'BILL-001',
      supplierName: 'PT Ekspedisi',
      taxType: 'PPH23',
      hasNpwp: true,
      taxBaseIdr: 10000000,
      ratePercent: 2,
      taxAmountIdr: 200000,
      netPayableIdr: 9800000,
      taxPeriod: '2026-12',
      status: 'ISSUED',
      createdAt: '',
    },
  ]);
  assert.ok(csv.includes('BP-2026-0001'));
});

test('parseBankStatementCsv and autoMatchBankStatements match AR credits by invoice number and amount', () => {
  const parsed = parseBankStatementCsv(
    'Tanggal,Keterangan,Nominal,Tipe,Ref\n2026-12-20,TRSF INV-2026-001 PT BUYER,11100000,CR,REF99',
    'BCA'
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].direction, 'CREDIT');
  assert.equal(parsed[0].amountIdr, 11100000);

  const matched = autoMatchBankStatements(
    [{ id: 'b1', ...parsed[0] }],
    [
      {
        id: 'inv1',
        invoiceNumber: 'INV-2026-001',
        ledgerType: 'AR',
        counterpartyId: 'c1',
        counterpartyName: 'PT BUYER',
        referenceOrderId: 'so1',
        referenceOrderNumber: 'SO-1',
        currency: 'IDR',
        exchangeRate: 1,
        totalAmount: 11100000,
        paidAmount: 0,
        balanceDue: 11100000,
        status: 'UNPAID',
        issueDate: '2026-12-01',
        dueDate: '2026-12-30',
        payments: [],
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    16250
  );
  assert.equal(matched[0].matchStatus, 'AUTO_SUGGESTED');
  assert.equal(matched[0].matchedInvoiceNumber, 'INV-2026-001');
});

test('computeMonthlyDepreciation and computeFxRevaluation compute accurate values', () => {
  const dep = computeMonthlyDepreciation({
    id: 'fa1',
    assetCode: 'AST-1',
    name: 'Laptop',
    category: 'IT & Elektronik',
    acquisitionDate: '2026-01-01',
    acquisitionCostIdr: 24000000,
    residualValueIdr: 0,
    usefulLifeMonths: 24,
    accumulatedDepreciationIdr: 0,
    status: 'ACTIVE',
  });
  assert.equal(dep, 1000000);

  const fx = computeFxRevaluation(
    [
      {
        id: 'inv_usd',
        invoiceNumber: 'INV-USD-1',
        ledgerType: 'AR',
        counterpartyId: 'c1',
        counterpartyName: 'Global Corp',
        referenceOrderId: 'so1',
        referenceOrderNumber: 'SO-1',
        currency: 'USD',
        exchangeRate: 16000,
        totalAmount: 1000,
        paidAmount: 0,
        balanceDue: 1000,
        status: 'UNPAID',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        payments: [],
        createdBy: 'u1',
        createdAt: '',
        updatedAt: '',
      },
    ],
    16500
  );
  assert.equal(fx.totalGainLossIdr, 500000);
});
