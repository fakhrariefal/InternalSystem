import type {
  AccountingInvoice,
  CrmActivity,
  CrmActivityType,
  CrmLead,
  CrmLeadSource,
  CrmLeadStage,
  Customer,
  SalesOrder,
  SalesQuotation,
} from '../../../models/types';

export interface CrmStageMeta {
  id: CrmLeadStage;
  labelId: string;
  labelEn: string;
  defaultProbability: number;
  accentDot: string;
  badgeClass: string;
}

export const CRM_STAGES: CrmStageMeta[] = [
  {
    id: 'NEW',
    labelId: 'Prospek Baru',
    labelEn: 'New Lead',
    defaultProbability: 15,
    accentDot: 'bg-sky-500',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  },
  {
    id: 'QUALIFIED',
    labelId: 'Kualifikasi',
    labelEn: 'Qualified',
    defaultProbability: 35,
    accentDot: 'bg-indigo-500',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  },
  {
    id: 'PROPOSAL',
    labelId: 'Penawaran Terkirim',
    labelEn: 'Proposal Sent',
    defaultProbability: 60,
    accentDot: 'bg-amber-500',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  {
    id: 'NEGOTIATION',
    labelId: 'Negosiasi',
    labelEn: 'Negotiation',
    defaultProbability: 80,
    accentDot: 'bg-purple-500',
    badgeClass:
      'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
  },
  {
    id: 'WON',
    labelId: 'Menang (Won)',
    labelEn: 'Won',
    defaultProbability: 100,
    accentDot: 'bg-emerald-500',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  {
    id: 'LOST',
    labelId: 'Kalah (Lost)',
    labelEn: 'Lost',
    defaultProbability: 0,
    accentDot: 'bg-rose-500',
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
];

export const CRM_STAGE_MAP: Record<CrmLeadStage, CrmStageMeta> = CRM_STAGES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<CrmLeadStage, CrmStageMeta>
);

export const CRM_SOURCE_LABELS: Record<CrmLeadSource, { id: string; en: string }> = {
  CATALOG_RFQ: { id: 'RFQ E-Katalog', en: 'E-Catalog RFQ' },
  WHATSAPP: { id: 'WhatsApp', en: 'WhatsApp' },
  EMAIL: { id: 'Email', en: 'Email' },
  REFERRAL: { id: 'Referral', en: 'Referral' },
  OUTBOUND: { id: 'Outbound Sales', en: 'Outbound Sales' },
  WEBSITE: { id: 'Website', en: 'Website' },
  OTHER: { id: 'Lainnya', en: 'Other' },
};

export const CRM_ACTIVITY_LABELS: Record<CrmActivityType, { id: string; en: string }> = {
  WHATSAPP: { id: 'WhatsApp', en: 'WhatsApp' },
  EMAIL: { id: 'Email', en: 'Email' },
  CALL: { id: 'Telepon', en: 'Phone Call' },
  MEETING: { id: 'Meeting / Visit', en: 'Meeting / Visit' },
  NOTE: { id: 'Catatan Internal', en: 'Internal Note' },
  STAGE_CHANGE: { id: 'Perubahan Tahap', en: 'Stage Change' },
};

export const CRM_LOST_REASONS = [
  'Harga terlalu tinggi / kalah kompetitor',
  'Lead time / stok belum memenuhi',
  'Proyek ditunda atau dibatalkan buyer',
  'Skema pembayaran (TOP) tidak cocok',
  'Tidak ada respon setelah follow-up',
  'Spesifikasi produk tidak sesuai',
] as const;

export const DEFAULT_DORMANT_DAYS = 45;

export function getDefaultProbabilityForStage(stage: CrmLeadStage): number {
  return CRM_STAGE_MAP[stage]?.defaultProbability ?? 15;
}

export function buildNextLeadCode(existingCodes: string[], year = new Date().getFullYear()): string {
  const prefix = `CRM-${year}-`;
  let maxSeq = 0;
  for (const code of existingCodes) {
    if (!code || !code.startsWith(prefix)) continue;
    const parsed = Number.parseInt(code.slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function validateStageTransition(
  nextStage: CrmLeadStage,
  lostReason?: string
): { valid: boolean; error?: string } {
  if (nextStage === 'LOST' && (!lostReason || lostReason.trim().length < 3)) {
    return {
      valid: false,
      error: 'Alasan kalah wajib diisi minimal 3 karakter saat memindahkan deal ke Kalah (Lost).',
    };
  }
  return { valid: true };
}

export function normalizeWhatsappPhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

export function buildLeadWhatsappUrl(lead: Pick<CrmLead, 'phone' | 'contactName' | 'companyName' | 'leadCode'>): string {
  const cleanPhone = normalizeWhatsappPhone(lead.phone);
  if (!cleanPhone) return '';
  const message = `Halo ${lead.contactName || 'Bapak/Ibu'}, saya dari Tim Sales PT Domestiq Hub Indonesia menindaklanjuti kebutuhan pengadaan ${lead.companyName} (${lead.leadCode}). Apakah ada yang bisa kami bantu atau jadwalkan diskusi singkat?`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function buildLeadMailtoUrl(lead: Pick<CrmLead, 'email' | 'contactName' | 'companyName' | 'leadCode'>): string {
  if (!lead.email) return '';
  const subject = `Tindak Lanjut Pengadaan ${lead.companyName} — ${lead.leadCode}`;
  const body = `Halo ${lead.contactName || 'Bapak/Ibu'},\n\nTerima kasih telah menghubungi PT Domestiq Hub Indonesia. Kami ingin menindaklanjuti permintaan pengadaan untuk ${lead.companyName} (${lead.leadCode}).\n\nMohon informasikan bila ada penyesuaian qty, spesifikasi, atau jadwal pengiriman yang dibutuhkan.\n\nHormat kami,\nTim Sales PT Domestiq Hub Indonesia`;
  return `mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function computeCrmPipelineSummary(
  leads: CrmLead[],
  activities: CrmActivity[],
  todayIso = new Date().toISOString().slice(0, 10)
) {
  let openPipelineValueIdr = 0;
  let weightedPipelineValueIdr = 0;
  let wonValueIdr = 0;
  let openCount = 0;
  let wonCount = 0;
  let lostCount = 0;
  let newRfqInboxCount = 0;

  for (const lead of leads) {
    if (lead.source === 'CATALOG_RFQ' && lead.stage === 'NEW') {
      newRfqInboxCount += 1;
    }
    if (lead.stage === 'WON') {
      wonCount += 1;
      wonValueIdr += lead.estimatedValueIdr || 0;
    } else if (lead.stage === 'LOST') {
      lostCount += 1;
    } else {
      openCount += 1;
      const val = lead.estimatedValueIdr || 0;
      openPipelineValueIdr += val;
      weightedPipelineValueIdr += val * (Math.max(0, Math.min(100, lead.probabilityPercent || 0)) / 100);
    }
  }

  const closedCount = wonCount + lostCount;
  const winRatePercent = closedCount > 0 ? Math.round((wonCount / closedCount) * 1000) / 10 : 0;

  let overdueFollowUps = 0;
  let dueTodayFollowUps = 0;
  let upcomingFollowUps = 0;

  for (const act of activities) {
    if (act.completed || !act.followUpDate) continue;
    const dateKey = act.followUpDate.slice(0, 10);
    if (dateKey < todayIso) overdueFollowUps += 1;
    else if (dateKey === todayIso) dueTodayFollowUps += 1;
    else upcomingFollowUps += 1;
  }

  return {
    totalLeads: leads.length,
    openCount,
    wonCount,
    lostCount,
    openPipelineValueIdr,
    weightedPipelineValueIdr: Math.round(weightedPipelineValueIdr),
    wonValueIdr,
    winRatePercent,
    newRfqInboxCount,
    overdueFollowUps,
    dueTodayFollowUps,
    upcomingFollowUps,
    totalDueFollowUps: overdueFollowUps + dueTodayFollowUps,
  };
}

export function classifyFollowUpBucket(
  activity: CrmActivity,
  todayIso = new Date().toISOString().slice(0, 10)
): 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'COMPLETED' | 'NONE' {
  if (activity.completed) return 'COMPLETED';
  if (!activity.followUpDate) return 'NONE';
  const dateKey = activity.followUpDate.slice(0, 10);
  if (dateKey < todayIso) return 'OVERDUE';
  if (dateKey === todayIso) return 'TODAY';
  return 'UPCOMING';
}

export function groupLeadsByStage(leads: CrmLead[]): Record<CrmLeadStage, CrmLead[]> {
  const grouped: Record<CrmLeadStage, CrmLead[]> = {
    NEW: [],
    QUALIFIED: [],
    PROPOSAL: [],
    NEGOTIATION: [],
    WON: [],
    LOST: [],
  };
  for (const lead of leads) {
    const bucket = grouped[lead.stage] || grouped.NEW;
    bucket.push(lead);
  }
  return grouped;
}

export function filterCrmLeads(
  leads: CrmLead[],
  filters: { search?: string; source?: string; ownerId?: string; stage?: string }
): CrmLead[] {
  const q = (filters.search || '').trim().toLowerCase();
  return leads.filter((lead) => {
    if (filters.source && filters.source !== 'ALL' && lead.source !== filters.source) return false;
    if (filters.ownerId && filters.ownerId !== 'ALL' && (lead.ownerId || '') !== filters.ownerId) return false;
    if (filters.stage && filters.stage !== 'ALL' && lead.stage !== filters.stage) return false;
    if (!q) return true;
    const haystack = [
      lead.leadCode,
      lead.companyName,
      lead.contactName,
      lead.email || '',
      lead.phone || '',
      lead.externalRefCode || '',
      lead.notes || '',
      ...lead.items.map((item) => `${item.sku || ''} ${item.name}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export interface Customer360Summary {
  customer: Customer;
  totalRevenueIdr: number;
  openArIdr: number;
  overdueArIdr: number;
  soCount: number;
  quotationCount: number;
  openLeadCount: number;
  activityCount: number;
  lastOrderDate: string | null;
  daysSinceLastOrder: number | null;
  isDormant: boolean;
  recentOrders: SalesOrder[];
  recentQuotations: SalesQuotation[];
  relatedLeads: CrmLead[];
  recentActivities: CrmActivity[];
}

function diffDays(earlierIso: string, laterIso: string): number {
  const a = new Date(`${earlierIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${laterIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function resolveAmountIdr(amount: number, currency: string | undefined, exchangeRate: number): number {
  if ((currency || 'IDR') === 'USD') return amount * exchangeRate;
  return amount;
}

export function buildCustomer360Summaries(params: {
  customers: Customer[];
  salesOrders: SalesOrder[];
  salesQuotations: SalesQuotation[];
  invoices: AccountingInvoice[];
  leads: CrmLead[];
  activities: CrmActivity[];
  exchangeRateUsdIdr: number;
  dormantDays?: number;
  todayIso?: string;
}): Customer360Summary[] {
  const {
    customers,
    salesOrders,
    salesQuotations,
    invoices,
    leads,
    activities,
    exchangeRateUsdIdr,
    dormantDays = DEFAULT_DORMANT_DAYS,
    todayIso = new Date().toISOString().slice(0, 10),
  } = params;

  return customers
    .map((customer) => {
      const custOrders = salesOrders
        .filter((so) => so.customerId === customer.id && so.status !== 'Cancelled')
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const custQuotations = salesQuotations
        .filter((qt) => qt.customerId === customer.id)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const totalRevenueIdr = custOrders.reduce(
        (sum, so) => sum + resolveAmountIdr(so.totalAmount || 0, so.currency, exchangeRateUsdIdr),
        0
      );

      let openArIdr = 0;
      let overdueArIdr = 0;
      for (const inv of invoices) {
        if (inv.ledgerType !== 'AR') continue;
        if (inv.counterpartyId !== customer.id) continue;
        if (inv.status === 'PAID') continue;
        const paid = inv.paidAmount || 0;
        const remaining = Math.max(0, (inv.totalAmount || 0) - paid);
        const remainingIdr = resolveAmountIdr(remaining, inv.currency, inv.exchangeRate || exchangeRateUsdIdr);
        openArIdr += remainingIdr;
        if (inv.dueDate && inv.dueDate.slice(0, 10) < todayIso) {
          overdueArIdr += remainingIdr;
        }
      }

      const relatedLeads = leads.filter(
        (lead) =>
          lead.customerId === customer.id ||
          lead.companyName.trim().toLowerCase() === customer.name.trim().toLowerCase()
      );
      const relatedLeadIds = new Set(relatedLeads.map((l) => l.id));

      const recentActivities = activities
        .filter((act) => act.customerId === customer.id || (act.leadId ? relatedLeadIds.has(act.leadId) : false))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const lastOrderDate = custOrders[0]?.createdAt ? custOrders[0].createdAt.slice(0, 10) : null;
      const daysSinceLastOrder = lastOrderDate ? diffDays(lastOrderDate, todayIso) : null;
      const isDormant = Boolean(
        customer.active && daysSinceLastOrder !== null && daysSinceLastOrder >= dormantDays
      );

      return {
        customer,
        totalRevenueIdr,
        openArIdr,
        overdueArIdr,
        soCount: custOrders.length,
        quotationCount: custQuotations.length,
        openLeadCount: relatedLeads.filter((l) => l.stage !== 'WON' && l.stage !== 'LOST').length,
        activityCount: recentActivities.length,
        lastOrderDate,
        daysSinceLastOrder,
        isDormant,
        recentOrders: custOrders.slice(0, 8),
        recentQuotations: custQuotations.slice(0, 8),
        relatedLeads,
        recentActivities: recentActivities.slice(0, 10),
      };
    })
    .sort((a, b) => {
      if (a.isDormant !== b.isDormant) return a.isDormant ? -1 : 1;
      return b.totalRevenueIdr - a.totalRevenueIdr;
    });
}

export function buildCrmAnalytics(leads: CrmLead[]) {
  const byStage = CRM_STAGES.map((stage) => {
    const matched = leads.filter((l) => l.stage === stage.id);
    return {
      stage: stage.id,
      label: stage.labelId,
      count: matched.length,
      valueIdr: matched.reduce((sum, l) => sum + (l.estimatedValueIdr || 0), 0),
    };
  });

  const lostReasonMap = new Map<string, { reason: string; count: number; valueIdr: number }>();
  const ownerMap = new Map<
    string,
    { ownerName: string; openCount: number; wonCount: number; lostCount: number; wonValueIdr: number; pipelineIdr: number }
  >();
  const sourceMap = new Map<string, { source: CrmLeadSource; label: string; count: number; wonCount: number; valueIdr: number }>();

  for (const lead of leads) {
    if (lead.stage === 'LOST') {
      const reason = (lead.lostReason || 'Lainnya / belum dicatat').trim();
      const prev = lostReasonMap.get(reason) || { reason, count: 0, valueIdr: 0 };
      prev.count += 1;
      prev.valueIdr += lead.estimatedValueIdr || 0;
      lostReasonMap.set(reason, prev);
    }

    const ownerName = lead.ownerName || 'Belum Ditugaskan';
    const ownerEntry = ownerMap.get(ownerName) || {
      ownerName,
      openCount: 0,
      wonCount: 0,
      lostCount: 0,
      wonValueIdr: 0,
      pipelineIdr: 0,
    };
    if (lead.stage === 'WON') {
      ownerEntry.wonCount += 1;
      ownerEntry.wonValueIdr += lead.estimatedValueIdr || 0;
    } else if (lead.stage === 'LOST') {
      ownerEntry.lostCount += 1;
    } else {
      ownerEntry.openCount += 1;
      ownerEntry.pipelineIdr += lead.estimatedValueIdr || 0;
    }
    ownerMap.set(ownerName, ownerEntry);

    const srcEntry = sourceMap.get(lead.source) || {
      source: lead.source,
      label: CRM_SOURCE_LABELS[lead.source]?.id || lead.source,
      count: 0,
      wonCount: 0,
      valueIdr: 0,
    };
    srcEntry.count += 1;
    if (lead.stage === 'WON') srcEntry.wonCount += 1;
    srcEntry.valueIdr += lead.estimatedValueIdr || 0;
    sourceMap.set(lead.source, srcEntry);
  }

  return {
    byStage,
    lostReasons: Array.from(lostReasonMap.values()).sort((a, b) => b.count - a.count),
    byOwner: Array.from(ownerMap.values()).sort((a, b) => b.wonValueIdr - a.wonValueIdr || b.pipelineIdr - a.pipelineIdr),
    bySource: Array.from(sourceMap.values()).sort((a, b) => b.count - a.count),
  };
}

export function buildNextCustomerCode(existingCodes: string[]): string {
  let maxSeq = 0;
  for (const code of existingCodes) {
    const m = code.match(/(\d+)$/);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `CUS-${String(maxSeq + 1).padStart(3, '0')}`;
}
