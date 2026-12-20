import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppNotification, AuditLog, Product, PurchaseOrder, SalesOrder } from '../../../models/types';
import {
  buildDashboardActivityFeed,
  buildRecentOrdersList,
  computeRelativeBarWidthPercent,
  formatRelativeTime,
} from './dashboardHelpers';

test('buildRecentOrdersList merges PO and SO newest-first and converts USD to IDR', () => {
  const pos = [
    {
      id: 'po-1',
      poNumber: 'PO-001',
      supplierName: 'Vendor Alpha',
      totalAmount: 100,
      currency: 'USD',
      exchangeRate: 16000,
      status: 'Ordered',
      createdAt: '2026-12-10T09:00:00Z',
    },
  ] as PurchaseOrder[];

  const sos = [
    {
      id: 'so-1',
      soNumber: 'SO-001',
      customerName: 'PT Maju Jaya',
      totalAmount: 5_000_000,
      currency: 'IDR',
      status: 'Confirmed',
      createdAt: '2026-12-12T10:00:00Z',
    },
  ] as SalesOrder[];

  const list = buildRecentOrdersList({
    purchaseOrders: pos,
    salesOrders: sos,
    usdToIdrRate: 16250,
    limit: 5,
  });

  assert.equal(list.length, 2);
  assert.equal(list[0].code, 'SO-001');
  assert.equal(list[0].orderType, 'SO');
  assert.equal(list[0].amountIdr, 5_000_000);
  assert.equal(list[1].code, 'PO-001');
  assert.equal(list[1].orderType, 'PO');
  assert.equal(list[1].amountIdr, 1_600_000);
});

test('buildRecentOrdersList respects purchasing/sales module access flags', () => {
  const pos = [{ id: 'po-1', poNumber: 'PO-1', totalAmount: 1000, currency: 'IDR', status: 'Draft', createdAt: '2026-12-01' }] as PurchaseOrder[];
  const sos = [{ id: 'so-1', soNumber: 'SO-1', totalAmount: 2000, currency: 'IDR', status: 'Draft', createdAt: '2026-12-02' }] as SalesOrder[];

  const onlySo = buildRecentOrdersList({
    purchaseOrders: pos,
    salesOrders: sos,
    usdToIdrRate: 16000,
    canAccessPurchasing: false,
    canAccessSales: true,
  });
  assert.equal(onlySo.length, 1);
  assert.equal(onlySo[0].orderType, 'SO');
});

test('formatRelativeTime formats Indonesian and English timestamps cleanly', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  assert.equal(formatRelativeTime('2026-12-20T11:59:30Z', 'id', now), 'Baru saja');
  assert.equal(formatRelativeTime('2026-12-20T11:59:30Z', 'en', now), 'Just now');
  assert.equal(formatRelativeTime('2026-12-20T11:45:00Z', 'id', now), '15 mnt lalu');
  assert.equal(formatRelativeTime('2026-12-20T11:45:00Z', 'en', now), '15m ago');
  assert.equal(formatRelativeTime('2026-12-20T09:00:00Z', 'id', now), '3 jam lalu');
  assert.equal(formatRelativeTime('2026-12-18T12:00:00Z', 'en', now), '2d ago');
});

test('buildDashboardActivityFeed prioritizes alerts, filters restricted modules, and respects limit', () => {
  const notifications: AppNotification[] = [
    {
      id: 'n1',
      title: 'Invoice Paid',
      message: 'INV-001 settled',
      severity: 'info',
      linkModule: 'accounting',
      createdAt: '2026-12-20T11:00:00Z',
    },
    {
      id: 'n2',
      title: 'Restricted System Note',
      message: 'Hidden',
      severity: 'warning',
      linkModule: 'system',
      createdAt: '2026-12-20T11:50:00Z',
    },
  ];
  const auditLogs: AuditLog[] = [
    {
      id: 'a1',
      module: 'sales',
      action: 'APPROVE',
      targetLabel: 'SO-2026-01',
      actorId: 'u1',
      actorRole: 'Manager',
      createdAt: '2026-12-20T11:30:00Z',
    },
  ];
  const lowStockProducts = [
    { id: 'p1', sku: 'SKU-01', name: 'Safety Helmet', updatedAt: '2026-12-20T10:00:00Z' },
  ] as Product[];

  const feed = buildDashboardActivityFeed({
    notifications,
    auditLogs,
    lowStockProducts,
    overduePos: [],
    canAccessModule: (m) => m !== 'system',
    lang: 'en',
    limit: 3,
  });

  assert.equal(feed.length, 3);
  assert.equal(feed[0].source, 'stock');
  assert.equal(feed[1].id, 'audit-a1');
  assert.equal(feed[2].id, 'notif-n1');
});

test('computeRelativeBarWidthPercent clamps cleanly between 6 and 100 for positive values', () => {
  assert.equal(computeRelativeBarWidthPercent(0, 100), 0);
  assert.equal(computeRelativeBarWidthPercent(100, 0), 0);
  assert.equal(computeRelativeBarWidthPercent(1, 1000), 6);
  assert.equal(computeRelativeBarWidthPercent(500, 1000), 50);
  assert.equal(computeRelativeBarWidthPercent(1200, 1000), 100);
});
