import { Plus } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/primitives';
import type { ErpController } from '../controllers/useErpController';
import { CrmAnalyticsTab } from '../features/crm/components/CrmAnalyticsTab';
import { CrmCustomer360Tab } from '../features/crm/components/CrmCustomer360Tab';
import { CrmFollowUpTab } from '../features/crm/components/CrmFollowUpTab';
import { CrmLeadDetailDrawer } from '../features/crm/components/CrmLeadDetailDrawer';
import { CrmLeadFormDialog } from '../features/crm/components/CrmLeadFormDialog';
import { CrmPipelineBoard } from '../features/crm/components/CrmPipelineBoard';
import { CrmRfqInboxTab } from '../features/crm/components/CrmRfqInboxTab';
import {
  buildCustomer360Summaries,
  computeCrmPipelineSummary,
  DEFAULT_DORMANT_DAYS,
} from '../features/crm/utils/crmHelpers';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { formatCurrency } from '../models/erpShared';
const formatIdr = (amount: number) => formatCurrency(amount, 'IDR');
import { hasPermission } from '../models/rbac';
import type { CrmLead } from '../models/types';

function formatCompactIdr(val: number): string {
  if (val >= 1_000_000_000) return `Rp ${(val / 1_000_000_000).toFixed(2)} M`;
  if (val >= 1_000_000) return `Rp ${(val / 1_000_000).toFixed(1)} jt`;
  return formatIdr(val);
}

export function CrmView({ erp }: { erp: ErpController }) {
  const { state, currentUser } = erp;
  const { tr } = useI18n();
  const {
    getModuleTab,
    setModuleTab,
    quickCreateIntent,
    clearQuickCreate,
  } = useUiPreferences();

  const activeTab = getModuleTab('crm', 'pipeline');
  const setActiveTab = (tab: string) => setModuleTab('crm', tab);

  const canWrite = hasPermission(currentUser?.role, 'crm:write');
  const canConvertCustomer = hasPermission(currentUser?.role, 'buyer:write');
  const canConvertQuotation = hasPermission(currentUser?.role, 'quotation:write');
  const canConvertSo = hasPermission(currentUser?.role, 'so:create');

  const leads = useMemo(() => state.crmLeads || [], [state.crmLeads]);
  const activities = useMemo(() => state.crmActivities || [], [state.crmActivities]);

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<CrmLead | null>(null);

  useEffect(() => {
    if (quickCreateIntent?.kind === 'create_lead' && canWrite) {
      setEditingLead(null);
      setFormOpen(true);
      clearQuickCreate();
    }
  }, [canWrite, clearQuickCreate, quickCreateIntent]);

  const selectedLead = useMemo(
    () => (selectedLeadId ? leads.find((l) => l.id === selectedLeadId) || null : null),
    [leads, selectedLeadId]
  );

  const summary = useMemo(
    () => computeCrmPipelineSummary(leads, activities),
    [activities, leads]
  );

  const customer360 = useMemo(
    () =>
      buildCustomer360Summaries({
        customers: state.customers,
        salesOrders: state.salesOrders,
        salesQuotations: state.salesQuotations,
        invoices: state.invoices,
        leads,
        activities,
        exchangeRateUsdIdr: state.settings.defaultExchangeRateUsdIdr || 16250,
        dormantDays: DEFAULT_DORMANT_DAYS,
      }),
    [
      activities,
      leads,
      state.customers,
      state.invoices,
      state.salesOrders,
      state.salesQuotations,
      state.settings.defaultExchangeRateUsdIdr,
    ]
  );

  const dormantCount = useMemo(
    () => customer360.filter((c) => c.isDormant).length,
    [customer360]
  );

  const handleOpenCreate = () => {
    setEditingLead(null);
    setFormOpen(true);
  };

  const handleCreateLeadForCustomer = (
    companyName: string,
    contactName: string,
    phone: string,
    email: string,
    customerId: string
  ) => {
    void erp
      .saveCrmLead({
        isNew: true,
        companyName,
        contactName,
        phone,
        email,
        customerId,
        source: 'WHATSAPP',
        stage: 'QUALIFIED',
        estimatedValueIdr: 0,
        notes: 'Repeat order / follow-up customer aktif dari Customer 360°.',
      })
      .then((created) => {
        if (created) {
          setActiveTab('pipeline');
          setSelectedLeadId(created.id);
        }
      });
  };

  const handleConvertCustomer = async (leadId: string) => {
    const cust = await erp.convertLeadToCustomer(leadId);
    if (cust) {
      setSelectedLeadId(null);
      setModuleTab('master', 'customers');
      erp.setActiveModule('master');
    }
  };

  const handleConvertQuotation = async (leadId: string) => {
    const qt = await erp.convertLeadToQuotation(leadId);
    if (qt) {
      setSelectedLeadId(null);
      setModuleTab('sales', 'quotations');
      erp.setActiveModule('sales');
    }
  };

  const handleConvertSo = async (leadId: string) => {
    const so = await erp.convertLeadToSalesOrder(leadId);
    if (so) {
      setSelectedLeadId(null);
      setModuleTab('sales', 'orders');
      erp.setActiveModule('sales');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#0B1B3A] dark:text-slate-100">
            {tr('CRM & Pipeline Penjualan', 'CRM & Sales Pipeline')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {tr(
              'Kelola prospek, RFQ masuk dari E-Katalog, jadwal follow-up, dan konversi 1-klik ke Quotation & Sales Order.',
              'Manage leads, incoming E-Catalog RFQs, follow-up queues, and 1-click conversion to Quotations & Sales Orders.'
            )}
          </p>
        </div>
        {canWrite && (
          <Button size="sm" onClick={handleOpenCreate} className="self-start sm:self-auto">
            <Plus className="h-4 w-4" />
            {tr('Tambah Prospek', 'New Lead')}
          </Button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Pipeline Aktif</div>
          <div className="text-lg font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
            {formatCompactIdr(summary.openPipelineValueIdr)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.openCount} deal terbuka
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Weighted Forecast</div>
          <div className="text-lg font-bold text-[#1B5E99] dark:text-blue-400 tabular-nums mt-0.5">
            {formatCompactIdr(summary.weightedPipelineValueIdr)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            estimasi peluang closing
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
          <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
            {summary.winRatePercent}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.wonCount} Won · {summary.lostCount} Lost
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('inbox')}
          className="text-left rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] hover:border-[#1B5E99]/40 dark:hover:border-blue-500/40 p-3.5 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">RFQ E-Katalog Baru</div>
          <div className="text-lg font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
            {summary.newRfqInboxCount}
          </div>
          <div className="text-[11px] text-[#1B5E99] dark:text-blue-400">
            buka RFQ Inbox →
          </div>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('followups')}
          className="text-left rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] hover:border-amber-400/50 p-3.5 transition-colors cursor-pointer col-span-2 lg:col-span-1"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Follow-Up Jatuh Tempo</div>
          <div className="text-lg font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
            {summary.totalDueFollowUps}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.overdueFollowUps} terlambat · {summary.dueTodayFollowUps} hari ini
          </div>
        </button>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <div className="overflow-x-auto -mx-1 px-1">
          <TabsList className="inline-flex min-w-max flex-nowrap">
            <TabsTrigger value="pipeline" className="whitespace-nowrap">
              {tr('Pipeline & Deal', 'Pipeline & Deals')}
            </TabsTrigger>
            <TabsTrigger value="inbox" className="whitespace-nowrap">
              {tr('RFQ Inbox', 'RFQ Inbox')}
              {summary.newRfqInboxCount > 0 && (
                <span className="ml-1.5 rounded bg-[#1B5E99] dark:bg-blue-500 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums leading-none">
                  {summary.newRfqInboxCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="followups" className="whitespace-nowrap">
              {tr('Follow-Up', 'Follow-Up')}
              {summary.totalDueFollowUps > 0 && (
                <span className="ml-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums leading-none">
                  {summary.totalDueFollowUps}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="customers" className="whitespace-nowrap">
              {tr('Customer 360°', 'Customer 360°')}
              {dormantCount > 0 && (
                <span className="ml-1.5 rounded bg-slate-200 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums leading-none">
                  {dormantCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="analytics" className="whitespace-nowrap">
              {tr('Analitik Win/Loss', 'Win/Loss Analytics')}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="pipeline">
          <CrmPipelineBoard
            leads={leads}
            users={state.users}
            canWrite={canWrite}
            onSelectLead={(lead) => setSelectedLeadId(lead.id)}
            onMoveStage={(leadId, stage) => erp.moveCrmLeadStage(leadId, stage)}
          />
        </TabsContent>

        <TabsContent value="inbox">
          <CrmRfqInboxTab
            leads={leads}
            canWrite={canWrite}
            canConvertQuotation={canConvertQuotation}
            onSelectLead={(lead) => setSelectedLeadId(lead.id)}
            onQualify={(leadId) => erp.moveCrmLeadStage(leadId, 'QUALIFIED')}
            onConvertQuotation={handleConvertQuotation}
          />
        </TabsContent>

        <TabsContent value="followups">
          <CrmFollowUpTab
            leads={leads}
            activities={activities}
            canWrite={canWrite}
            onSelectLead={(lead) => setSelectedLeadId(lead.id)}
            onToggleActivity={erp.toggleCrmActivityCompleted}
            onAddActivity={erp.addCrmActivity}
          />
        </TabsContent>

        <TabsContent value="customers">
          <CrmCustomer360Tab
            summaries={customer360}
            canWrite={canWrite}
            onCreateLeadForCustomer={handleCreateLeadForCustomer}
          />
        </TabsContent>

        <TabsContent value="analytics">
          <CrmAnalyticsTab leads={leads} dormantBuyerCount={dormantCount} />
        </TabsContent>
      </Tabs>

      {/* Dialogs & Drawer */}
      <CrmLeadFormDialog
        open={formOpen}
        initialLead={editingLead}
        users={state.users}
        products={state.products}
        defaultOwnerId={currentUser?.uid}
        onClose={() => {
          setFormOpen(false);
          setEditingLead(null);
        }}
        onSubmit={erp.saveCrmLead}
      />

      <CrmLeadDetailDrawer
        lead={selectedLead}
        activities={activities}
        canWrite={canWrite}
        canConvertCustomer={canConvertCustomer}
        canConvertQuotation={canConvertQuotation}
        canConvertSo={canConvertSo}
        onClose={() => setSelectedLeadId(null)}
        onEdit={(lead) => {
          setEditingLead(lead);
          setFormOpen(true);
        }}
        onDelete={async (leadId) => {
          const ok = await erp.deleteCrmLead(leadId);
          if (ok) setSelectedLeadId(null);
        }}
        onMoveStage={erp.moveCrmLeadStage}
        onAddActivity={erp.addCrmActivity}
        onToggleActivity={erp.toggleCrmActivityCompleted}
        onConvertCustomer={handleConvertCustomer}
        onConvertQuotation={handleConvertQuotation}
        onConvertSo={handleConvertSo}
      />
    </div>
  );
}
