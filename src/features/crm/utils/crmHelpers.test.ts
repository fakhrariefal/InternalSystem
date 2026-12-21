import test from 'node:test';
import assert from 'node:assert/strict';
import type { AccountingInvoice, CrmActivity, CrmLead, Customer, SalesOrder } from '../../../models/types';
import {
  buildCrmAnalytics,
  buildCustomer360Summaries,
  buildLeadWhatsappUrl,
  buildNextLeadCode,
  classifyFollowUpBucket,
  computeCrmPipelineSummary,
  filterCrmLeads,
  normalizeWhatsappPhone,
  validateStageTransition,
} from './crmHelpers';

const sampleLeads: CrmLead[] = [
  {
    id: 'l1',
    leadCode: 'CRM-2026-0001',
    companyName: 'PT Sinar Baja',
    contactName: 'Budi Santoso',
    phone: '0812-3456-7890',
    email: 'budi@sinarbaja.co.id',
    source: 'CATALOG_RFQ',
    stage: 'NEW',
    estimatedValueIdr: 50000000,
    probabilityPercent: 15,
    ownerId: 'u1',
    ownerName: 'Rina Sales',
    items: [{ id: 'i1', sku: 'PPE-HLM-001', name: 'Helm Proyek', qty: 100 }],
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
  },
  {
    id: 'l2',
    leadCode: 'CRM-2026-0002',
    companyName: 'PT Karya Elektrik',
    contactName: 'Siti',
    source: 'WHATSAPP',
    stage: 'NEGOTIATION',
    estimatedValueIdr: 100000000,
    probabilityPercent: 80,
    ownerId: 'u1',
    ownerName: 'Rina Sales',
    items: [],
    createdAt: '2026-12-02T08:00:00Z',
    updatedAt: '2026-12-03T08:00:00Z',
  },
  {
    id: 'l3',
    leadCode: 'CRM-2026-0003',
    companyName: 'PT Jaya Mandiri',
    contactName: 'Andi',
    source: 'REFERRAL',
    stage: 'WON',
    estimatedValueIdr: 80000000,
    probabilityPercent: 100,
    ownerId: 'u2',
    ownerName: 'Dodi Manager',
    items: [],
    createdAt: '2026-11-20T08:00:00Z',
    updatedAt: '2026-12-05T08:00:00Z',
  },
  {
    id: 'l4',
    leadCode: 'CRM-2026-0004',
    companyName: 'PT Mitra Proyek',
    contactName: 'Tono',
    source: 'OUTBOUND',
    stage: 'LOST',
    estimatedValueIdr: 60000000,
    probabilityPercent: 0,
    lostReason: 'Harga terlalu tinggi / kalah kompetitor',
    ownerId: 'u1',
    ownerName: 'Rina Sales',
    items: [],
    createdAt: '2026-11-10T08:00:00Z',
    updatedAt: '2026-11-29T08:00:00Z',
  },
];

const sampleActivities: CrmActivity[] = [
  {
    id: 'a1',
    leadId: 'l1',
    activityType: 'WHATSAPP',
    summary: 'Follow up RFQ helm',
    followUpDate: '2026-12-10',
    completed: false,
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'a2',
    leadId: 'l2',
    activityType: 'CALL',
    summary: 'Konfirmasi diskon final',
    followUpDate: '2026-12-20',
    completed: false,
    createdAt: '2026-12-05T09:00:00Z',
    updatedAt: '2026-12-05T09:00:00Z',
  },
  {
    id: 'a3',
    leadId: 'l2',
    activityType: 'EMAIL',
    summary: 'Kirim revisi penawaran',
    followUpDate: '2026-12-25',
    completed: false,
    createdAt: '2026-12-06T09:00:00Z',
    updatedAt: '2026-12-06T09:00:00Z',
  },
  {
    id: 'a4',
    leadId: 'l3',
    activityType: 'MEETING',
    summary: 'Closing PO',
    followUpDate: '2026-12-05',
    completed: true,
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
  },
];

test('computeCrmPipelineSummary calculates open, weighted, won, win rate, and follow-up buckets', () => {
  const summary = computeCrmPipelineSummary(sampleLeads, sampleActivities, '2026-12-20');
  assert.equal(summary.totalLeads, 4);
  assert.equal(summary.openCount, 2);
  assert.equal(summary.wonCount, 1);
  assert.equal(summary.lostCount, 1);
  assert.equal(summary.openPipelineValueIdr, 150000000);
  assert.equal(summary.weightedPipelineValueIdr, 87500000);
  assert.equal(summary.wonValueIdr, 80000000);
  assert.equal(summary.winRatePercent, 50);
  assert.equal(summary.newRfqInboxCount, 1);
  assert.equal(summary.overdueFollowUps, 1);
  assert.equal(summary.dueTodayFollowUps, 1);
  assert.equal(summary.upcomingFollowUps, 1);
  assert.equal(summary.totalDueFollowUps, 2);
});

test('validateStageTransition requires lostReason when closing as LOST', () => {
  assert.equal(validateStageTransition('LOST', '').valid, false);
  assert.equal(validateStageTransition('LOST', 'no').valid, false);
  assert.equal(validateStageTransition('LOST', 'Kalah harga').valid, true);
  assert.equal(validateStageTransition('WON', '').valid, true);
});

test('buildNextLeadCode increments sequence cleanly for the given year', () => {
  assert.equal(buildNextLeadCode([], 2026), 'CRM-2026-0001');
  assert.equal(
    buildNextLeadCode(['CRM-2026-0001', 'CRM-2026-0014', 'CRM-2025-0099'], 2026),
    'CRM-2026-0015'
  );
});

test('normalizeWhatsappPhone and buildLeadWhatsappUrl handle Indonesian numbers', () => {
  assert.equal(normalizeWhatsappPhone('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWhatsappPhone('+62 812 3456 7890'), '6281234567890');
  const url = buildLeadWhatsappUrl(sampleLeads[0]);
  assert.ok(url.startsWith('https://wa.me/6281234567890?text='));
});

test('classifyFollowUpBucket classifies overdue, today, upcoming, and completed accurately', () => {
  assert.equal(classifyFollowUpBucket(sampleActivities[0], '2026-12-20'), 'OVERDUE');
  assert.equal(classifyFollowUpBucket(sampleActivities[1], '2026-12-20'), 'TODAY');
  assert.equal(classifyFollowUpBucket(sampleActivities[2], '2026-12-20'), 'UPCOMING');
  assert.equal(classifyFollowUpBucket(sampleActivities[3], '2026-12-20'), 'COMPLETED');
});

test('filterCrmLeads matches sku, company, source, and owner filters', () => {
  assert.equal(filterCrmLeads(sampleLeads, { search: 'ppe-hlm' }).length, 1);
  assert.equal(filterCrmLeads(sampleLeads, { source: 'CATALOG_RFQ' }).length, 1);
  assert.equal(filterCrmLeads(sampleLeads, { ownerId: 'u1', stage: 'NEGOTIATION' }).length, 1);
});

test('buildCustomer360Summaries computes revenue, open AR, overdue AR, and dormant alerts', () => {
  const customers: Customer[] = [
    {
      id: 'c1',
      code: 'CUS-001',
      name: 'PT Aktif Jaya',
      creditLimit: 500000000,
      paymentTermDays: 30,
      active: true,
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'c2',
      code: 'CUS-002',
      name: 'PT Dormant Lama',
      creditLimit: 300000000,
      paymentTermDays: 30,
      active: true,
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
  ];
  const salesOrders = [
    { id: 'so1', soNumber: 'SO-1', customerId: 'c1', warehouseId: 'w1', currency: 'IDR', status: 'Completed', items: [], totalAmount: 40000000, createdBy: 'u1', createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z' },
    { id: 'so2', soNumber: 'SO-2', customerId: 'c2', warehouseId: 'w1', currency: 'IDR', status: 'Completed', items: [], totalAmount: 25000000, createdBy: 'u1', createdAt: '2026-09-15T00:00:00Z', updatedAt: '2026-09-15T00:00:00Z' },
    { id: 'so3', soNumber: 'SO-3', customerId: 'c2', warehouseId: 'w1', currency: 'USD', status: 'Cancelled', items: [], totalAmount: 99999, createdBy: 'u1', createdAt: '2026-12-18T00:00:00Z', updatedAt: '2026-12-18T00:00:00Z' },
  ] as SalesOrder[];
  const invoices = [
    { id: 'inv1', invoiceNumber: 'INV-1', ledgerType: 'AR', counterpartyId: 'c1', currency: 'IDR', totalAmount: 40000000, paidAmount: 15000000, dueDate: '2026-12-01', status: 'Partial', payments: [], createdBy: 'u1', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' },
  ] as unknown as AccountingInvoice[];

  const result = buildCustomer360Summaries({
    customers,
    salesOrders,
    salesQuotations: [],
    invoices,
    leads: sampleLeads,
    activities: sampleActivities,
    exchangeRateUsdIdr: 16250,
    dormantDays: 45,
    todayIso: '2026-12-20',
  });

  // Dormant customer sorted first so sales notices immediately
  assert.equal(result[0].customer.id, 'c2');
  assert.equal(result[0].isDormant, true);
  assert.equal(result[0].daysSinceLastOrder, 96);
  assert.equal(result[0].totalRevenueIdr, 25000000);

  assert.equal(result[1].customer.id, 'c1');
  assert.equal(result[1].isDormant, false);
  assert.equal(result[1].openArIdr, 25000000);
  assert.equal(result[1].overdueArIdr, 25000000);
});

test('buildCrmAnalytics groups stages, lost reasons, owners, and sources', () => {
  const analytics = buildCrmAnalytics(sampleLeads);
  assert.equal(analytics.byStage.length, 6);
  assert.equal(analytics.lostReasons.length, 1);
  assert.equal(analytics.lostReasons[0].reason, 'Harga terlalu tinggi / kalah kompetitor');
  assert.equal(analytics.byOwner[0].ownerName, 'Dodi Manager');
  assert.equal(analytics.byOwner[0].wonValueIdr, 80000000);
});
