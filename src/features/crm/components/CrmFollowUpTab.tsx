import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Circle,
  MessageCircle,
  Plus,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Button, Input, NativeSelect } from '../../../components/ui/primitives';
import type { AddCrmActivityInput } from '../../../controllers/domains/useCrmController';
import { cn } from '../../../lib/utils';
import type { CrmActivity, CrmActivityType, CrmLead } from '../../../models/types';
import {
  CRM_ACTIVITY_LABELS,
  buildLeadWhatsappUrl,
  classifyFollowUpBucket,
} from '../utils/crmHelpers';

interface CrmFollowUpTabProps {
  leads: CrmLead[];
  activities: CrmActivity[];
  canWrite: boolean;
  onSelectLead: (lead: CrmLead) => void;
  onToggleActivity: (activityId: string, completed: boolean) => Promise<boolean>;
  onAddActivity: (input: AddCrmActivityInput) => Promise<boolean>;
}

export function CrmFollowUpTab({
  leads,
  activities,
  canWrite,
  onSelectLead,
  onToggleActivity,
  onAddActivity,
}: CrmFollowUpTabProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [filterBucket, setFilterBucket] = useState<'ALL' | 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'COMPLETED'>('ALL');
  const [quickLeadId, setQuickLeadId] = useState(leads[0]?.id || '');
  const [quickType, setQuickType] = useState<CrmActivityType>('WHATSAPP');
  const [quickDate, setQuickDate] = useState(todayIso);
  const [quickSummary, setQuickSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const leadMap = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);

  const enriched = useMemo(() => {
    return activities
      .map((act) => ({
        act,
        bucket: classifyFollowUpBucket(act, todayIso),
        lead: act.leadId ? leadMap.get(act.leadId) : undefined,
      }))
      .filter((item) => item.bucket !== 'NONE')
      .sort((a, b) => {
        const order = { OVERDUE: 0, TODAY: 1, UPCOMING: 2, COMPLETED: 3, NONE: 4 };
        if (order[a.bucket] !== order[b.bucket]) return order[a.bucket] - order[b.bucket];
        return (a.act.followUpDate || '').localeCompare(b.act.followUpDate || '');
      });
  }, [activities, leadMap, todayIso]);

  const counts = useMemo(() => {
    const res = { OVERDUE: 0, TODAY: 0, UPCOMING: 0, COMPLETED: 0 };
    for (const item of enriched) {
      if (item.bucket in res) res[item.bucket as keyof typeof res] += 1;
    }
    return res;
  }, [enriched]);

  const visible = useMemo(
    () => (filterBucket === 'ALL' ? enriched : enriched.filter((i) => i.bucket === filterBucket)),
    [enriched, filterBucket]
  );

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickSummary.trim()) return;
    setSubmitting(true);
    const ok = await onAddActivity({
      leadId: quickLeadId || null,
      activityType: quickType,
      summary: quickSummary.trim(),
      followUpDate: quickDate || todayIso,
      completed: false,
    });
    setSubmitting(false);
    if (ok) setQuickSummary('');
  };

  const tabs: Array<{ id: typeof filterBucket; label: string; count?: number }> = [
    { id: 'ALL', label: 'Semua', count: enriched.length },
    { id: 'OVERDUE', label: 'Terlambat', count: counts.OVERDUE },
    { id: 'TODAY', label: 'Hari Ini', count: counts.TODAY },
    { id: 'UPCOMING', label: 'Mendatang', count: counts.UPCOMING },
    { id: 'COMPLETED', label: 'Selesai', count: counts.COMPLETED },
  ];

  return (
    <div className="space-y-4">
      {canWrite && leads.length > 0 && (
        <form
          onSubmit={handleQuickAdd}
          className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <label className="md:col-span-3 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Prospek / Deal</span>
            <NativeSelect
              value={quickLeadId}
              onChange={(e) => setQuickLeadId(e.target.value)}
            >
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.leadCode} — {l.companyName}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="md:col-span-2 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Kanal</span>
            <NativeSelect
              value={quickType}
              onChange={(e) => setQuickType(e.target.value as CrmActivityType)}
            >
              {(['WHATSAPP', 'CALL', 'EMAIL', 'MEETING', 'NOTE'] as CrmActivityType[]).map((k) => (
                <option key={k} value={k}>
                  {CRM_ACTIVITY_LABELS[k].id}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="md:col-span-2 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Tanggal</span>
            <Input
              type="date"
              value={quickDate}
              onChange={(e) => setQuickDate(e.target.value)}
            />
          </label>
          <label className="md:col-span-3 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Agenda Follow-Up</span>
            <Input
              value={quickSummary}
              onChange={(e) => setQuickSummary(e.target.value)}
              placeholder="Mis. Kirim revisi harga & konfirmasi qty"
              required
            />
          </label>
          <div className="md:col-span-2">
            <Button type="submit" size="sm" className="w-full" disabled={submitting}>
              <Plus className="h-3.5 w-3.5" />
              Jadwalkan
            </Button>
          </div>
        </form>
      )}

      {/* Bucket filter buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilterBucket(t.id)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
              filterBucket === t.id
                ? 'bg-[#0B1B3A] text-white border-[#0B1B3A] dark:bg-blue-600 dark:border-blue-500'
                : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#172033]'
            )}
          >
            <span>{t.label}</span>
            <span className="tabular-nums opacity-80">{t.count}</span>
          </button>
        ))}
      </div>

      {/* Follow-up list */}
      <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
        {visible.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Tidak ada jadwal follow-up pada kategori ini.
          </div>
        ) : (
          visible.map(({ act, bucket, lead }) => {
            const waUrl = lead ? buildLeadWhatsappUrl(lead) : '';
            return (
              <div
                key={act.id}
                className="p-3.5 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#172033]/50 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {canWrite ? (
                    <button
                      type="button"
                      onClick={() => void onToggleActivity(act.id, !act.completed)}
                      aria-label={act.completed ? 'Buka kembali' : 'Tandai selesai'}
                      className="mt-0.5 text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0"
                    >
                      {act.completed ? (
                        <CheckCircle2 className="h-4.5 w-4.5 text-emerald-500" />
                      ) : (
                        <Circle className="h-4.5 w-4.5" />
                      )}
                    </button>
                  ) : (
                    <CalendarClock className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 font-semibold',
                          bucket === 'OVERDUE'
                            ? 'text-rose-600 dark:text-rose-400'
                            : bucket === 'TODAY'
                            ? 'text-amber-700 dark:text-amber-300'
                            : bucket === 'COMPLETED'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        )}
                      >
                        {bucket === 'OVERDUE' && <AlertCircle className="h-3.5 w-3.5" />}
                        <span className="tabular-nums">{act.followUpDate}</span>
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        {CRM_ACTIVITY_LABELS[act.activityType]?.id}
                      </span>
                      {lead && (
                        <>
                          <span className="text-slate-400">·</span>
                          <button
                            type="button"
                            onClick={() => onSelectLead(lead)}
                            className="font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline cursor-pointer truncate max-w-[260px]"
                          >
                            {lead.companyName}
                          </button>
                        </>
                      )}
                    </div>
                    <p
                      className={cn(
                        'text-sm font-medium text-[#0B1B3A] dark:text-slate-100',
                        act.completed && 'line-through opacity-65'
                      )}
                    >
                      {act.summary}
                    </p>
                    {act.outcome && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">{act.outcome}</p>
                    )}
                  </div>
                </div>
                {waUrl && !act.completed && (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-xs font-semibold shrink-0"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">WA</span>
                  </a>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
