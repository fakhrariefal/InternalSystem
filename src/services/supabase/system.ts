import type { User as SupabaseUser } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import {
  buildPublicCompanyProfile,
  loadPublicCatalogCache,
  type PublicCatalogSnapshot,
} from '../../models/catalogModel';
import { sanitizeAuthProfileFields } from '../../models/erpLogic';
import {
  parseExecutiveSummaryRpcResult,
  type DatabaseResetChallenge,
  type ExecutiveSummaryResult,
} from '../../models/executiveSummary';
import { normalizeUserRole } from '../../models/rbac';
import { createEmptyErpState, createInitialSeedState } from '../../models/seedData';
import { remapSeedStateForCompany } from '../../models/seedRemapper';
import type {
  AppNotification,
  ApprovalDocumentType,
  ApprovalRequest,
  ApprovalRequestStatus,
  ApprovalRule,
  ApprovalRuleTriggerType,
  ApprovalTriggerReason,
  AuditChangedFieldValue,
  AuditLog,
  CatalogBrand,
  CompanySettings,
  DeliveryOrderItem,
  ErpState,
  GoodsReceiptItem,
  InvoicePayment,
  LandedCostAllocation,
  OrderLog,
  UserProfile,
} from '../../models/types';
import { logger } from '../../utils/logger';
import {
  mapAccountingPeriodRow,
  mapBudgetRow,
  mapCoaRow,
  mapGlDeterminationRow,
  mapInvoicePaymentRow,
  mapInvoiceRow,
  mapJournalRow,
  mapPeriodClosingRow,
} from './accounting';
import {
  mapBatchRow,
  mapInventoryCostLayerRow,
  mapStockMovementRow,
} from './inventory';
import {
  mapCatalogCategoryRow,
  mapCatalogItemRow,
  mapCategoryRow,
  mapCompanyRow,
  mapCustomerRow,
  mapProductRow,
  mapProfileRow,
  mapSupplierRow,
  mapUomRow,
  mapWarehouseRow,
} from './master';
import {
  mapGoodsReceiptItemRow,
  mapGoodsReceiptRow,
  mapLandedCostAllocationRow,
  mapLandedCostRow,
  mapPoLogRow,
  mapPoRow,
  mapRfqRow,
} from './procurement';
import {
  mapDeliveryOrderItemRow,
  mapDeliveryOrderRow,
  mapGoodsReturnRow,
  mapQuotationRow,
  mapSoRow,
} from './sales';
import {
  COLLECTION_TO_TABLE,
  deleteStorageFilesByUrls,
  isRpcMissingError,
  isTableMissingError,
  iso,
  makeUuid,
  num,
  saveSupabaseRecord,
  serializePayload,
  str,
  throwIfError,
  toNullableUuid,
  type ErpTableName,
} from './shared';

export function mapAuditRow(row: Record<string, unknown>): AuditLog {
  const rawChanged = row.changed_fields;
  const changedFields =
    rawChanged && typeof rawChanged === 'object' && !Array.isArray(rawChanged)
      ? (rawChanged as Record<string, AuditChangedFieldValue>)
      : undefined;
  return {
    id: str(row.id),
    module: str(row.module),
    action: str(row.action),
    ...(row.target_id ? { targetId: str(row.target_id) } : {}),
    ...(row.target_label ? { targetLabel: str(row.target_label) } : {}),
    ...(row.table_name ? { tableName: str(row.table_name) } : {}),
    ...(row.record_id ? { recordId: str(row.record_id) } : {}),
    ...(changedFields && Object.keys(changedFields).length > 0 ? { changedFields } : {}),
    ...(row.user_id ? { userId: str(row.user_id) } : {}),
    actorId: str(row.actor_id),
    actorEmail: str(row.actor_email),
    actorRole: str(row.actor_role),
    details: str(row.details),
    createdAt: iso(row.created_at),
  };
}

export function mapApprovalRuleRow(row: Record<string, unknown>): ApprovalRule {
  const rawRole = normalizeUserRole(str(row.required_approver_role, 'Manager'));
  const requiredApproverRole: 'Manager' | 'Direktur' =
    rawRole === 'Direktur' ? 'Direktur' : 'Manager';
  const rawDocType = str(row.document_type, 'SALES_ORDER').toUpperCase();
  const documentType: ApprovalDocumentType =
    rawDocType === 'PURCHASE_ORDER' ? 'PURCHASE_ORDER' : 'SALES_ORDER';
  return {
    id: str(row.id),
    ...(row.company_id ? { companyId: str(row.company_id) } : {}),
    ruleCode: str(row.rule_code),
    ruleName: str(row.rule_name),
    documentType,
    triggerType: (str(row.trigger_type, 'SO_CREDIT_LIMIT_EXCEEDED') as ApprovalRuleTriggerType),
    thresholdAmountIdr: num(row.threshold_amount_idr, 0),
    maxDiscountPercent: num(row.max_discount_percent, 0),
    ...(row.role_max_discounts && typeof row.role_max_discounts === 'object'
      ? { roleMaxDiscounts: row.role_max_discounts as Record<string, number> }
      : {}),
    requiredApproverRole,
    escalationAmountIdr: num(row.escalation_amount_idr, 0),
    active: row.active !== false,
    description: str(row.description),
    ...(row.updated_by ? { updatedBy: str(row.updated_by) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapApprovalRequestRow(row: Record<string, unknown>): ApprovalRequest {
  const rawRole = normalizeUserRole(str(row.required_approver_role, 'Manager'));
  const requiredApproverRole: 'Manager' | 'Direktur' =
    rawRole === 'Direktur' ? 'Direktur' : 'Manager';
  const rawDocType = str(row.document_type, 'SALES_ORDER').toUpperCase();
  const documentType: ApprovalDocumentType =
    rawDocType === 'PURCHASE_ORDER' ? 'PURCHASE_ORDER' : 'SALES_ORDER';
  return {
    id: str(row.id),
    ...(row.company_id ? { companyId: str(row.company_id) } : {}),
    requestNumber: str(row.request_number),
    documentType,
    documentId: str(row.document_id),
    documentNumber: str(row.document_number),
    ...(row.counterparty_id ? { counterpartyId: str(row.counterparty_id) } : {}),
    counterpartyName: str(row.counterparty_name),
    currency: (str(row.currency, 'IDR') as ApprovalRequest['currency']),
    documentAmount: num(row.document_amount, num(row.document_amount_idr, 0)),
    documentAmountIdr: num(row.document_amount_idr, 0),
    triggerReasons: Array.isArray(row.trigger_reasons)
      ? (row.trigger_reasons as ApprovalTriggerReason[])
      : [],
    triggerSummary: str(row.trigger_summary),
    maxDiscountPercent: num(row.max_discount_percent, 0),
    customerCreditLimitIdr: num(row.customer_credit_limit_idr, 0),
    customerOpenArIdr: num(row.customer_open_ar_idr, 0),
    customerOverdueArIdr: num(row.customer_overdue_ar_idr, 0),
    status: (str(row.status, 'Pending') as ApprovalRequestStatus),
    requiredApproverRole,
    requestedBy: row.requested_by ? str(row.requested_by) : '',
    requestedByName: str(row.requested_by_name),
    requestedByRole: normalizeUserRole(str(row.requested_by_role, 'Sales')),
    requestedAt: iso(row.requested_at),
    ...(row.decided_by ? { decidedBy: str(row.decided_by) } : {}),
    ...(row.decided_by_name ? { decidedByName: str(row.decided_by_name) } : {}),
    ...(row.decided_by_role ? { decidedByRole: normalizeUserRole(str(row.decided_by_role)) } : {}),
    ...(row.decided_at ? { decidedAt: iso(row.decided_at) } : {}),
    ...(row.decision_notes ? { decisionNotes: str(row.decision_notes) } : {}),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function mapNotificationRow(row: Record<string, unknown>): AppNotification {
  return {
    id: str(row.id),
    title: str(row.title),
    message: str(row.message),
    severity: (row.severity as AppNotification['severity']) || 'info',
    targetRoles: Array.isArray(row.target_roles)
      ? (row.target_roles as string[]).map((r) => normalizeUserRole(r))
      : [],
    readBy: Array.isArray(row.read_by) ? (row.read_by as string[]) : [],
    ...(row.link_module ? { linkModule: row.link_module as AppNotification['linkModule'] } : {}),
    createdAt: iso(row.created_at),
  };
}

export async function ensureAuthenticatedUserProfile(user: SupabaseUser): Promise<UserProfile> {
  const { emailLower, displayName, photoURL } = sanitizeAuthProfileFields({
    email: user.email || '',
    displayName:
      (user.user_metadata?.display_name as string | undefined) ||
      (user.user_metadata?.full_name as string | undefined) ||
      'User Domestiq',
    photoURL:
      (user.user_metadata?.avatar_url as string | undefined) ||
      (user.user_metadata?.picture as string | undefined) ||
      '',
  });

  const fetchProfileAndMember = async () => {
    const [profileRes, memberRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('auth_user_id', user.id).maybeSingle(),
      supabase.from('company_members').select('*').eq('user_id', user.id).maybeSingle(),
    ]);
    throwIfError(profileRes.error, 'profiles.select');
    throwIfError(memberRes.error, 'company_members.select');
    return { profileRow: profileRes.data, memberRow: memberRes.data };
  };

  let { profileRow, memberRow } = await fetchProfileAndMember();

  if (!profileRow && !memberRow) {
    await new Promise((r) => setTimeout(r, 350));
    const retry = await fetchProfileAndMember();
    profileRow = retry.profileRow;
    memberRow = retry.memberRow;
  }

  if (!profileRow && !memberRow) {
    const { error: bootstrapError } = await supabase.rpc('bootstrap_current_user');
    if (bootstrapError) {
      throwIfError(bootstrapError, 'bootstrap_current_user');
    }
    const afterBootstrap = await fetchProfileAndMember();
    profileRow = afterBootstrap.profileRow;
    memberRow = afterBootstrap.memberRow;
  }

  if (!profileRow && !memberRow) {
    throw new Error(
      'Profil & keanggotaan perusahaan belum ditemukan di tabel profiles / company_members. Pastikan migrasi SQL Supabase sudah dijalankan.'
    );
  }

  const baseRow = (profileRow || memberRow) as Record<string, unknown>;
  const profile = profileRow
    ? mapProfileRow(baseRow)
    : {
        uid: str(baseRow.profile_id || baseRow.id),
        authUserId: user.id,
        companyId: str(baseRow.company_id),
        email: str(baseRow.email),
        displayName: str(baseRow.display_name),
        role: normalizeUserRole(str(baseRow.role)),
        department: str(baseRow.department, 'Umum'),
        active: baseRow.active !== false,
        photoURL: str(baseRow.photo_url),
        createdAt: iso(baseRow.created_at),
        updatedAt: iso(baseRow.updated_at),
      };

  if (memberRow) {
    const member = memberRow as Record<string, unknown>;
    return {
      ...profile,
      companyId: str(member.company_id) || profile.companyId,
      role: normalizeUserRole(str(member.role)),
      active: member.active !== false && profile.active,
      department: str(member.department) || profile.department,
      email: profile.email || emailLower,
      displayName: profile.displayName || str(member.display_name) || displayName,
      photoURL: profile.photoURL || str(member.photo_url) || photoURL,
    };
  }

  return {
    ...profile,
    email: profile.email || emailLower,
    displayName: profile.displayName || displayName,
    photoURL: profile.photoURL || photoURL,
  };
}

export async function markSeedCompletedInSupabase(
  companyId: string,
  actorUid: string
): Promise<void> {
  const { error } = await supabase
    .from('companies')
    .update({
      initial_seed_completed: true,
      updated_by: toNullableUuid(actorUid),
      updated_at: new Date().toISOString(),
    })
    .eq('id', companyId);
  throwIfError(error, 'companies.mark_seed');
}

export const INITIAL_TRANSACTION_FETCH_LIMIT = 250;

export async function fetchAllErpData(
  companyId: string,
  options?: { includeUsers?: boolean; currentUserUid?: string; transactionLimit?: number }
): Promise<Partial<ErpState>> {
  const txLimit = Math.max(
    50,
    Math.min(1000, Math.floor(options?.transactionLimit ?? INITIAL_TRANSACTION_FETCH_LIMIT))
  );

  const [
    companyRes,
    profilesRes,
    warehousesRes,
    categoriesRes,
    uomsRes,
    suppliersRes,
    customersRes,
    productsRes,
    posRes,
    quotationsRes,
    sosRes,
    rfqsRes,
    returnsRes,
    batchesRes,
    movementsRes,
    invoicesRes,
    coaRes,
    journalsRes,
    periodsRes,
    budgetsRes,
    auditsRes,
    notifsRes,
    catalogCatsRes,
    catalogItemsRes,
    sapPeriodsRes,
    glDetRes,
    grpoRes,
    doRes,
    costLayersRes,
    landedCostsRes,
    approvalRulesRes,
    approvalRequestsRes,
  ] = await Promise.all([
    supabase.from('companies').select('*').eq('id', companyId).maybeSingle(),
    options?.includeUsers
      ? supabase.from('profiles').select('*').eq('company_id', companyId).order('created_at', { ascending: false })
      : supabase.from('profiles').select('*').eq('id', options?.currentUserUid || ''),
    supabase.from('warehouses').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
    supabase.from('categories').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
    supabase.from('uoms').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
    supabase.from('suppliers').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit * 2),
    supabase.from('customers').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit * 2),
    supabase.from('products').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit * 2),
    supabase.from('purchase_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('sales_quotations').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('sales_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('vendor_rfqs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('goods_returns').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('inventory_batches').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('stock_movements').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('invoices').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('chart_of_accounts').select('*').eq('company_id', companyId).order('code', { ascending: true }),
    supabase.from('journal_entries').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('accounting_period_locks').select('*').eq('company_id', companyId).order('period_key', { ascending: false }),
    supabase.from('monthly_budgets').select('*').eq('company_id', companyId).order('period_key', { ascending: false }),
    supabase.from('audit_logs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('notifications').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200),
    supabase.from('catalog_categories').select('*').eq('company_id', companyId).order('sort_order', { ascending: true }),
    supabase.from('catalog_items').select('*').eq('company_id', companyId).order('sort_order', { ascending: true }).limit(txLimit * 2),
    supabase.from('accounting_periods').select('*').eq('company_id', companyId).order('start_date', { ascending: false }),
    supabase.from('gl_account_determinations').select('*').eq('company_id', companyId).maybeSingle(),
    supabase.from('goods_receipts').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('delivery_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('inventory_cost_layers').select('*').eq('company_id', companyId).order('layer_date', { ascending: true }).limit(txLimit * 2),
    supabase.from('landed_costs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit),
    supabase.from('approval_rules').select('*').eq('company_id', companyId).order('rule_code', { ascending: true }),
    supabase.from('approval_requests').select('*').eq('company_id', companyId).order('requested_at', { ascending: false }).limit(txLimit),
  ]);

  throwIfError(companyRes.error, 'companies');
  throwIfError(profilesRes.error, 'profiles');
  throwIfError(warehousesRes.error, 'warehouses');
  throwIfError(categoriesRes.error, 'categories');
  throwIfError(uomsRes.error, 'uoms');
  throwIfError(suppliersRes.error, 'suppliers');
  throwIfError(customersRes.error, 'customers');
  throwIfError(productsRes.error, 'products');
  throwIfError(posRes.error, 'purchase_orders');
  throwIfError(quotationsRes.error, 'sales_quotations');
  throwIfError(sosRes.error, 'sales_orders');
  throwIfError(rfqsRes.error, 'vendor_rfqs');
  throwIfError(returnsRes.error, 'goods_returns');
  throwIfError(batchesRes.error, 'inventory_batches');
  throwIfError(movementsRes.error, 'stock_movements');
  throwIfError(invoicesRes.error, 'invoices');
  throwIfError(coaRes.error, 'chart_of_accounts');
  throwIfError(journalsRes.error, 'journal_entries');
  throwIfError(periodsRes.error, 'accounting_period_locks');
  throwIfError(budgetsRes.error, 'monthly_budgets');
  throwIfError(auditsRes.error, 'audit_logs');
  throwIfError(notifsRes.error, 'notifications');
  if (catalogCatsRes.error && !isTableMissingError(catalogCatsRes.error)) {
    throwIfError(catalogCatsRes.error, 'catalog_categories');
  }
  if (catalogItemsRes.error && !isTableMissingError(catalogItemsRes.error)) {
    throwIfError(catalogItemsRes.error, 'catalog_items');
  }
  if (sapPeriodsRes.error && !isTableMissingError(sapPeriodsRes.error)) {
    throwIfError(sapPeriodsRes.error, 'accounting_periods');
  }
  if (glDetRes.error && !isTableMissingError(glDetRes.error)) {
    throwIfError(glDetRes.error, 'gl_account_determinations');
  }
  if (grpoRes.error && !isTableMissingError(grpoRes.error)) {
    throwIfError(grpoRes.error, 'goods_receipts');
  }
  if (doRes.error && !isTableMissingError(doRes.error)) {
    throwIfError(doRes.error, 'delivery_orders');
  }
  if (costLayersRes.error && !isTableMissingError(costLayersRes.error)) {
    throwIfError(costLayersRes.error, 'inventory_cost_layers');
  }
  if (landedCostsRes.error && !isTableMissingError(landedCostsRes.error)) {
    throwIfError(landedCostsRes.error, 'landed_costs');
  }
  if (approvalRulesRes.error && !isTableMissingError(approvalRulesRes.error)) {
    throwIfError(approvalRulesRes.error, 'approval_rules');
  }
  if (approvalRequestsRes.error && !isTableMissingError(approvalRequestsRes.error)) {
    throwIfError(approvalRequestsRes.error, 'approval_requests');
  }

  const poIds = (posRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean);
  const invIds = (invoicesRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean);
  const grpoIds = !grpoRes.error
    ? (grpoRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean)
    : [];
  const doIds = !doRes.error
    ? (doRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean)
    : [];
  const landedCostIds = !landedCostsRes.error
    ? (landedCostsRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean)
    : [];

  const [poLogsRes, paymentsRes, grpoItemsRes, doItemsRes, landedAllocsRes] = await Promise.all([
    poIds.length > 0
      ? supabase
          .from('purchase_order_logs')
          .select('*')
          .eq('company_id', companyId)
          .in('purchase_order_id', poIds)
          .order('timestamp', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    invIds.length > 0
      ? supabase
          .from('invoice_payments')
          .select('*')
          .eq('company_id', companyId)
          .in('invoice_id', invIds)
          .order('paid_at', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    grpoIds.length > 0
      ? supabase
          .from('goods_receipt_items')
          .select('*')
          .eq('company_id', companyId)
          .in('goods_receipt_id', grpoIds)
          .order('po_item_index', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    doIds.length > 0
      ? supabase
          .from('delivery_order_items')
          .select('*')
          .eq('company_id', companyId)
          .in('delivery_order_id', doIds)
          .order('so_item_index', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    landedCostIds.length > 0
      ? supabase
          .from('landed_cost_allocations')
          .select('*')
          .eq('company_id', companyId)
          .in('landed_cost_id', landedCostIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  throwIfError(poLogsRes.error, 'purchase_order_logs');
  throwIfError(paymentsRes.error, 'invoice_payments');
  if (grpoItemsRes.error && !isTableMissingError(grpoItemsRes.error)) {
    throwIfError(grpoItemsRes.error, 'goods_receipt_items');
  }
  if (doItemsRes.error && !isTableMissingError(doItemsRes.error)) {
    throwIfError(doItemsRes.error, 'delivery_order_items');
  }
  if (landedAllocsRes.error && !isTableMissingError(landedAllocsRes.error)) {
    throwIfError(landedAllocsRes.error, 'landed_cost_allocations');
  }

  const logsByPo = new Map<string, OrderLog[]>();
  for (const row of poLogsRes.data || []) {
    const poId = str((row as Record<string, unknown>).purchase_order_id);
    const list = logsByPo.get(poId) || [];
    list.push(mapPoLogRow(row as Record<string, unknown>));
    logsByPo.set(poId, list);
  }

  const paymentsByInvoice = new Map<string, InvoicePayment[]>();
  for (const row of paymentsRes.data || []) {
    const invId = str((row as Record<string, unknown>).invoice_id);
    const list = paymentsByInvoice.get(invId) || [];
    list.push(mapInvoicePaymentRow(row as Record<string, unknown>));
    paymentsByInvoice.set(invId, list);
  }

  const itemsByGrpo = new Map<string, GoodsReceiptItem[]>();
  if (!grpoItemsRes.error) {
    for (const row of grpoItemsRes.data || []) {
      const grId = str((row as Record<string, unknown>).goods_receipt_id);
      const list = itemsByGrpo.get(grId) || [];
      list.push(mapGoodsReceiptItemRow(row as Record<string, unknown>));
      itemsByGrpo.set(grId, list);
    }
  }

  const itemsByDo = new Map<string, DeliveryOrderItem[]>();
  if (!doItemsRes.error) {
    for (const row of doItemsRes.data || []) {
      const doId = str((row as Record<string, unknown>).delivery_order_id);
      const list = itemsByDo.get(doId) || [];
      list.push(mapDeliveryOrderItemRow(row as Record<string, unknown>));
      itemsByDo.set(doId, list);
    }
  }

  const allocsByLc = new Map<string, LandedCostAllocation[]>();
  if (!landedAllocsRes.error) {
    for (const row of landedAllocsRes.data || []) {
      const lcId = str((row as Record<string, unknown>).landed_cost_id);
      const list = allocsByLc.get(lcId) || [];
      list.push(mapLandedCostAllocationRow(row as Record<string, unknown>));
      allocsByLc.set(lcId, list);
    }
  }

  const empty = createEmptyErpState();
  return {
    settings: companyRes.data ? mapCompanyRow(companyRes.data as Record<string, unknown>) : empty.settings,
    users: (profilesRes.data || []).map((r) => mapProfileRow(r as Record<string, unknown>)),
    warehouses: (warehousesRes.data || []).map((r) => mapWarehouseRow(r as Record<string, unknown>)),
    categories: (categoriesRes.data || []).map((r) => mapCategoryRow(r as Record<string, unknown>)),
    uoms: (uomsRes.data || []).map((r) => mapUomRow(r as Record<string, unknown>)),
    suppliers: (suppliersRes.data || []).map((r) => mapSupplierRow(r as Record<string, unknown>)),
    customers: (customersRes.data || []).map((r) => mapCustomerRow(r as Record<string, unknown>)),
    products: (productsRes.data || []).map((r) => mapProductRow(r as Record<string, unknown>)),
    catalogCategories: (catalogCatsRes.data || []).map((r) => mapCatalogCategoryRow(r as Record<string, unknown>)),
    catalogItems: (catalogItemsRes.data || []).map((r) => mapCatalogItemRow(r as Record<string, unknown>)),
    purchaseOrders: (posRes.data || []).map((r) => mapPoRow(r as Record<string, unknown>, logsByPo)),
    salesQuotations: (quotationsRes.data || []).map((r) => mapQuotationRow(r as Record<string, unknown>)),
    salesOrders: (sosRes.data || []).map((r) => mapSoRow(r as Record<string, unknown>)),
    vendorRfqs: (rfqsRes.data || []).map((r) => mapRfqRow(r as Record<string, unknown>)),
    goodsReturns: (returnsRes.data || []).map((r) => mapGoodsReturnRow(r as Record<string, unknown>)),
    inventoryBatches: (batchesRes.data || []).map((r) => mapBatchRow(r as Record<string, unknown>)),
    goodsReceipts: grpoRes.error
      ? []
      : (grpoRes.data || []).map((r) => mapGoodsReceiptRow(r as Record<string, unknown>, itemsByGrpo)),
    deliveryOrders: doRes.error
      ? []
      : (doRes.data || []).map((r) => mapDeliveryOrderRow(r as Record<string, unknown>, itemsByDo)),
    inventoryCostLayers: costLayersRes.error
      ? []
      : (costLayersRes.data || []).map((r) => mapInventoryCostLayerRow(r as Record<string, unknown>)),
    landedCosts: landedCostsRes.error
      ? []
      : (landedCostsRes.data || []).map((r) => mapLandedCostRow(r as Record<string, unknown>, allocsByLc)),
    stockMovements: (movementsRes.data || []).map((r) => mapStockMovementRow(r as Record<string, unknown>)),
    invoices: (invoicesRes.data || []).map((r) => mapInvoiceRow(r as Record<string, unknown>, paymentsByInvoice)),
    chartOfAccounts: (coaRes.data || []).map((r) => mapCoaRow(r as Record<string, unknown>)),
    journalEntries: (journalsRes.data || []).map((r) => mapJournalRow(r as Record<string, unknown>)),
    periodClosings: (periodsRes.data || []).map((r) => mapPeriodClosingRow(r as Record<string, unknown>)),
    accountingPeriods: sapPeriodsRes.error
      ? []
      : (sapPeriodsRes.data || []).map((r) => mapAccountingPeriodRow(r as Record<string, unknown>)),
    glAccountDeterminations:
      !glDetRes.error && glDetRes.data
        ? mapGlDeterminationRow(glDetRes.data as Record<string, unknown>)
        : null,
    budgets: (budgetsRes.data || []).map((r) => mapBudgetRow(r as Record<string, unknown>)),
    auditLogs: (auditsRes.data || []).map((r) => mapAuditRow(r as Record<string, unknown>)),
    notifications: (notifsRes.data || []).map((r) => mapNotificationRow(r as Record<string, unknown>)),
    approvalRules: approvalRulesRes.error
      ? []
      : (approvalRulesRes.data || []).map((r) => mapApprovalRuleRow(r as Record<string, unknown>)),
    approvalRequests: approvalRequestsRes.error
      ? []
      : (approvalRequestsRes.data || []).map((r) => mapApprovalRequestRow(r as Record<string, unknown>)),
  };
}

export async function fetchExecutiveSummaryRpc(params: {
  companyId: string;
  startDate?: string | null;
  endDate?: string | null;
}): Promise<ExecutiveSummaryResult | null> {
  const rpcRes = await supabase.rpc('rpc_get_executive_summary', {
    p_company_id: params.companyId,
    p_start_date: params.startDate || null,
    p_end_date: params.endDate || null,
  });

  if (rpcRes.error) {
    if (isRpcMissingError(rpcRes.error) || isTableMissingError(rpcRes.error)) {
      return null;
    }
    throwIfError(rpcRes.error, 'rpc_get_executive_summary');
  }

  return parseExecutiveSummaryRpcResult(rpcRes.data);
}

export async function refreshErpTables(
  companyId: string,
  tables: ErpTableName[],
  options?: { includeUsers?: boolean; currentUserUid?: string; transactionLimit?: number }
): Promise<Partial<ErpState>> {
  const txLimit = Math.max(
    50,
    Math.min(1000, Math.floor(options?.transactionLimit ?? INITIAL_TRANSACTION_FETCH_LIMIT))
  );
  const tableSet = new Set<ErpTableName>(tables);
  const partial: Partial<ErpState> = {};
  const tasks: Promise<void>[] = [];

  if (tableSet.has('companies')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('companies').select('*').eq('id', companyId).maybeSingle();
        throwIfError(res.error, 'companies');
        if (res.data) partial.settings = mapCompanyRow(res.data as Record<string, unknown>);
      })()
    );
  }
  if (tableSet.has('profiles')) {
    tasks.push(
      (async () => {
        const res = options?.includeUsers
          ? await supabase.from('profiles').select('*').eq('company_id', companyId).order('created_at', { ascending: false })
          : await supabase.from('profiles').select('*').eq('id', options?.currentUserUid || '');
        throwIfError(res.error, 'profiles');
        partial.users = (res.data || []).map((r) => mapProfileRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('warehouses')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('warehouses').select('*').eq('company_id', companyId).order('created_at', { ascending: true });
        throwIfError(res.error, 'warehouses');
        partial.warehouses = (res.data || []).map((r) => mapWarehouseRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('categories')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('categories').select('*').eq('company_id', companyId).order('created_at', { ascending: true });
        throwIfError(res.error, 'categories');
        partial.categories = (res.data || []).map((r) => mapCategoryRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('uoms')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('uoms').select('*').eq('company_id', companyId).order('created_at', { ascending: true });
        throwIfError(res.error, 'uoms');
        partial.uoms = (res.data || []).map((r) => mapUomRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('suppliers')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('suppliers').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit * 2);
        throwIfError(res.error, 'suppliers');
        partial.suppliers = (res.data || []).map((r) => mapSupplierRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('customers')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('customers').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit * 2);
        throwIfError(res.error, 'customers');
        partial.customers = (res.data || []).map((r) => mapCustomerRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('products')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('products').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit * 2);
        throwIfError(res.error, 'products');
        partial.products = (res.data || []).map((r) => mapProductRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('purchase_orders') || tableSet.has('purchase_order_logs')) {
    tasks.push(
      (async () => {
        const posRes = await supabase
          .from('purchase_orders')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .limit(txLimit);
        throwIfError(posRes.error, 'purchase_orders');
        const poIds = (posRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean);
        const poLogsRes =
          poIds.length > 0
            ? await supabase
                .from('purchase_order_logs')
                .select('*')
                .eq('company_id', companyId)
                .in('purchase_order_id', poIds)
                .order('timestamp', { ascending: true })
            : { data: [], error: null };
        throwIfError(poLogsRes.error, 'purchase_order_logs');
        const logsByPo = new Map<string, OrderLog[]>();
        for (const row of poLogsRes.data || []) {
          const poId = str((row as Record<string, unknown>).purchase_order_id);
          const list = logsByPo.get(poId) || [];
          list.push(mapPoLogRow(row as Record<string, unknown>));
          logsByPo.set(poId, list);
        }
        partial.purchaseOrders = (posRes.data || []).map((r) => mapPoRow(r as Record<string, unknown>, logsByPo));
      })()
    );
  }
  if (tableSet.has('sales_quotations')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('sales_quotations').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'sales_quotations');
        partial.salesQuotations = (res.data || []).map((r) => mapQuotationRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('sales_orders')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('sales_orders').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'sales_orders');
        partial.salesOrders = (res.data || []).map((r) => mapSoRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('vendor_rfqs')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('vendor_rfqs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'vendor_rfqs');
        partial.vendorRfqs = (res.data || []).map((r) => mapRfqRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('goods_returns')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('goods_returns').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'goods_returns');
        partial.goodsReturns = (res.data || []).map((r) => mapGoodsReturnRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('inventory_batches')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('inventory_batches').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'inventory_batches');
        partial.inventoryBatches = (res.data || []).map((r) => mapBatchRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('stock_movements')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('stock_movements').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'stock_movements');
        partial.stockMovements = (res.data || []).map((r) => mapStockMovementRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('invoices') || tableSet.has('invoice_payments')) {
    tasks.push(
      (async () => {
        const invRes = await supabase
          .from('invoices')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .limit(txLimit);
        throwIfError(invRes.error, 'invoices');
        const invIds = (invRes.data || []).map((r) => str((r as Record<string, unknown>).id)).filter(Boolean);
        const payRes =
          invIds.length > 0
            ? await supabase
                .from('invoice_payments')
                .select('*')
                .eq('company_id', companyId)
                .in('invoice_id', invIds)
                .order('paid_at', { ascending: true })
            : { data: [], error: null };
        throwIfError(payRes.error, 'invoice_payments');
        const paymentsByInvoice = new Map<string, InvoicePayment[]>();
        for (const row of payRes.data || []) {
          const invId = str((row as Record<string, unknown>).invoice_id);
          const list = paymentsByInvoice.get(invId) || [];
          list.push(mapInvoicePaymentRow(row as Record<string, unknown>));
          paymentsByInvoice.set(invId, list);
        }
        partial.invoices = (invRes.data || []).map((r) => mapInvoiceRow(r as Record<string, unknown>, paymentsByInvoice));
      })()
    );
  }
  if (tableSet.has('chart_of_accounts')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('chart_of_accounts').select('*').eq('company_id', companyId).order('code', { ascending: true });
        throwIfError(res.error, 'chart_of_accounts');
        partial.chartOfAccounts = (res.data || []).map((r) => mapCoaRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('journal_entries')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('journal_entries').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(txLimit);
        throwIfError(res.error, 'journal_entries');
        partial.journalEntries = (res.data || []).map((r) => mapJournalRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('accounting_period_locks')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('accounting_period_locks').select('*').eq('company_id', companyId).order('period_key', { ascending: false });
        throwIfError(res.error, 'accounting_period_locks');
        partial.periodClosings = (res.data || []).map((r) => mapPeriodClosingRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('monthly_budgets')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('monthly_budgets').select('*').eq('company_id', companyId).order('period_key', { ascending: false });
        throwIfError(res.error, 'monthly_budgets');
        partial.budgets = (res.data || []).map((r) => mapBudgetRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('audit_logs')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('audit_logs').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(500);
        throwIfError(res.error, 'audit_logs');
        partial.auditLogs = (res.data || []).map((r) => mapAuditRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('notifications')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('notifications').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200);
        throwIfError(res.error, 'notifications');
        partial.notifications = (res.data || []).map((r) => mapNotificationRow(r as Record<string, unknown>));
      })()
    );
  }
  if (tableSet.has('catalog_categories')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('catalog_categories').select('*').eq('company_id', companyId).order('sort_order', { ascending: true });
        if (res.error && !isTableMissingError(res.error)) throwIfError(res.error, 'catalog_categories');
        if (!res.error) {
          partial.catalogCategories = (res.data || []).map((r) => mapCatalogCategoryRow(r as Record<string, unknown>));
        }
      })()
    );
  }
  if (tableSet.has('catalog_items')) {
    tasks.push(
      (async () => {
        const res = await supabase.from('catalog_items').select('*').eq('company_id', companyId).order('sort_order', { ascending: true });
        if (res.error && !isTableMissingError(res.error)) throwIfError(res.error, 'catalog_items');
        if (!res.error) {
          partial.catalogItems = (res.data || []).map((r) => mapCatalogItemRow(r as Record<string, unknown>));
        }
      })()
    );
  }

  await Promise.all(tasks);
  return partial;
}

export function subscribeErpCollections(
  companyId: string,
  onUpdate: (partial: Partial<ErpState>) => void,
  onError: (err: Error) => void,
  options?: { includeUsers?: boolean; currentUserUid?: string }
): () => void {
  let cancelled = false;
  let refreshTimer: number | null = null;
  const pendingTables = new Set<ErpTableName>();
  let forceFullSnapshot = false;

  const loadSnapshot = async () => {
    try {
      const partial = await fetchAllErpData(companyId, options);
      if (!cancelled) {
        onUpdate(partial);
      }
    } catch (err) {
      if (!cancelled) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  void loadSnapshot();

  const flushSelectiveRefresh = async () => {
    if (cancelled) return;
    if (forceFullSnapshot || pendingTables.size === 0) {
      pendingTables.clear();
      forceFullSnapshot = false;
      await loadSnapshot();
      return;
    }
    const tablesToFetch = Array.from(pendingTables);
    pendingTables.clear();
    try {
      const partial = await refreshErpTables(companyId, tablesToFetch, options);
      if (!cancelled && Object.keys(partial).length > 0) {
        onUpdate(partial);
      }
    } catch (err) {
      if (!cancelled) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  const scheduleRefresh = (tableName?: string) => {
    if (cancelled) return;
    if (tableName && Object.values(COLLECTION_TO_TABLE).includes(tableName as ErpTableName)) {
      pendingTables.add(tableName as ErpTableName);
    } else if (tableName === 'purchase_order_logs' || tableName === 'invoice_payments') {
      pendingTables.add(tableName as ErpTableName);
    } else {
      forceFullSnapshot = true;
    }
    if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
      refreshTimer = null;
      void flushSelectiveRefresh();
    }, 320);
  };

  const channel = supabase
    .channel(`erp_tenant_${companyId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public' },
      (payload) => {
        const record = (payload.new || payload.old) as Record<string, unknown> | undefined;
        if (!record) {
          scheduleRefresh(payload.table);
          return;
        }
        if (
          record.company_id === companyId ||
          (payload.table === 'companies' && record.id === companyId)
        ) {
          scheduleRefresh(payload.table);
        }
      }
    )
    .subscribe();

  const refreshInboxTables = async () => {
    if (cancelled || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
      return;
    }
    try {
      const [notifsRes, approvalRequestsRes] = await Promise.all([
        supabase
          .from('notifications')
          .select('*')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('approval_requests')
          .select('*')
          .eq('company_id', companyId)
          .order('requested_at', { ascending: false })
          .limit(200),
      ]);
      if (cancelled) return;
      const partial: Partial<ErpState> = {};
      if (!notifsRes.error) {
        partial.notifications = (notifsRes.data || []).map((r) =>
          mapNotificationRow(r as Record<string, unknown>)
        );
      }
      if (!approvalRequestsRes.error) {
        partial.approvalRequests = (approvalRequestsRes.data || []).map((r) =>
          mapApprovalRequestRow(r as Record<string, unknown>)
        );
      }
      if (Object.keys(partial).length > 0) {
        onUpdate(partial);
      }
    } catch {
      // Periodic inbox sync is best-effort
    }
  };

  const inboxIntervalId = window.setInterval(() => {
    void refreshInboxTables();
  }, 20000);
  const handleWindowFocus = () => {
    void refreshInboxTables();
  };
  window.addEventListener('focus', handleWindowFocus);

  return () => {
    cancelled = true;
    if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    window.clearInterval(inboxIntervalId);
    window.removeEventListener('focus', handleWindowFocus);
    void supabase.removeChannel(channel);
  };
}

export async function fetchPublicCatalogSnapshot(
  companyId?: string
): Promise<PublicCatalogSnapshot> {
  const cached = loadPublicCatalogCache();
  const isPreviewCustomized =
    typeof window !== 'undefined' &&
    window.localStorage?.getItem('domestiq_preview_catalog_customized') === '1';

  if (!companyId && isPreviewCustomized && cached) {
    return cached;
  }

  const empty = createEmptyErpState();
  const fallbackProfile = buildPublicCompanyProfile(empty.settings);
  let resolvedCompany = cached?.company;

  try {
    const rpcRes = await supabase.rpc('get_public_catalog', {
      p_company_id: companyId || null,
    });
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
      const payload = rpcRes.data as {
        company?: Record<string, unknown> | null;
        categories?: Array<Record<string, unknown>>;
        items?: Array<Record<string, unknown>>;
        brands?: Array<CatalogBrand>;
      };
      if (payload.company) {
        resolvedCompany = {
          id: str(payload.company.id, fallbackProfile.id),
          companyName: str(payload.company.companyName, fallbackProfile.companyName),
          tagline: str(payload.company.tagline, fallbackProfile.tagline),
          address: str(payload.company.address, fallbackProfile.address),
          phone: str(payload.company.phone, fallbackProfile.phone),
          email: str(payload.company.email, fallbackProfile.email),
          logoUrl: str(payload.company.logoUrl, fallbackProfile.logoUrl),
        };
      }
      const categories = Array.isArray(payload.categories)
        ? payload.categories.map((r) => mapCatalogCategoryRow(r))
        : [];
      const items = Array.isArray(payload.items)
        ? payload.items.map((r) => mapCatalogItemRow(r))
        : [];
      const brands = Array.isArray(payload.brands) ? payload.brands : cached?.brands;
      if (items.length > 0) {
        return {
          company: resolvedCompany || fallbackProfile,
          categories,
          items,
          ...(brands ? { brands } : {}),
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Ignore anonymous RPC failure when running preview or un-migrated project
  }

  try {
    let catQuery = supabase
      .from('catalog_categories')
      .select('*')
      .eq('active', true)
      .order('sort_order', { ascending: true });
    let itemQuery = supabase
      .from('catalog_items')
      .select('*')
      .eq('published', true)
      .order('sort_order', { ascending: true });
    if (companyId) {
      catQuery = catQuery.eq('company_id', companyId);
      itemQuery = itemQuery.eq('company_id', companyId);
    }
    const [catRes, itemRes] = await Promise.all([catQuery, itemQuery]);
    if (!catRes.error && !itemRes.error && (itemRes.data?.length || 0) > 0) {
      return {
        company: resolvedCompany || fallbackProfile,
        categories: (catRes.data || []).map((r) => mapCatalogCategoryRow(r as Record<string, unknown>)),
        items: (itemRes.data || []).map((r) => mapCatalogItemRow(r as Record<string, unknown>)),
        ...(cached?.brands ? { brands: cached.brands } : {}),
        updatedAt: new Date().toISOString(),
      };
    }
  } catch {
    // Fallback cleanly
  }

  if (cached && cached.items.length > 0) {
    return cached;
  }

  const seed = createInitialSeedState();
  return {
    company: resolvedCompany || buildPublicCompanyProfile(seed.settings),
    categories: seed.catalogCategories,
    items: seed.catalogItems,
    brands: seed.settings.catalogBrands || [],
    updatedAt: new Date().toISOString(),
  };
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  });
  throwIfError(error, 'auth.resetPasswordForEmail');
}

export async function upsertApprovalRuleInSupabase(
  rule: ApprovalRule,
  companyId: string
): Promise<void> {
  const { error } = await supabase.from('approval_rules').upsert(
    {
      id: rule.id,
      company_id: companyId,
      rule_code: rule.ruleCode,
      rule_name: rule.ruleName,
      document_type: rule.documentType,
      trigger_type: rule.triggerType,
      threshold_amount_idr: rule.thresholdAmountIdr,
      max_discount_percent: rule.maxDiscountPercent,
      role_max_discounts: rule.roleMaxDiscounts || {},
      required_approver_role: rule.requiredApproverRole,
      escalation_amount_idr: rule.escalationAmountIdr || 0,
      active: rule.active,
      description: rule.description || '',
      updated_by: toNullableUuid(rule.updatedBy || undefined),
      created_at: rule.createdAt,
      updated_at: rule.updatedAt,
    },
    { onConflict: 'id' }
  );
  if (error && !isTableMissingError(error)) {
    throwIfError(error, 'approval_rules.upsert');
  }
}

export async function upsertApprovalRequestInSupabase(
  request: ApprovalRequest,
  companyId: string
): Promise<void> {
  const { error } = await supabase.from('approval_requests').upsert(
    {
      id: request.id,
      company_id: companyId,
      request_number: request.requestNumber,
      document_type: request.documentType,
      document_id: request.documentId,
      document_number: request.documentNumber,
      counterparty_id: toNullableUuid(request.counterpartyId || undefined),
      counterparty_name: request.counterpartyName,
      currency: request.currency || 'IDR',
      document_amount: request.documentAmount,
      document_amount_idr: request.documentAmountIdr,
      trigger_reasons: request.triggerReasons,
      trigger_summary: request.triggerSummary || '',
      max_discount_percent: request.maxDiscountPercent || 0,
      customer_credit_limit_idr: request.customerCreditLimitIdr || 0,
      customer_open_ar_idr: request.customerOpenArIdr || 0,
      customer_overdue_ar_idr: request.customerOverdueArIdr || 0,
      status: request.status,
      required_approver_role: request.requiredApproverRole,
      requested_by: toNullableUuid(request.requestedBy || undefined),
      requested_by_name: request.requestedByName,
      requested_by_role: request.requestedByRole,
      requested_at: request.requestedAt,
      decided_by: toNullableUuid(request.decidedBy || undefined),
      decided_by_name: request.decidedByName || null,
      decided_by_role: request.decidedByRole || null,
      decided_at: request.decidedAt || null,
      decision_notes: request.decisionNotes || null,
      created_at: request.createdAt,
      updated_at: request.updatedAt,
    },
    { onConflict: 'id' }
  );
  if (error && !isTableMissingError(error)) {
    throwIfError(error, 'approval_requests.upsert');
  }
}

export async function processApprovalDecisionRpc(params: {
  companyId: string;
  request: ApprovalRequest;
  decision: 'Approved' | 'Rejected';
  decisionNotes?: string;
  decidedBy: string;
  decidedByName: string;
  decidedByRole: string;
}): Promise<void> {
  const { companyId, request, decision, decisionNotes, decidedBy, decidedByName, decidedByRole } = params;
  const rpcRes = await supabase.rpc('rpc_process_approval_decision', {
    p_request_id: request.id,
    p_decision: decision,
    p_decision_notes: decisionNotes || '',
  });

  if (rpcRes.error) {
    if (isRpcMissingError(rpcRes.error)) {
      const now = new Date().toISOString();
      await upsertApprovalRequestInSupabase(
        {
          ...request,
          status: decision,
          decidedBy,
          decidedByName,
          decidedByRole: normalizeUserRole(decidedByRole),
          decidedAt: now,
          decisionNotes: decisionNotes || '',
          updatedAt: now,
        },
        companyId
      );
      return;
    }
    throwIfError(rpcRes.error, 'rpc_process_approval_decision');
  }
}

export async function enrichFieldAuditLogInSupabase(params: {
  auditId: string;
  companyId: string;
  tableName?: string;
  recordId?: string;
  changedFields?: Record<string, AuditChangedFieldValue>;
  userId?: string;
}): Promise<void> {
  const patch: Record<string, unknown> = {};
  if (params.tableName) patch.table_name = params.tableName;
  if (params.recordId) patch.record_id = params.recordId;
  if (params.changedFields && Object.keys(params.changedFields).length > 0) {
    patch.changed_fields = params.changedFields;
  }
  if (params.userId) patch.user_id = toNullableUuid(params.userId);
  if (Object.keys(patch).length === 0) return;

  const { error } = await supabase
    .from('audit_logs')
    .update(patch)
    .eq('id', params.auditId)
    .eq('company_id', params.companyId);
  if (error && !/column .* does not exist|schema cache/i.test(error.message)) {
    throwIfError(error, 'audit_logs.enrichFieldAudit');
  }
}

export async function markNotificationReadInSupabase(
  notifId: string,
  readBy: string[],
  companyId: string
): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ read_by: readBy })
    .eq('id', notifId)
    .eq('company_id', companyId);
  throwIfError(error, 'notifications.markRead');
}

export async function requestDatabaseResetRpc(
  companyId: string
): Promise<DatabaseResetChallenge> {
  const rpcRes = await supabase.rpc('rpc_request_database_reset', {
    p_company_id: companyId,
  });

  if (rpcRes.error) {
    if (isRpcMissingError(rpcRes.error) || isTableMissingError(rpcRes.error)) {
      return {
        companyId,
        challengeToken: makeUuid(),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        requiredPhrase: 'KOSONGKAN',
        source: 'preview',
      };
    }
    throwIfError(rpcRes.error, 'rpc_request_database_reset');
  }

  const data = (rpcRes.data || {}) as Record<string, unknown>;
  return {
    companyId: str(data.companyId, companyId),
    challengeToken: str(data.challengeToken, makeUuid()),
    expiresAt: iso(data.expiresAt),
    requiredPhrase: 'KOSONGKAN',
    source: 'supabase_rpc',
  };
}

export async function resetTotalDatabaseInSupabase(
  companyId: string,
  actorUid: string,
  currentSettings: CompanySettings,
  confirmation?: { confirmationPhrase: string; challengeToken: string }
): Promise<{ deletedRows: number }> {
  const phrase = (confirmation?.confirmationPhrase || '').trim().toUpperCase();
  const token = (confirmation?.challengeToken || '').trim();
  if (phrase !== 'KOSONGKAN' || !token) {
    throw new Error('Konfirmasi dua langkah tidak valid. Minta token langkah pertama dan ketik KOSONGKAN.');
  }

  const rpcRes = await supabase.rpc('rpc_reset_company_database_atomic', {
    p_company_id: companyId,
    p_confirmation_phrase: phrase,
    p_challenge_token: token,
  });

  if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === 'object') {
    const resObj = rpcRes.data as Record<string, unknown>;
    const mediaUrls = Array.isArray(resObj.mediaUrls)
      ? resObj.mediaUrls.filter((u): u is string => typeof u === 'string' && Boolean(u))
      : [];
    if (mediaUrls.length > 0) {
      await deleteStorageFilesByUrls(mediaUrls);
    }
    return {
      deletedRows: num(resObj.deletedRows, 0),
    };
  }

  if (rpcRes.error && !isRpcMissingError(rpcRes.error)) {
    throwIfError(rpcRes.error, 'rpc_reset_company_database_atomic');
  }

  // Fallback legacy sequence ONLY if DB doesn't have the atomic reset RPC deployed yet
  const [prdMedia, supMedia, cusMedia, poMedia, soMedia, catMedia] = await Promise.all([
    supabase.from('products').select('image_url, gallery_images').eq('company_id', companyId),
    supabase.from('suppliers').select('nib_doc_url, npwp_doc_url, ktp_director_doc_url').eq('company_id', companyId),
    supabase.from('customers').select('nib_doc_url, npwp_doc_url').eq('company_id', companyId),
    supabase.from('purchase_orders').select('attachment_urls').eq('company_id', companyId),
    supabase.from('sales_orders').select('pod_image_url').eq('company_id', companyId),
    supabase.from('catalog_items').select('image_url, gallery_images').eq('company_id', companyId),
  ]);

  const mediaUrlsToDelete: string[] = [];
  for (const r of prdMedia.data || []) {
    if (r.image_url) mediaUrlsToDelete.push(str(r.image_url));
    if (Array.isArray(r.gallery_images)) {
      for (const u of r.gallery_images) {
        if (typeof u === 'string' && u) mediaUrlsToDelete.push(u);
      }
    }
  }
  for (const r of catMedia.data || []) {
    if (r.image_url) mediaUrlsToDelete.push(str(r.image_url));
    if (Array.isArray(r.gallery_images)) {
      for (const u of r.gallery_images) {
        if (typeof u === 'string' && u) mediaUrlsToDelete.push(u);
      }
    }
  }
  for (const r of supMedia.data || []) {
    if (r.nib_doc_url) mediaUrlsToDelete.push(str(r.nib_doc_url));
    if (r.npwp_doc_url) mediaUrlsToDelete.push(str(r.npwp_doc_url));
    if (r.ktp_director_doc_url) mediaUrlsToDelete.push(str(r.ktp_director_doc_url));
  }
  for (const r of cusMedia.data || []) {
    if (r.nib_doc_url) mediaUrlsToDelete.push(str(r.nib_doc_url));
    if (r.npwp_doc_url) mediaUrlsToDelete.push(str(r.npwp_doc_url));
  }
  for (const r of poMedia.data || []) {
    if (Array.isArray(r.attachment_urls)) {
      for (const u of r.attachment_urls) {
        if (typeof u === 'string' && u) mediaUrlsToDelete.push(u);
      }
    }
  }
  for (const r of soMedia.data || []) {
    if (r.pod_image_url) mediaUrlsToDelete.push(str(r.pod_image_url));
  }

  const tablesToClear: ErpTableName[] = [
    'catalog_items',
    'catalog_categories',
    'purchase_order_logs',
    'invoice_payments',
    'purchase_orders',
    'invoices',
    'sales_orders',
    'sales_quotations',
    'vendor_rfqs',
    'goods_returns',
    'inventory_batches',
    'accounting_period_locks',
    'monthly_budgets',
    'stock_movements',
    'journal_entries',
    'chart_of_accounts',
    'products',
    'suppliers',
    'customers',
    'warehouses',
    'categories',
    'uoms',
    'notifications',
    'audit_logs',
  ];

  for (const tbl of tablesToClear) {
    const { error } = await supabase.from(tbl).delete().eq('company_id', companyId);
    if ((tbl === 'catalog_items' || tbl === 'catalog_categories') && isTableMissingError(error)) {
      continue;
    }
    throwIfError(error, `${tbl}.reset`);
  }

  await deleteStorageFilesByUrls(mediaUrlsToDelete);

  await saveSupabaseRecord(
    'settings',
    companyId,
    {
      ...currentSettings,
      initialSeedCompleted: true,
      updatedBy: actorUid,
    },
    false,
    companyId
  );

  return { deletedRows: 0 };
}

export async function seedInitialDataToSupabase(
  companyId: string,
  actorUid: string,
  currentSettings: CompanySettings
): Promise<boolean> {
  const [coaCheck, whCheck, prodCheck] = await Promise.all([
    supabase.from('chart_of_accounts').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('warehouses').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
  ]);
  throwIfError(coaCheck.error, 'seed.check.coa');
  throwIfError(whCheck.error, 'seed.check.warehouses');
  throwIfError(prodCheck.error, 'seed.check.products');

  if ((coaCheck.count || 0) > 0 || (whCheck.count || 0) > 0 || (prodCheck.count || 0) > 0) {
    await markSeedCompletedInSupabase(companyId, actorUid);
    return false;
  }

  const seed = remapSeedStateForCompany(createInitialSeedState(), companyId, actorUid);

  const upsertBatch = async (
    table: ErpTableName,
    items: Array<Record<string, unknown>>
  ): Promise<void> => {
    if (items.length === 0) return;
    const rows = items.map((item) => serializePayload(table, item, companyId));
    const { error } = await supabase.from(table).upsert(rows, { onConflict: 'id' });
    throwIfError(error, `${table}.seed`);
  };

  await upsertBatch('warehouses', seed.warehouses as unknown as Array<Record<string, unknown>>);
  await upsertBatch('categories', seed.categories as unknown as Array<Record<string, unknown>>);
  await upsertBatch('uoms', seed.uoms as unknown as Array<Record<string, unknown>>);
  await upsertBatch('suppliers', seed.suppliers as unknown as Array<Record<string, unknown>>);
  await upsertBatch('customers', seed.customers as unknown as Array<Record<string, unknown>>);
  await upsertBatch('products', seed.products as unknown as Array<Record<string, unknown>>);
  await upsertBatch('chart_of_accounts', seed.chartOfAccounts as unknown as Array<Record<string, unknown>>);

  await upsertBatch('sales_quotations', seed.salesQuotations as unknown as Array<Record<string, unknown>>);
  await upsertBatch('purchase_orders', seed.purchaseOrders as unknown as Array<Record<string, unknown>>);

  const poLogRows: Array<Record<string, unknown>> = [];
  for (const po of seed.purchaseOrders) {
    for (const log of po.logs || []) {
      poLogRows.push({
        id: log.id,
        purchase_order_id: po.id,
        action: log.action,
        actorId: log.actorId,
        actorName: log.actorName,
        note: log.note ?? null,
        timestamp: log.timestamp,
      });
    }
  }
  await upsertBatch('purchase_order_logs', poLogRows);

  await upsertBatch('sales_orders', seed.salesOrders as unknown as Array<Record<string, unknown>>);
  await upsertBatch('vendor_rfqs', seed.vendorRfqs as unknown as Array<Record<string, unknown>>);
  await upsertBatch('goods_returns', seed.goodsReturns as unknown as Array<Record<string, unknown>>);

  await upsertBatch('inventory_batches', seed.inventoryBatches as unknown as Array<Record<string, unknown>>);
  await upsertBatch('stock_movements', seed.stockMovements as unknown as Array<Record<string, unknown>>);

  await upsertBatch('invoices', seed.invoices as unknown as Array<Record<string, unknown>>);

  const paymentRows: Array<Record<string, unknown>> = [];
  for (const inv of seed.invoices) {
    for (const pay of inv.payments || []) {
      paymentRows.push({
        id: pay.id,
        invoice_id: inv.id,
        amount: pay.amount,
        currency: pay.currency,
        exchangeRate: pay.exchangeRate ?? 16250,
        paymentMethod: pay.paymentMethod,
        referenceNo: pay.referenceNo ?? '',
        notes: pay.notes ?? '',
        recordedBy: pay.recordedBy,
        recordedByName: pay.recordedByName ?? '',
        paidAt: pay.paidAt,
      });
    }
  }
  await upsertBatch('invoice_payments', paymentRows);

  await upsertBatch('journal_entries', seed.journalEntries as unknown as Array<Record<string, unknown>>);
  await upsertBatch('accounting_period_locks', seed.periodClosings as unknown as Array<Record<string, unknown>>);
  await upsertBatch('monthly_budgets', seed.budgets as unknown as Array<Record<string, unknown>>);

  await upsertBatch('audit_logs', seed.auditLogs as unknown as Array<Record<string, unknown>>);
  await upsertBatch('notifications', seed.notifications as unknown as Array<Record<string, unknown>>);
  try {
    await upsertBatch('catalog_categories', seed.catalogCategories as unknown as Array<Record<string, unknown>>);
    await upsertBatch('catalog_items', seed.catalogItems as unknown as Array<Record<string, unknown>>);
  } catch (err) {
    logger.warn('[Seed catalog warning]', err);
  }
  try {
    for (const rule of seed.approvalRules) {
      await upsertApprovalRuleInSupabase(rule, companyId);
    }
    for (const req of seed.approvalRequests) {
      await upsertApprovalRequestInSupabase(req, companyId);
    }
  } catch (err) {
    logger.warn('[Seed approval warning]', err);
  }

  await saveSupabaseRecord(
    'settings',
    companyId,
    {
      ...seed.settings,
      companyName: currentSettings.companyName || seed.settings.companyName,
      email: currentSettings.email || seed.settings.email,
      initialSeedCompleted: true,
      updatedBy: actorUid,
    },
    false,
    companyId
  );

  return true;
}

export type ServerPaginatedCollectionKey =
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'purchaseOrders'
  | 'salesOrders'
  | 'salesQuotations'
  | 'vendorRfqs'
  | 'goodsReturns'
  | 'inventoryBatches'
  | 'stockMovements'
  | 'invoices'
  | 'journalEntries'
  | 'auditLogs'
  | 'goodsReceipts'
  | 'deliveryOrders'
  | 'landedCosts'
  | 'approvalRequests';

export type ServerPeriodFilter = 'all' | 'month' | '30d' | '90d';

export interface ServerQueryParams {
  companyId: string;
  collection: ServerPaginatedCollectionKey;
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  periodPreset?: ServerPeriodFilter;
  dateFrom?: string;
  dateTo?: string;
  ledgerType?: 'AP' | 'AR' | 'ALL';
  returnType?: 'PURCHASE_RETURN' | 'SALES_RETURN' | 'ALL';
  warehouseId?: string;
  journalType?: string;
  sortField?: string;
  sortAsc?: boolean;
}

export interface ServerPaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  from: number;
  to: number;
}

export interface ServerCollectionDescriptor {
  table: string;
  defaultSortField: string;
  defaultSortAsc: boolean;
  dateColumn: string;
  statusColumn?: string;
  warehouseColumn?: string;
  searchColumns: string[];
  allowedSortFields: string[];
}

const SERVER_COLLECTION_DESCRIPTORS: Record<
  ServerPaginatedCollectionKey,
  ServerCollectionDescriptor
> = {
  products: {
    table: 'products',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    searchColumns: ['sku', 'name', 'brand', 'category_name', 'sub_category_name'],
    allowedSortFields: ['created_at', 'name', 'sku', 'buy_price', 'sell_price'],
  },
  suppliers: {
    table: 'suppliers',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'verification_status',
    searchColumns: ['code', 'name', 'vendor_category', 'email', 'contact_person'],
    allowedSortFields: ['created_at', 'name', 'code'],
  },
  customers: {
    table: 'customers',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'verification_status',
    searchColumns: ['code', 'name', 'email', 'contact_person'],
    allowedSortFields: ['created_at', 'name', 'code', 'credit_limit'],
  },
  purchaseOrders: {
    table: 'purchase_orders',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['po_number', 'supplier_name', 'warehouse_name', 'notes'],
    allowedSortFields: ['created_at', 'po_number', 'total_amount', 'expected_date'],
  },
  salesOrders: {
    table: 'sales_orders',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['so_number', 'customer_name', 'invoice_number', 'warehouse_name'],
    allowedSortFields: ['created_at', 'so_number', 'total_amount', 'due_date'],
  },
  salesQuotations: {
    table: 'sales_quotations',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['quotation_number', 'customer_name', 'converted_so_number'],
    allowedSortFields: ['created_at', 'quotation_number', 'total_amount'],
  },
  vendorRfqs: {
    table: 'vendor_rfqs',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['rfq_number', 'title', 'warehouse_name', 'awarded_po_number'],
    allowedSortFields: ['created_at', 'rfq_number', 'deadline_date'],
  },
  goodsReturns: {
    table: 'goods_returns',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['return_number', 'reference_order_number', 'counterparty_name'],
    allowedSortFields: ['created_at', 'return_number', 'return_date', 'total_amount'],
  },
  inventoryBatches: {
    table: 'inventory_batches',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['product_sku', 'product_name', 'batch_number', 'serial_number', 'warehouse_name'],
    allowedSortFields: ['created_at', 'expiry_date', 'qty'],
  },
  stockMovements: {
    table: 'stock_movements',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'type',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['movement_number', 'reference_number', 'product_sku', 'product_name', 'warehouse_name'],
    allowedSortFields: ['created_at', 'movement_number', 'quantity_delta'],
  },
  invoices: {
    table: 'invoices',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'issue_date',
    statusColumn: 'status',
    searchColumns: ['invoice_number', 'counterparty_name', 'reference_order_number', 'tax_invoice_number'],
    allowedSortFields: ['created_at', 'issue_date', 'due_date', 'total_amount', 'balance_due'],
  },
  journalEntries: {
    table: 'journal_entries',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'entry_date',
    statusColumn: 'status',
    searchColumns: ['entry_number', 'description', 'reference_number', 'source_module'],
    allowedSortFields: ['created_at', 'entry_date', 'entry_number', 'total_debit_idr'],
  },
  auditLogs: {
    table: 'audit_logs',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'created_at',
    statusColumn: 'module',
    searchColumns: ['module', 'action', 'target_label', 'actor_email', 'details'],
    allowedSortFields: ['created_at', 'module', 'action'],
  },
  goodsReceipts: {
    table: 'goods_receipts',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'receipt_date',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['grpo_number', 'purchase_order_number', 'supplier_name', 'warehouse_name'],
    allowedSortFields: ['created_at', 'receipt_date', 'grpo_number', 'total_amount'],
  },
  deliveryOrders: {
    table: 'delivery_orders',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'delivery_date',
    statusColumn: 'status',
    warehouseColumn: 'warehouse_id',
    searchColumns: ['do_number', 'sales_order_number', 'customer_name', 'warehouse_name'],
    allowedSortFields: ['created_at', 'delivery_date', 'do_number', 'total_amount'],
  },
  landedCosts: {
    table: 'landed_costs',
    defaultSortField: 'created_at',
    defaultSortAsc: false,
    dateColumn: 'posting_date',
    statusColumn: 'status',
    searchColumns: ['landed_cost_number', 'goods_receipt_number', 'vendor_name', 'reference_bill_no'],
    allowedSortFields: ['created_at', 'posting_date', 'total_landed_cost_idr'],
  },
  approvalRequests: {
    table: 'approval_requests',
    defaultSortField: 'requested_at',
    defaultSortAsc: false,
    dateColumn: 'requested_at',
    statusColumn: 'status',
    searchColumns: ['request_number', 'document_number', 'counterparty_name', 'trigger_summary'],
    allowedSortFields: ['requested_at', 'document_amount_idr', 'status'],
  },
};

export function sanitizePostgrestSearchTerm(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[,()*%'"\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

export function calculatePaginationRange(
  pageInput: number = 1,
  pageSizeInput: number = 25,
  totalCountInput: number = 0
): {
  page: number;
  pageSize: number;
  from: number;
  to: number;
  totalPages: number;
} {
  const pageSize = Math.max(1, Math.min(200, Math.floor(Number(pageSizeInput) || 25)));
  const safeTotal = Math.max(0, Math.floor(Number(totalCountInput) || 0));
  const totalPages = Math.max(1, Math.ceil(safeTotal / pageSize));
  const rawPage = Math.max(1, Math.floor(Number(pageInput) || 1));
  const page = safeTotal > 0 ? Math.min(rawPage, totalPages) : rawPage;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to, totalPages };
}

export function resolvePeriodDateCutoffIso(
  preset?: ServerPeriodFilter,
  now: Date = new Date()
): string | null {
  if (!preset || preset === 'all') return null;
  if (preset === 'month') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
    return start.toISOString();
  }
  const days = preset === '30d' ? 30 : 90;
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return cutoff.toISOString();
}

export function buildServerCollectionPlan(
  params: Omit<ServerQueryParams, 'companyId'>,
  now: Date = new Date()
) {
  const descriptor = SERVER_COLLECTION_DESCRIPTORS[params.collection];
  const { page, pageSize, from, to } = calculatePaginationRange(
    params.page ?? 1,
    params.pageSize ?? 25,
    0
  );
  const normalizedSearch = sanitizePostgrestSearchTerm(params.search);
  const sortField =
    params.sortField && descriptor.allowedSortFields.includes(params.sortField)
      ? params.sortField
      : descriptor.defaultSortField;
  const sortAsc = params.sortAsc ?? descriptor.defaultSortAsc;
  const periodCutoffIso = resolvePeriodDateCutoffIso(params.periodPreset, now);

  const orSearchClause =
    normalizedSearch && descriptor.searchColumns.length > 0
      ? descriptor.searchColumns.map((col) => `${col}.ilike.%${normalizedSearch}%`).join(',')
      : null;

  return {
    table: descriptor.table,
    descriptor,
    page,
    pageSize,
    from,
    to,
    sortField,
    sortAsc,
    normalizedSearch,
    orSearchClause,
    periodCutoffIso,
    statusFilter:
      params.status && params.status !== 'ALL' && descriptor.statusColumn
        ? { column: descriptor.statusColumn, value: params.status }
        : null,
    warehouseFilter:
      params.warehouseId && params.warehouseId !== 'ALL' && descriptor.warehouseColumn
        ? { column: descriptor.warehouseColumn, value: params.warehouseId }
        : null,
  };
}

export async function fetchPaginatedErpCollection<T = Record<string, unknown>>(
  params: ServerQueryParams
): Promise<ServerPaginatedResult<T>> {
  const plan = buildServerCollectionPlan(params);

  let query = supabase
    .from(plan.table)
    .select('*', { count: 'exact' })
    .eq('company_id', params.companyId);

  if (plan.statusFilter) {
    query = query.eq(plan.statusFilter.column, plan.statusFilter.value);
  }
  if (plan.warehouseFilter) {
    query = query.eq(plan.warehouseFilter.column, plan.warehouseFilter.value);
  }
  if (params.collection === 'invoices' && params.ledgerType && params.ledgerType !== 'ALL') {
    query = query.eq('ledger_type', params.ledgerType);
  }
  if (params.collection === 'goodsReturns' && params.returnType && params.returnType !== 'ALL') {
    query = query.eq('return_type', params.returnType);
  }
  if (params.collection === 'journalEntries' && params.journalType && params.journalType !== 'ALL') {
    query = query.eq('journal_type', params.journalType);
  }

  const effectiveDateFrom =
    params.dateFrom && params.dateFrom.trim()
      ? params.dateFrom.trim()
      : plan.periodCutoffIso
        ? plan.descriptor.dateColumn.endsWith('_date')
          ? plan.periodCutoffIso.slice(0, 10)
          : plan.periodCutoffIso
        : null;
  if (effectiveDateFrom) {
    query = query.gte(plan.descriptor.dateColumn, effectiveDateFrom);
  }
  if (params.dateTo && params.dateTo.trim()) {
    query = query.lte(plan.descriptor.dateColumn, params.dateTo.trim());
  }
  if (plan.orSearchClause) {
    query = query.or(plan.orSearchClause);
  }

  query = query
    .order(plan.sortField, { ascending: plan.sortAsc })
    .range(plan.from, plan.to);

  const res = await query;
  if (res.error) {
    if (
      isTableMissingError(res.error) &&
      ['goodsReceipts', 'deliveryOrders', 'landedCosts', 'approvalRequests'].includes(
        params.collection
      )
    ) {
      return {
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: plan.pageSize,
        totalPages: 1,
        from: 0,
        to: 0,
      };
    }
    throwIfError(res.error, `${plan.table}.paginated`);
  }

  const rows = (res.data || []) as Array<Record<string, unknown>>;
  const totalCount = res.count ?? rows.length;
  const rangeMeta = calculatePaginationRange(plan.page, plan.pageSize, totalCount);
  const pageIds = rows.map((r) => str(r.id)).filter(Boolean);

  let mappedItems: unknown[] = [];

  switch (params.collection) {
    case 'products':
      mappedItems = rows.map(mapProductRow);
      break;
    case 'suppliers':
      mappedItems = rows.map(mapSupplierRow);
      break;
    case 'customers':
      mappedItems = rows.map(mapCustomerRow);
      break;
    case 'purchaseOrders': {
      const logsByPo = new Map<string, OrderLog[]>();
      if (pageIds.length > 0) {
        const logsRes = await supabase
          .from('purchase_order_logs')
          .select('*')
          .eq('company_id', params.companyId)
          .in('purchase_order_id', pageIds)
          .order('timestamp', { ascending: true });
        throwIfError(logsRes.error, 'purchase_order_logs.paginated');
        for (const r of logsRes.data || []) {
          const poId = str((r as Record<string, unknown>).purchase_order_id);
          const list = logsByPo.get(poId) || [];
          list.push(mapPoLogRow(r as Record<string, unknown>));
          logsByPo.set(poId, list);
        }
      }
      mappedItems = rows.map((r) => mapPoRow(r, logsByPo));
      break;
    }
    case 'salesOrders':
      mappedItems = rows.map(mapSoRow);
      break;
    case 'salesQuotations':
      mappedItems = rows.map(mapQuotationRow);
      break;
    case 'vendorRfqs':
      mappedItems = rows.map(mapRfqRow);
      break;
    case 'goodsReturns':
      mappedItems = rows.map(mapGoodsReturnRow);
      break;
    case 'inventoryBatches':
      mappedItems = rows.map(mapBatchRow);
      break;
    case 'stockMovements':
      mappedItems = rows.map(mapStockMovementRow);
      break;
    case 'invoices': {
      const payByInv = new Map<string, InvoicePayment[]>();
      if (pageIds.length > 0) {
        const payRes = await supabase
          .from('invoice_payments')
          .select('*')
          .eq('company_id', params.companyId)
          .in('invoice_id', pageIds)
          .order('paid_at', { ascending: true });
        throwIfError(payRes.error, 'invoice_payments.paginated');
        for (const r of payRes.data || []) {
          const invId = str((r as Record<string, unknown>).invoice_id);
          const list = payByInv.get(invId) || [];
          list.push(mapInvoicePaymentRow(r as Record<string, unknown>));
          payByInv.set(invId, list);
        }
      }
      mappedItems = rows.map((r) => mapInvoiceRow(r, payByInv));
      break;
    }
    case 'journalEntries':
      mappedItems = rows.map(mapJournalRow);
      break;
    case 'auditLogs':
      mappedItems = rows.map(mapAuditRow);
      break;
    case 'goodsReceipts': {
      const itemsByGrpo = new Map<string, GoodsReceiptItem[]>();
      if (pageIds.length > 0) {
        const grItemsRes = await supabase
          .from('goods_receipt_items')
          .select('*')
          .eq('company_id', params.companyId)
          .in('goods_receipt_id', pageIds)
          .order('po_item_index', { ascending: true });
        if (grItemsRes.error && !isTableMissingError(grItemsRes.error)) {
          throwIfError(grItemsRes.error, 'goods_receipt_items.paginated');
        }
        if (!grItemsRes.error) {
          for (const r of grItemsRes.data || []) {
            const grId = str((r as Record<string, unknown>).goods_receipt_id);
            const list = itemsByGrpo.get(grId) || [];
            list.push(mapGoodsReceiptItemRow(r as Record<string, unknown>));
            itemsByGrpo.set(grId, list);
          }
        }
      }
      mappedItems = rows.map((r) => mapGoodsReceiptRow(r, itemsByGrpo));
      break;
    }
    case 'deliveryOrders': {
      const itemsByDo = new Map<string, DeliveryOrderItem[]>();
      if (pageIds.length > 0) {
        const doItemsRes = await supabase
          .from('delivery_order_items')
          .select('*')
          .eq('company_id', params.companyId)
          .in('delivery_order_id', pageIds)
          .order('so_item_index', { ascending: true });
        if (doItemsRes.error && !isTableMissingError(doItemsRes.error)) {
          throwIfError(doItemsRes.error, 'delivery_order_items.paginated');
        }
        if (!doItemsRes.error) {
          for (const r of doItemsRes.data || []) {
            const doId = str((r as Record<string, unknown>).delivery_order_id);
            const list = itemsByDo.get(doId) || [];
            list.push(mapDeliveryOrderItemRow(r as Record<string, unknown>));
            itemsByDo.set(doId, list);
          }
        }
      }
      mappedItems = rows.map((r) => mapDeliveryOrderRow(r, itemsByDo));
      break;
    }
    case 'landedCosts': {
      const allocsByLc = new Map<string, LandedCostAllocation[]>();
      if (pageIds.length > 0) {
        const allocRes = await supabase
          .from('landed_cost_allocations')
          .select('*')
          .eq('company_id', params.companyId)
          .in('landed_cost_id', pageIds);
        if (allocRes.error && !isTableMissingError(allocRes.error)) {
          throwIfError(allocRes.error, 'landed_cost_allocations.paginated');
        }
        if (!allocRes.error) {
          for (const r of allocRes.data || []) {
            const lcId = str((r as Record<string, unknown>).landed_cost_id);
            const list = allocsByLc.get(lcId) || [];
            list.push(mapLandedCostAllocationRow(r as Record<string, unknown>));
            allocsByLc.set(lcId, list);
          }
        }
      }
      mappedItems = rows.map((r) => mapLandedCostRow(r, allocsByLc));
      break;
    }
    case 'approvalRequests':
      mappedItems = rows.map(mapApprovalRequestRow);
      break;
  }

  return {
    items: mappedItems as T[],
    totalCount,
    page: rangeMeta.page,
    pageSize: rangeMeta.pageSize,
    totalPages: rangeMeta.totalPages,
    from: rangeMeta.from,
    to: Math.min(totalCount, rangeMeta.from + mappedItems.length),
  };
}
