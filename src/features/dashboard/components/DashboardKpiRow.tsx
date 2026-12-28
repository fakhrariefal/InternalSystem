import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { useI18n } from '../../../lib/i18n';
import { useUiPreferences } from '../../../lib/uiPreferences';
import { cn } from '../../../lib/utils';
import { formatCompactIdr, formatCurrency } from '../../../models/erpLogic';
import type { AppModule } from '../../../models/types';

export interface KpiTrendValue {
  percent: number | null;
  direction: 'up' | 'down' | 'flat';
}

interface DashboardKpiRowProps {
  revenueIdr: number;
  grossProfitIdr: number;
  grossMarginPct: number;
  netIncomeIdr: number;
  netMarginPct: number;
  cashAndBankIdr: number;
  netWorkingCapitalIdr: number;
  trends: {
    rev: KpiTrendValue;
    gp: KpiTrendValue;
    ni: KpiTrendValue;
    so: KpiTrendValue;
  };
  sparkSeries: {
    revenue: number[];
    grossProfit: number[];
    netIncome: number[];
    soTotal: number[];
  };
  canOpenAccounting: boolean;
  canOpenReports: boolean;
  onNavigateModule: (mod: AppModule) => void;
}

function InlineTrendDelta({ trend, title }: { trend: KpiTrendValue; title?: string }) {
  if (trend.percent === null) return null;
  const isUp = trend.direction === 'up';
  const isDown = trend.direction === 'down';
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums whitespace-nowrap shrink-0',
        isUp
          ? 'text-emerald-600 dark:text-emerald-400'
          : isDown
          ? 'text-red-600 dark:text-red-400'
          : 'text-slate-500 dark:text-slate-400'
      )}
    >
      {isUp && <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
      {isDown && <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
      {trend.percent > 0 ? `+${trend.percent.toFixed(1)}%` : `${trend.percent.toFixed(1)}%`}
      <span className="text-[10px] font-normal opacity-75 ml-0.5">MoM</span>
    </span>
  );
}

function MiniSparkArea({
  id,
  values,
  stroke,
}: {
  id: string;
  values: number[];
  stroke: string;
}) {
  const safeValues = values.length >= 2 ? values : [0, ...values];
  const data = safeValues.map((v, idx) => ({ idx, val: v }));

  return (
    <div className="h-10 w-full min-w-0" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.28} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="val"
            stroke={stroke}
            strokeWidth={2}
            fill={`url(#${id})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DashboardKpiRow({
  revenueIdr,
  grossProfitIdr,
  grossMarginPct,
  netIncomeIdr,
  netMarginPct,
  cashAndBankIdr,
  netWorkingCapitalIdr,
  trends,
  sparkSeries,
  canOpenAccounting,
  canOpenReports,
  onNavigateModule,
}: DashboardKpiRowProps) {
  const { lang, tr } = useI18n();
  const { theme } = useUiPreferences();
  const isDark = theme === 'dark';

  const cards = [
    {
      id: 'kpi-rev',
      label: tr('Pendapatan Usaha', 'Operating Revenue'),
      value: revenueIdr,
      meta: `${formatCurrency(revenueIdr)}`,
      badgeText: undefined as string | undefined,
      trend: trends.rev,
      values: sparkSeries.revenue,
      stroke: isDark ? '#3B82F6' : '#1B5E99',
      valueClass: 'text-[#0B1B3A] dark:text-white',
      onClick: canOpenAccounting ? () => onNavigateModule('accounting') : undefined,
    },
    {
      id: 'kpi-gp',
      label: tr('Laba Kotor', 'Gross Profit'),
      value: grossProfitIdr,
      meta: `${tr('Margin Kotor', 'Gross Margin')}: ${grossMarginPct.toFixed(1)}% · ${formatCurrency(grossProfitIdr)}`,
      badgeText: `${grossMarginPct.toFixed(1)}%`,
      trend: trends.gp,
      values: sparkSeries.grossProfit,
      stroke: isDark ? '#60A5FA' : '#0B1B3A',
      valueClass: 'text-[#0B1B3A] dark:text-white',
      onClick: canOpenReports ? () => onNavigateModule('reports') : undefined,
    },
    {
      id: 'kpi-ni',
      label: tr('Laba Bersih', 'Net Income'),
      value: netIncomeIdr,
      meta: `${tr('Margin Bersih', 'Net Margin')}: ${netMarginPct.toFixed(1)}% · ${formatCurrency(netIncomeIdr)}`,
      badgeText: `${netMarginPct.toFixed(1)}%`,
      trend: trends.ni,
      values: sparkSeries.netIncome,
      stroke: netIncomeIdr >= 0 ? (isDark ? '#10B981' : '#059669') : (isDark ? '#F87171' : '#DC2626'),
      valueClass:
        netIncomeIdr >= 0
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-red-700 dark:text-red-400',
      onClick: canOpenAccounting ? () => onNavigateModule('accounting') : undefined,
    },
    {
      id: 'kpi-cash',
      label: tr('Kas & Bank', 'Cash & Bank'),
      value: cashAndBankIdr,
      meta: `${tr('Modal Kerja Bersih', 'Net Working Capital')}: ${formatCurrency(netWorkingCapitalIdr)}`,
      badgeText: undefined as string | undefined,
      trend: trends.so,
      values: sparkSeries.soTotal,
      stroke: '#D9AA32',
      valueClass: 'text-[#0B1B3A] dark:text-white',
      onClick: canOpenAccounting ? () => onNavigateModule('accounting') : undefined,
    },
  ];

  return (
    <section
      aria-label={tr('KPI Utama', 'Primary KPIs')}
      data-testid="dashboard-kpi-section"
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4"
    >
      {cards.map((card) => (
        <div
          key={card.id}
          role={card.onClick ? 'button' : undefined}
          tabIndex={card.onClick ? 0 : undefined}
          title={card.meta}
          onClick={card.onClick}
          onKeyDown={
            card.onClick
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    card.onClick?.();
                  }
                }
              : undefined
          }
          className={cn(
            'rounded-xl border border-slate-200/85 dark:border-[#1F293B] bg-white dark:bg-[#111827] pt-4 px-4 sm:pt-5 sm:px-5 pb-3 flex flex-col justify-between gap-2 transition-colors min-w-0',
            card.onClick &&
              'cursor-pointer hover:border-[#1B5E99]/45 dark:hover:border-blue-500/45'
          )}
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                {card.label}
              </span>
              {card.badgeText && (
                <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {card.badgeText}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span
                className={cn(
                  'text-2xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-none font-[var(--font-display)]',
                  card.valueClass
                )}
              >
                {formatCompactIdr(card.value, lang)}
              </span>
              <InlineTrendDelta
                trend={card.trend}
                title={tr(
                  'Perbandingan bulan terakhir terhadap bulan sebelumnya (MoM)',
                  'Latest month vs previous month (MoM)'
                )}
              />
            </div>
          </div>

          <div className="mt-1 -mx-1">
            <MiniSparkArea id={card.id} values={card.values} stroke={card.stroke} />
          </div>
        </div>
      ))}
    </section>
  );
}
