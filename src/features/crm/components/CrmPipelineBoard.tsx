import {
  CalendarClock,
  Columns3,
  List,
  MessageCircle,
  Search,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Input, NativeSelect } from '../../../components/ui/primitives';
import { cn } from '../../../lib/utils';
import { formatCurrency } from '../../../models/erpShared';
const formatIdr = (amount: number) => formatCurrency(amount, 'IDR');
import type { CrmLead, CrmLeadSource, CrmLeadStage, UserProfile } from '../../../models/types';
import {
  CRM_SOURCE_LABELS,
  CRM_STAGE_MAP,
  CRM_STAGES,
  buildLeadWhatsappUrl,
  filterCrmLeads,
  groupLeadsByStage,
} from '../utils/crmHelpers';

interface CrmPipelineBoardProps {
  leads: CrmLead[];
  users: UserProfile[];
  canWrite: boolean;
  onSelectLead: (lead: CrmLead) => void;
  onMoveStage: (leadId: string, nextStage: CrmLeadStage) => Promise<boolean>;
}

export function CrmPipelineBoard({
  leads,
  users,
  canWrite,
  onSelectLead,
  onMoveStage,
}: CrmPipelineBoardProps) {
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const todayIso = new Date().toISOString().slice(0, 10);

  const filteredLeads = useMemo(
    () =>
      filterCrmLeads(leads, {
        search,
        source: sourceFilter,
        ownerId: ownerFilter,
      }),
    [leads, ownerFilter, search, sourceFilter]
  );

  const grouped = useMemo(() => groupLeadsByStage(filteredLeads), [filteredLeads]);

  const ownerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of leads) {
      if (l.ownerId) map.set(l.ownerId, l.ownerName || 'Sales');
    }
    for (const u of users) {
      if (u.active && ['Direktur', 'Manager', 'Sales'].includes(u.role)) {
        map.set(u.uid, u.displayName);
      }
    }
    return Array.from(map.entries());
  }, [leads, users]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 justify-between">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari perusahaan, PIC, kode CRM, atau SKU..."
              className="pl-9"
            />
          </div>
          <NativeSelect
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="w-auto min-w-[140px]"
            aria-label="Filter sumber prospek"
          >
            <option value="ALL">Semua Sumber</option>
            {(Object.entries(CRM_SOURCE_LABELS) as Array<[CrmLeadSource, { id: string }]>).map(
              ([key, meta]) => (
                <option key={key} value={key}>
                  {meta.id}
                </option>
              )
            )}
          </NativeSelect>
          <NativeSelect
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="w-auto min-w-[150px]"
            aria-label="Filter PIC sales"
          >
            <option value="ALL">Semua PIC Sales</option>
            {ownerOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Mode tampilan pipeline"
            className="inline-flex rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#0D1422] p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors',
                viewMode === 'kanban'
                  ? 'bg-white dark:bg-[#1A263A] text-[#0B1B3A] dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              <Columns3 className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors',
                viewMode === 'list'
                  ? 'bg-white dark:bg-[#1A263A] text-[#0B1B3A] dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              <List className="h-3.5 w-3.5" />
              Daftar
            </button>
          </div>
        </div>
      </div>

      {/* Kanban View */}
      {viewMode === 'kanban' ? (
        <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1">
          {CRM_STAGES.map((stage) => {
            const colLeads = grouped[stage.id] || [];
            const colTotal = colLeads.reduce((sum, l) => sum + (l.estimatedValueIdr || 0), 0);
            return (
              <div
                key={stage.id}
                className="min-w-[270px] w-[270px] shrink-0 flex flex-col rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#0D1422] p-2.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={cn('h-2 w-2 rounded-full shrink-0', stage.accentDot)} />
                    <span className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                      {stage.labelId}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {colLeads.length}
                  </span>
                </div>
                <div className="px-1 text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums border-b border-slate-200/80 dark:border-white/[0.06] pb-2">
                  {formatIdr(colTotal)}
                </div>

                <div className="space-y-2 flex-1 min-h-[120px]">
                  {colLeads.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-white/[0.08] px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                      Belum ada deal
                    </div>
                  ) : (
                    colLeads.map((lead) => {
                      const isDue =
                        lead.stage !== 'WON' &&
                        lead.stage !== 'LOST' &&
                        Boolean(lead.nextFollowUpDate && lead.nextFollowUpDate.slice(0, 10) <= todayIso);
                      const waUrl = buildLeadWhatsappUrl(lead);
                      return (
                        <div
                          key={lead.id}
                          onClick={() => onSelectLead(lead)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectLead(lead);
                            }
                          }}
                          className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] hover:border-[#1B5E99]/40 dark:hover:border-blue-500/40 p-3 space-y-2 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {lead.leadCode}
                            </span>
                            {lead.source === 'CATALOG_RFQ' && (
                              <span className="text-[11px] font-semibold text-[#1B5E99] dark:text-blue-400">
                                RFQ Katalog
                              </span>
                            )}
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 leading-snug line-clamp-2">
                              {lead.companyName}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {lead.contactName}
                              {lead.ownerName ? ` · ${lead.ownerName}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                              {formatIdr(lead.estimatedValueIdr || 0)}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                              {lead.probabilityPercent}%
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                            {lead.nextFollowUpDate ? (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 text-[11px] font-medium tabular-nums',
                                  isDue
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-slate-500 dark:text-slate-400'
                                )}
                              >
                                <CalendarClock className="h-3 w-3" />
                                {lead.nextFollowUpDate}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                aria-label={`Chat WhatsApp ${lead.contactName}`}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List Table View */
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Kode</th>
                  <th className="py-2.5 px-3 font-semibold">Perusahaan & PIC</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Sumber</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Tahap</th>
                  <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Estimasi Nilai</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">PIC Sales</th>
                  <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Follow-Up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      Tidak ada prospek yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const meta = CRM_STAGE_MAP[lead.stage];
                    return (
                      <tr
                        key={lead.id}
                        onClick={() => onSelectLead(lead)}
                        className="hover:bg-slate-50/80 dark:hover:bg-[#172033]/70 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          {lead.leadCode}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {lead.companyName}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">{lead.contactName}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {CRM_SOURCE_LABELS[lead.source]?.id}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {canWrite ? (
                            <NativeSelect
                              value={lead.stage}
                              onChange={(e) => {
                                const next = e.target.value as CrmLeadStage;
                                if (next === 'LOST') {
                                  onSelectLead(lead);
                                  return;
                                }
                                void onMoveStage(lead.id, next);
                              }}
                              className="h-8 text-xs py-1"
                            >
                              {CRM_STAGES.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.labelId}
                                </option>
                              ))}
                            </NativeSelect>
                          ) : (
                            <span
                              className={cn(
                                'inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold',
                                meta.badgeClass
                              )}
                            >
                              {meta.labelId}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums whitespace-nowrap">
                          {formatIdr(lead.estimatedValueIdr || 0)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {lead.ownerName || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                          {lead.nextFollowUpDate || '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
