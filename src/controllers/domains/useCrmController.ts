import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  buildNextCustomerCode,
  buildNextLeadCode,
  getDefaultProbabilityForStage,
  validateStageTransition,
} from '../../features/crm/utils/crmHelpers';
import { emitErpTableMutation } from '../../lib/erpMutationBus';
import { calculateOrderTotals, getEffectiveTaxRatePercent, sanitizeString } from '../../models/erpLogic';
import {
  buildNextSequentialDocNumber,
  getDefaultQuotationOpeningText,
  getDefaultQuotationTerms,
  getDefaultSalesDeliveryLocation,
  getDefaultSalesIncoterm,
  getDefaultSalesOrderTerms,
  mapCustomerToPaymentTerm,
} from '../../models/orderTerms';
import { hasPermission } from '../../models/rbac';
import type {
  CrmActivity,
  CrmActivityType,
  CrmLead,
  CrmLeadItem,
  CrmLeadSource,
  CrmLeadStage,
  Customer,
  OrderItem,
  SalesOrder,
  SalesQuotation,
} from '../../models/types';
import {
  deleteSupabaseRecord,
  isTableMissingError,
  saveSupabaseRecord,
} from '../../services/supabaseService';
import type { DomainControllerDeps } from './controllerTypes';

function isMissingCrmTable(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: string; message?: unknown };
  return isTableMissingError({
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
    message: typeof candidate.message === 'string' ? candidate.message : String(err),
  });
}

export interface SaveCrmLeadInput {
  id?: string;
  isNew: boolean;
  companyName: string;
  contactName: string;
  phone?: string;
  email?: string;
  source: CrmLeadSource;
  stage?: CrmLeadStage;
  estimatedValueIdr: number;
  probabilityPercent?: number;
  expectedCloseDate?: string;
  nextFollowUpDate?: string;
  ownerId?: string | null;
  ownerName?: string;
  customerId?: string | null;
  lostReason?: string;
  notes?: string;
  items?: CrmLeadItem[];
}

export interface AddCrmActivityInput {
  leadId?: string | null;
  customerId?: string | null;
  activityType: CrmActivityType;
  summary: string;
  outcome?: string;
  followUpDate?: string;
  completed?: boolean;
}

export function useCrmController(deps: DomainControllerDeps) {
  const { authMode, activeCompanyId, currentUser, state, setState, makeId, recordAudit } = deps;

  const saveCrmLead = useCallback(
    async (input: SaveCrmLeadInput): Promise<CrmLead | null> => {
      if (!currentUser || !hasPermission(currentUser.role, 'crm:write')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin mengelola CRM.');
        return null;
      }

      const companyName = sanitizeString(input.companyName, 160);
      let contactName = sanitizeString(input.contactName, 120);
      if (!contactName || contactName.length < 2 || contactName === '-' || contactName === 'N/A') {
        contactName = input.customerId
          ? 'PIC Purchasing'
          : companyName
          ? `PIC ${companyName.slice(0, 40)}`
          : 'PIC Purchasing';
      }
      if (companyName.length < 2) {
        toast.error('Nama perusahaan wajib diisi minimal 2 karakter.');
        return null;
      }

      const targetStage: CrmLeadStage = input.stage || 'NEW';
      const check = validateStageTransition(targetStage, input.lostReason);
      if (!check.valid) {
        toast.error(check.error || 'Perubahan tahap tidak valid.');
        return null;
      }

      const now = new Date().toISOString();
      const leadId = input.isNew ? makeId('crm') : input.id || makeId('crm');
      const leads = state.crmLeads || [];
      const existing = leads.find((l) => l.id === leadId);
      const leadCode = existing?.leadCode || buildNextLeadCode(leads.map((l) => l.leadCode));

      const assignedOwner =
        state.users.find((u) => u.uid === (input.ownerId ?? existing?.ownerId)) ||
        (input.isNew ? currentUser : undefined);

      const lead: CrmLead = {
        id: leadId,
        companyId: activeCompanyId || existing?.companyId,
        leadCode,
        companyName,
        contactName,
        phone: sanitizeString(input.phone, 60),
        email: sanitizeString(input.email, 160),
        source: input.source || existing?.source || 'WHATSAPP',
        stage: targetStage,
        estimatedValueIdr: Math.max(0, Number(input.estimatedValueIdr) || 0),
        probabilityPercent:
          typeof input.probabilityPercent === 'number'
            ? Math.max(0, Math.min(100, input.probabilityPercent))
            : getDefaultProbabilityForStage(targetStage),
        expectedCloseDate: sanitizeString(input.expectedCloseDate, 32),
        nextFollowUpDate: sanitizeString(input.nextFollowUpDate, 32),
        ownerId: input.ownerId ?? existing?.ownerId ?? assignedOwner?.uid ?? null,
        ownerName: sanitizeString(input.ownerName ?? existing?.ownerName ?? assignedOwner?.displayName, 120),
        customerId: input.customerId ?? existing?.customerId ?? null,
        convertedQuotationId: existing?.convertedQuotationId ?? null,
        convertedQuotationNumber: existing?.convertedQuotationNumber,
        convertedSoId: existing?.convertedSoId ?? null,
        convertedSoNumber: existing?.convertedSoNumber,
        lostReason: targetStage === 'LOST' ? sanitizeString(input.lostReason, 240) : '',
        externalRefCode: existing?.externalRefCode,
        items: input.items ?? existing?.items ?? [],
        notes: sanitizeString(input.notes, 1000),
        createdBy: existing?.createdBy || currentUser.uid,
        createdByName: existing?.createdByName || currentUser.displayName,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevSnap = state.crmLeads || [];
      setState((prev) => ({
        ...prev,
        crmLeads: input.isNew
          ? [lead, ...(prev.crmLeads || [])]
          : (prev.crmLeads || []).map((l) => (l.id === leadId ? lead : l)),
      }));
      emitErpTableMutation(['crm_leads']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('crmLeads', leadId, { ...lead }, input.isNew, activeCompanyId);
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({ ...prev, crmLeads: prevSnap }));
            toast.error(`Gagal menyimpan prospek CRM: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return null;
          }
          toast.warning('Tabel CRM belum tersedia di Supabase — jalankan migration CRM terbaru.');
        }
      }

      await recordAudit(
        'CRM',
        input.isNew ? `Tambah Prospek ${leadCode}` : `Update Prospek ${leadCode}`,
        leadId,
        leadCode,
        `${companyName} (${targetStage})`
      );
      toast.success(input.isNew ? `Prospek ${leadCode} ditambahkan ke pipeline.` : `${leadCode} berhasil diperbarui.`);
      return lead;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.crmLeads, state.users]
  );

  const moveCrmLeadStage = useCallback(
    async (leadId: string, nextStage: CrmLeadStage, lostReason?: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'crm:write')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin mengubah tahap CRM.');
        return false;
      }
      const target = (state.crmLeads || []).find((l) => l.id === leadId);
      if (!target) return false;
      if (target.stage === nextStage) return true;

      const check = validateStageTransition(nextStage, lostReason);
      if (!check.valid) {
        toast.error(check.error || 'Alasan kalah wajib diisi.');
        return false;
      }

      const now = new Date().toISOString();
      const updatedLead: CrmLead = {
        ...target,
        stage: nextStage,
        probabilityPercent: getDefaultProbabilityForStage(nextStage),
        lostReason: nextStage === 'LOST' ? sanitizeString(lostReason, 240) : '',
        updatedAt: now,
      };
      const logActivity: CrmActivity = {
        id: makeId('cact'),
        companyId: activeCompanyId || undefined,
        leadId,
        customerId: target.customerId || null,
        activityType: 'STAGE_CHANGE',
        summary: `Tahap berubah: ${target.stage} → ${nextStage}`,
        outcome: nextStage === 'LOST' && lostReason ? `Alasan: ${lostReason}` : undefined,
        completed: true,
        completedAt: now,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevLeads = state.crmLeads || [];
      const prevActs = state.crmActivities || [];
      setState((prev) => ({
        ...prev,
        crmLeads: (prev.crmLeads || []).map((l) => (l.id === leadId ? updatedLead : l)),
        crmActivities: [logActivity, ...(prev.crmActivities || [])],
      }));
      emitErpTableMutation(['crm_leads', 'crm_activities']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'crmLeads',
            leadId,
            {
              stage: updatedLead.stage,
              probabilityPercent: updatedLead.probabilityPercent,
              lostReason: updatedLead.lostReason,
              updatedAt: now,
            },
            false,
            activeCompanyId
          );
          await saveSupabaseRecord('crmActivities', logActivity.id, { ...logActivity }, true, activeCompanyId);
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({ ...prev, crmLeads: prevLeads, crmActivities: prevActs }));
            toast.error(`Gagal memindahkan tahap deal: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return false;
          }
        }
      }

      await recordAudit('CRM', `Ubah Tahap ${target.leadCode}`, leadId, target.leadCode, `${target.stage} -> ${nextStage}`);
      toast.success(`${target.leadCode} dipindahkan ke ${nextStage}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.crmActivities, state.crmLeads]
  );

  const deleteCrmLead = useCallback(
    async (leadId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'crm:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const target = (state.crmLeads || []).find((l) => l.id === leadId);
      if (!target) return false;
      const prevLeads = state.crmLeads || [];
      const prevActs = state.crmActivities || [];
      setState((prev) => ({
        ...prev,
        crmLeads: (prev.crmLeads || []).filter((l) => l.id !== leadId),
        crmActivities: (prev.crmActivities || []).filter((a) => a.leadId !== leadId),
      }));
      emitErpTableMutation(['crm_leads', 'crm_activities']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('crmLeads', leadId, activeCompanyId);
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({ ...prev, crmLeads: prevLeads, crmActivities: prevActs }));
            toast.error(`Gagal menghapus prospek: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return false;
          }
        }
      }
      await recordAudit('CRM', `Hapus Prospek ${target.leadCode}`, leadId, target.leadCode, target.companyName);
      toast.success(`Prospek ${target.leadCode} dihapus.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.crmActivities, state.crmLeads]
  );

  const addCrmActivity = useCallback(
    async (input: AddCrmActivityInput): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'crm:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const summary = sanitizeString(input.summary, 400);
      if (summary.length < 3) {
        toast.error('Ringkasan aktivitas wajib diisi minimal 3 karakter.');
        return false;
      }

      const now = new Date().toISOString();
      const actId = makeId('cact');
      const followUpDate = sanitizeString(input.followUpDate, 32);
      const activity: CrmActivity = {
        id: actId,
        companyId: activeCompanyId || undefined,
        leadId: input.leadId || null,
        customerId: input.customerId || null,
        activityType: input.activityType,
        summary,
        outcome: sanitizeString(input.outcome, 500),
        followUpDate: followUpDate || undefined,
        completed: input.completed === true,
        ...(input.completed ? { completedAt: now } : {}),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevActs = state.crmActivities || [];
      const prevLeads = state.crmLeads || [];

      setState((prev) => ({
        ...prev,
        crmActivities: [activity, ...(prev.crmActivities || [])],
        crmLeads:
          input.leadId && followUpDate
            ? (prev.crmLeads || []).map((l) =>
                l.id === input.leadId ? { ...l, nextFollowUpDate: followUpDate, updatedAt: now } : l
              )
            : prev.crmLeads,
      }));
      emitErpTableMutation(['crm_activities', 'crm_leads']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('crmActivities', actId, { ...activity }, true, activeCompanyId);
          if (input.leadId && followUpDate) {
            await saveSupabaseRecord(
              'crmLeads',
              input.leadId,
              { nextFollowUpDate: followUpDate, updatedAt: now },
              false,
              activeCompanyId
            );
          }
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({ ...prev, crmActivities: prevActs, crmLeads: prevLeads }));
            toast.error(`Gagal mencatat aktivitas: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return false;
          }
        }
      }

      toast.success('Aktivitas & jadwal follow-up berhasil dicatat.');
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, setState, state.crmActivities, state.crmLeads]
  );

  const toggleCrmActivityCompleted = useCallback(
    async (activityId: string, completed: boolean): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'crm:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const target = (state.crmActivities || []).find((a) => a.id === activityId);
      if (!target) return false;
      const now = new Date().toISOString();
      const prevActs = state.crmActivities || [];
      setState((prev) => ({
        ...prev,
        crmActivities: (prev.crmActivities || []).map((a) =>
          a.id === activityId
            ? { ...a, completed, completedAt: completed ? now : undefined, updatedAt: now }
            : a
        ),
      }));
      emitErpTableMutation(['crm_activities']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'crmActivities',
            activityId,
            { completed, completedAt: completed ? now : null, updatedAt: now },
            false,
            activeCompanyId
          );
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({ ...prev, crmActivities: prevActs }));
            toast.error('Gagal memperbarui status follow-up.');
            return false;
          }
        }
      }
      toast.success(completed ? 'Follow-up ditandai selesai.' : 'Follow-up dibuka kembali.');
      return true;
    },
    [activeCompanyId, authMode, currentUser, setState, state.crmActivities]
  );

  const ensureCustomerForLead = useCallback(
    async (lead: CrmLead): Promise<Customer | null> => {
      const existingById = lead.customerId
        ? state.customers.find((c) => c.id === lead.customerId)
        : undefined;
      if (existingById) return existingById;

      const existingByName = state.customers.find(
        (c) => c.name.trim().toLowerCase() === lead.companyName.trim().toLowerCase()
      );
      if (existingByName) return existingByName;

      if (!currentUser || !hasPermission(currentUser.role, 'buyer:write')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin membuat Master Customer.');
        return null;
      }

      const now = new Date().toISOString();
      const custId = makeId('cus');
      const isDirector = hasPermission(currentUser.role, 'partner:approve');
      const newCustomer: Customer = {
        id: custId,
        code: buildNextCustomerCode(state.customers.map((c) => c.code)),
        name: lead.companyName,
        contactPerson: lead.contactName,
        phone: lead.phone || '',
        email: lead.email || '',
        picPurchasingName: lead.contactName,
        picPurchasingPhone: lead.phone || '',
        paymentScheme: 'CBD',
        creditLimit: 0,
        paymentTermDays: 0,
        verificationStatus: isDirector ? 'Verified' : 'Pending',
        active: true,
        createdBy: currentUser.uid,
        createdAt: now,
        updatedAt: now,
      };

      const prevCustomers = state.customers;
      const prevLeadsForCust = state.crmLeads || [];
      setState((prev) => ({
        ...prev,
        customers: [newCustomer, ...prev.customers],
        crmLeads: (prev.crmLeads || []).map((l) =>
          l.id === lead.id ? { ...l, customerId: custId, updatedAt: now } : l
        ),
      }));
      emitErpTableMutation(['customers', 'crm_leads']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('customers', custId, { ...newCustomer }, true, activeCompanyId);
          await saveSupabaseRecord(
            'crmLeads',
            lead.id,
            { customerId: custId, updatedAt: now },
            false,
            activeCompanyId
          );
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({ ...prev, customers: prevCustomers, crmLeads: prevLeadsForCust }));
            toast.error(`Gagal menyimpan customer baru: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return null;
          }
        }
      }

      await recordAudit(
        'CRM',
        `Konversi Prospek ke Customer ${newCustomer.code}`,
        lead.id,
        lead.leadCode,
        lead.companyName
      );
      return newCustomer;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state.customers]
  );

  const convertLeadToCustomer = useCallback(
    async (leadId: string): Promise<Customer | null> => {
      const lead = (state.crmLeads || []).find((l) => l.id === leadId);
      if (!lead) return null;
      const cust = await ensureCustomerForLead(lead);
      if (cust) {
        toast.success(`${lead.companyName} terdaftar di Master Customer (${cust.code}).`);
      }
      return cust;
    },
    [ensureCustomerForLead, state.crmLeads]
  );

  const buildOrderItemsFromLead = useCallback(
    (lead: CrmLead): OrderItem[] => {
      const fallbackProd = state.products[0];
      if (!lead.items || lead.items.length === 0) {
        if (!fallbackProd) return [];
        return [
          {
            productId: fallbackProd.id,
            sku: fallbackProd.sku,
            productName: `${lead.companyName} — Paket Pengadaan (${lead.leadCode})`,
            uomCode: fallbackProd.uomCode,
            qty: 1,
            fulfilledQty: 0,
            unitPrice: Math.max(0, lead.estimatedValueIdr || fallbackProd.sellPrice || 0),
            lineTotal: Math.max(0, lead.estimatedValueIdr || fallbackProd.sellPrice || 0),
          },
        ];
      }
      return lead.items.map((item) => {
        const matched =
          state.products.find((p) => p.id === item.productId) ||
          (item.sku ? state.products.find((p) => p.sku.toLowerCase() === item.sku!.toLowerCase()) : undefined);
        const qty = Math.max(1, Number(item.qty) || 1);
        const unitPrice = Math.max(0, Number(item.estimatedUnitPrice ?? matched?.sellPrice ?? 0));
        return {
          productId: matched?.id || fallbackProd?.id || item.id,
          sku: item.sku || matched?.sku || 'CUSTOM',
          productName: item.name,
          uomCode: item.unitLabel || matched?.uomCode || 'PCS',
          qty,
          fulfilledQty: 0,
          unitPrice,
          lineTotal: qty * unitPrice,
        };
      });
    },
    [state.products]
  );

  const convertLeadToQuotation = useCallback(
    async (leadId: string): Promise<SalesQuotation | null> => {
      if (!currentUser || !hasPermission(currentUser.role, 'quotation:write')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin membuat Quotation.');
        return null;
      }
      const lead = (state.crmLeads || []).find((l) => l.id === leadId);
      if (!lead) return null;
      const warehouse = state.warehouses.find((w) => w.active) || state.warehouses[0];
      if (!warehouse) {
        toast.error('Tambahkan minimal 1 gudang aktif di Master Data sebelum membuat Quotation.');
        return null;
      }
      const customer = await ensureCustomerForLead(lead);
      if (!customer) return null;

      const orderItems = buildOrderItemsFromLead(lead);
      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const now = new Date().toISOString();
      const validUntilDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
      const qtId = makeId('qt');
      const quotationNumber = buildNextSequentialDocNumber(
        'QTN-2026-',
        state.salesQuotations.map((q) => q.quotationNumber),
        1
      );

      const resolvedPayment = mapCustomerToPaymentTerm(customer);
      const resolvedIncoterm = getDefaultSalesIncoterm();
      const quotation: SalesQuotation = {
        id: qtId,
        quotationNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: 'IDR',
        status: 'Draft',
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        validUntil: validUntilDate,
        validityPeriod: '14 Hari Kalender',
        leadTime: '3-5 Hari Kerja setelah PO diterima',
        paymentTerm: resolvedPayment.paymentTerm,
        ...(resolvedPayment.paymentTermCustom ? { paymentTermCustom: resolvedPayment.paymentTermCustom } : {}),
        incoterm: resolvedIncoterm,
        deliveryLocation: getDefaultSalesDeliveryLocation(resolvedIncoterm, customer, warehouse),
        termsAndConditions: getDefaultQuotationTerms(),
        openingText: getDefaultQuotationOpeningText(state.settings.companyName),
        notes: `Dikonversi dari CRM ${lead.leadCode}${lead.externalRefCode ? ` (${lead.externalRefCode})` : ''}. ${lead.notes || ''}`.trim(),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const nextStage: CrmLeadStage =
        lead.stage === 'NEW' || lead.stage === 'QUALIFIED' ? 'PROPOSAL' : lead.stage;

      const prevQuotations = state.salesQuotations;
      const prevLeadsForQt = state.crmLeads || [];
      setState((prev) => ({
        ...prev,
        salesQuotations: [quotation, ...prev.salesQuotations],
        crmLeads: (prev.crmLeads || []).map((l) =>
          l.id === lead.id
            ? {
                ...l,
                customerId: customer.id,
                convertedQuotationId: qtId,
                convertedQuotationNumber: quotationNumber,
                stage: nextStage,
                probabilityPercent: getDefaultProbabilityForStage(nextStage),
                updatedAt: now,
              }
            : l
        ),
      }));
      emitErpTableMutation(['sales_quotations', 'crm_leads']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesQuotations', qtId, { ...quotation }, true, activeCompanyId);
          await saveSupabaseRecord(
            'crmLeads',
            lead.id,
            {
              customerId: customer.id,
              convertedQuotationId: qtId,
              convertedQuotationNumber: quotationNumber,
              stage: nextStage,
              probabilityPercent: getDefaultProbabilityForStage(nextStage),
              updatedAt: now,
            },
            false,
            activeCompanyId
          );
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({
              ...prev,
              salesQuotations: prevQuotations,
              crmLeads: prevLeadsForQt,
            }));
            toast.error(`Gagal menyimpan Quotation: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return null;
          }
        }
      }

      await recordAudit(
        'CRM',
        `Konversi ${lead.leadCode} ke Quotation ${quotationNumber}`,
        qtId,
        quotationNumber,
        customer.name
      );
      toast.success(`Quotation ${quotationNumber} berhasil dibuat dari ${lead.leadCode}!`);
      return quotation;
    },
    [
      activeCompanyId,
      authMode,
      buildOrderItemsFromLead,
      currentUser,
      ensureCustomerForLead,
      makeId,
      recordAudit,
      setState,
      state.crmLeads,
      state.salesQuotations,
      state.settings,
      state.warehouses,
    ]
  );

  const convertLeadToSalesOrder = useCallback(
    async (leadId: string): Promise<SalesOrder | null> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Akses ditolak: Role Anda tidak memiliki izin membuat Sales Order.');
        return null;
      }
      const lead = (state.crmLeads || []).find((l) => l.id === leadId);
      if (!lead) return null;
      const warehouse = state.warehouses.find((w) => w.active) || state.warehouses[0];
      if (!warehouse) {
        toast.error('Tambahkan minimal 1 gudang aktif di Master Data sebelum membuat SO.');
        return null;
      }
      const customer = await ensureCustomerForLead(lead);
      if (!customer) return null;

      const orderItems = buildOrderItemsFromLead(lead);
      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const now = new Date().toISOString();
      const soId = makeId('so');
      const soNumber = buildNextSequentialDocNumber(
        'SO-2026-',
        state.salesOrders.map((s) => s.soNumber),
        1
      );

      const resolvedSoPayment = mapCustomerToPaymentTerm(customer);
      const resolvedSoIncoterm = getDefaultSalesIncoterm();
      const salesOrder: SalesOrder = {
        id: soId,
        soNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: 'IDR',
        status: 'Draft',
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        quotationId: lead.convertedQuotationId || undefined,
        quotationNumber: lead.convertedQuotationNumber || undefined,
        paymentTerm: resolvedSoPayment.paymentTerm,
        ...(resolvedSoPayment.paymentTermCustom ? { paymentTermCustom: resolvedSoPayment.paymentTermCustom } : {}),
        incoterm: resolvedSoIncoterm,
        deliveryLocation: getDefaultSalesDeliveryLocation(resolvedSoIncoterm, customer, warehouse),
        termsAndConditions: getDefaultSalesOrderTerms(),
        notes: `Dikonversi dari CRM ${lead.leadCode}${lead.externalRefCode ? ` (${lead.externalRefCode})` : ''}. ${lead.notes || ''}`.trim(),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevSalesOrders = state.salesOrders;
      const prevLeadsForSo = state.crmLeads || [];
      setState((prev) => ({
        ...prev,
        salesOrders: [salesOrder, ...prev.salesOrders],
        crmLeads: (prev.crmLeads || []).map((l) =>
          l.id === lead.id
            ? {
                ...l,
                customerId: customer.id,
                convertedSoId: soId,
                convertedSoNumber: soNumber,
                stage: 'WON',
                probabilityPercent: 100,
                updatedAt: now,
              }
            : l
        ),
      }));
      emitErpTableMutation(['sales_orders', 'crm_leads']);

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesOrders', soId, { ...salesOrder }, true, activeCompanyId);
          await saveSupabaseRecord(
            'crmLeads',
            lead.id,
            {
              customerId: customer.id,
              convertedSoId: soId,
              convertedSoNumber: soNumber,
              stage: 'WON',
              probabilityPercent: 100,
              updatedAt: now,
            },
            false,
            activeCompanyId
          );
        } catch (err) {
          if (!isMissingCrmTable(err)) {
            setState((prev) => ({
              ...prev,
              salesOrders: prevSalesOrders,
              crmLeads: prevLeadsForSo,
            }));
            toast.error(`Gagal menyimpan Sales Order: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
            return null;
          }
        }
      }

      await recordAudit(
        'CRM',
        `Konversi ${lead.leadCode} ke Sales Order ${soNumber}`,
        soId,
        soNumber,
        customer.name
      );
      toast.success(`Sales Order ${soNumber} (Draft) berhasil dibuat dari ${lead.leadCode}!`);
      return salesOrder;
    },
    [
      activeCompanyId,
      authMode,
      buildOrderItemsFromLead,
      currentUser,
      ensureCustomerForLead,
      makeId,
      recordAudit,
      setState,
      state.crmLeads,
      state.salesOrders,
      state.settings,
      state.warehouses,
    ]
  );

  const capturePreviewRfqLead = useCallback(
    (payload: {
      refCode: string;
      companyName: string;
      contactName: string;
      phone: string;
      email: string;
      notes?: string;
      items: CrmLeadItem[];
    }) => {
      const now = new Date().toISOString();
      const leads = state.crmLeads || [];
      if (leads.some((l) => l.externalRefCode && l.externalRefCode === payload.refCode)) {
        return;
      }
      const lead: CrmLead = {
        id: makeId('crm'),
        companyId: activeCompanyId || undefined,
        leadCode: buildNextLeadCode(leads.map((l) => l.leadCode)),
        companyName: payload.companyName,
        contactName: payload.contactName,
        phone: payload.phone,
        email: payload.email,
        source: 'CATALOG_RFQ',
        stage: 'NEW',
        estimatedValueIdr: 0,
        probabilityPercent: 15,
        nextFollowUpDate: now.slice(0, 10),
        externalRefCode: payload.refCode,
        items: payload.items,
        notes: payload.notes || '',
        createdByName: 'E-Katalog Publik',
        createdAt: now,
        updatedAt: now,
      };
      setState((prev) => ({
        ...prev,
        crmLeads: [lead, ...(prev.crmLeads || [])],
      }));
      emitErpTableMutation(['crm_leads']);
    },
    [activeCompanyId, makeId, setState, state.crmLeads]
  );

  return {
    saveCrmLead,
    moveCrmLeadStage,
    deleteCrmLead,
    addCrmActivity,
    toggleCrmActivityCompleted,
    convertLeadToCustomer,
    convertLeadToQuotation,
    convertLeadToSalesOrder,
    capturePreviewRfqLead,
  };
}
