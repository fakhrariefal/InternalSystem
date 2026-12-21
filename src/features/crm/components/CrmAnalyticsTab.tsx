import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useUiPreferences } from '../../../lib/uiPreferences';
import { formatCurrency } from '../../../models/erpShared';
const formatIdr = (amount: number) => formatCurrency(amount, 'IDR');
import type { CrmLead } from '../../../models/types';
import { buildCrmAnalytics, computeCrmPipelineSummary } from '../utils/crmHelpers';

interface CrmAnalyticsTabProps {
  leads: CrmLead[];
  dormantBuyerCount: number;
}

function formatShortIdr(val: number): string {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}M`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(0)}jt`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(0)}rb`;
  return String(val);
}

export function CrmAnalyticsTab({ leads, dormantBuyerCount }: CrmAnalyticsTabProps) {
  const { theme } = useUiPreferences();
  const isDark = theme === 'dark';

  const summary = useMemo(() => computeCrmPipelineSummary(leads, []), [leads]);
  const analytics = useMemo(() => buildCrmAnalytics(leads), [leads]);

  const winLossPie = useMemo(
    () => [
      { name: 'Menang (Won)', value: summary.wonCount, color: '#10B981' },
      { name: 'Aktif di Pipeline', value: summary.openCount, color: '#3B82F6' },
      { name: 'Kalah (Lost)', value: summary.lostCount, color: '#F43F5E' },
    ].filter((d) => d.value > 0),
    [summary]
  );

  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#E2E8F0';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0D1422' : '#FFFFFF',
    borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0',
    borderRadius: 10,
    fontSize: 12,
    color: isDark ? '#F1F5F9' : '#0B1B3A',
  };

  return (
    <div className="space-y-4">
      {/* Compact Headline Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate (Closed Deal)</div>
          <div className="text-2xl font-bold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-1">
            {summary.winRatePercent}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {summary.wonCount} menang · {summary.lostCount} kalah
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Nilai Closing (Won)</div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
            {formatShortIdr(summary.wonValueIdr)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {formatIdr(summary.wonValueIdr)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Weighted Forecast</div>
          <div className="text-2xl font-bold text-[#1B5E99] dark:text-blue-400 tabular-nums mt-1">
            {formatShortIdr(summary.weightedPipelineValueIdr)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            dari {formatShortIdr(summary.openPipelineValueIdr)} aktif
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Customer Dormant</div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-1">
            {dormantBuyerCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            &gt; 45 hari belum repeat order
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
              Nilai Pipeline per Tahap (IDR)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Distribusi nilai peluang penjualan di setiap tahap konversi.
            </p>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.byStage} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => formatShortIdr(Number(v))}
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => [formatIdr(Number(value)), 'Nilai Deal']}
                />
                <Bar dataKey="valueIdr" fill={isDark ? '#3B82F6' : '#1B5E99'} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
              Komposisi Win / Loss
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Perbandingan jumlah prospek menang, aktif, dan kalah.
            </p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={winLossPie}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {winLossPie.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 text-xs">
            {winLossPie.map((entry) => (
              <div key={entry.name} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                  {entry.name}
                </span>
                <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                  {entry.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Tables: Lost Reasons + Owner Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.08]">
            <h3 className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
              Alasan Deal Kalah (Lost Reasons)
            </h3>
          </div>
          {analytics.lostReasons.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada deal kalah tercatat.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {analytics.lostReasons.map((r) => (
                <div key={r.reason} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-700 dark:text-slate-200">{r.reason}</span>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-semibold text-rose-600 dark:text-rose-400">{r.count} deal</div>
                    <div className="text-slate-400">{formatIdr(r.valueIdr)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.08]">
            <h3 className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100">
              Performa PIC Sales
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0D1422] border-b border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-4 font-semibold">PIC Sales</th>
                  <th className="py-2 px-3 font-semibold text-right">Aktif</th>
                  <th className="py-2 px-3 font-semibold text-right">Won / Lost</th>
                  <th className="py-2 px-4 font-semibold text-right">Nilai Won</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {analytics.byOwner.map((o) => (
                  <tr key={o.ownerName}>
                    <td className="py-2.5 px-4 font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {o.ownerName}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {o.openCount}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{o.wonCount}</span>
                      {' / '}
                      <span className="text-rose-600 dark:text-rose-400 font-semibold">{o.lostCount}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums whitespace-nowrap">
                      {formatIdr(o.wonValueIdr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
