import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import { useUiPreferences } from '../../../lib/uiPreferences';
import { cn } from '../../../lib/utils';
import { formatCompactIdr, formatCurrency } from '../../../models/erpLogic';

export interface PnlChartPoint {
  monthKey: string;
  displayLabel: string;
  revenueIdr: number;
  grossProfitIdr: number;
  netIncomeIdr: number;
  poCount: number;
  soCount: number;
}

export interface TradeChartPoint {
  monthLabel: string;
  pembelianIdr: number;
  penjualanIdr: number;
}

interface DashboardTrendChartCardProps {
  chartMode: 'pnl' | 'trade';
  onChartModeChange: (mode: 'pnl' | 'trade') => void;
  pnlSeries: PnlChartPoint[];
  tradeSeries: TradeChartPoint[];
}

export function DashboardTrendChartCard({
  chartMode,
  onChartModeChange,
  pnlSeries,
  tradeSeries,
}: DashboardTrendChartCardProps) {
  const { lang, tr } = useI18n();
  const { theme } = useUiPreferences();
  const isDark = theme === 'dark';

  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tickColor = isDark ? '#94A3B8' : '#64748B';
  const primaryStroke = isDark ? '#3B82F6' : '#1B5E99';
  const secondaryStroke = isDark ? '#10B981' : '#0B1B3A';
  const goldStroke = '#D9AA32';

  const chartData: Array<{
    name: string;
    revenue?: number;
    grossProfit?: number;
    netIncome?: number;
    po?: number;
    so?: number;
  }> =
    chartMode === 'pnl'
      ? pnlSeries.map((m) => ({
          name: m.displayLabel,
          revenue: m.revenueIdr,
          grossProfit: m.grossProfitIdr,
          netIncome: m.netIncomeIdr,
        }))
      : tradeSeries.map((d) => ({
          name: d.monthLabel,
          po: d.pembelianIdr,
          so: d.penjualanIdr,
        }));

  const hasData = chartData.length > 0;

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0 pb-3">
        <div className="min-w-0">
          <CardTitle className="text-[15px]">
            {chartMode === 'pnl'
              ? tr('Ringkasan Omzet & Laba', 'Revenue & Profit Overview')
              : tr('Pembelian vs Penjualan', 'Procurement vs Sales')}
          </CardTitle>
          <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            {chartMode === 'pnl' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryStroke }} />
                  {tr('Pendapatan', 'Revenue')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: secondaryStroke }} />
                  {tr('Laba Kotor', 'Gross Profit')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: goldStroke }} />
                  {tr('Laba Bersih', 'Net Income')}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryStroke }} />
                  {tr('Pembelian (PO)', 'Procurement (PO)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: goldStroke }} />
                  {tr('Penjualan (SO)', 'Sales (SO)')}
                </span>
              </>
            )}
          </div>
        </div>

        <div
          role="group"
          aria-label={tr('Mode grafik', 'Chart mode')}
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0D1422] p-0.5 self-start sm:self-auto shrink-0"
        >
          <button
            type="button"
            onClick={() => onChartModeChange('pnl')}
            className={cn(
              'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
              chartMode === 'pnl'
                ? 'bg-[#0B1B3A] text-white dark:bg-blue-600 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white'
            )}
          >
            {tr('Omzet & Laba', 'Revenue & P&L')}
          </button>
          <button
            type="button"
            onClick={() => onChartModeChange('trade')}
            className={cn(
              'px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer',
              chartMode === 'trade'
                ? 'bg-[#0B1B3A] text-white dark:bg-blue-600 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white'
            )}
          >
            {tr('PO vs SO', 'PO vs SO')}
          </button>
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col justify-center pt-4">
        {!hasData ? (
          <div className="h-[250px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
            {tr(
              'Belum ada transaksi terposting untuk menampilkan grafik tren bulanan.',
              'No posted transactions yet to display monthly trend charts.'
            )}
          </div>
        ) : (
          <div className="h-[228px] sm:h-[244px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradPrimary" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={primaryStroke} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={primaryStroke} stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="gradSecondary" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={secondaryStroke} stopOpacity={0.18} />
                    <stop offset="100%" stopColor={secondaryStroke} stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="gradGold" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={goldStroke} stopOpacity={0.24} />
                    <stop offset="100%" stopColor={goldStroke} stopOpacity={0.0} />
                  </linearGradient>
                </defs>

                <CartesianGrid
                  stroke={gridColor}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fill: tickColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                  dy={6}
                />
                <YAxis
                  tickFormatter={(v: number) =>
                    v === 0 ? '0' : formatCompactIdr(v, lang).replace(/^Rp\s*/i, '')
                  }
                  tick={{ fill: tickColor, fontSize: 11.5 }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    return (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1422] px-3.5 py-2.5 shadow-xl text-xs space-y-1.5">
                        <div className="font-bold text-[#0B1B3A] dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1">
                          {label}
                        </div>
                        {payload.map((entry) => (
                          <div
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-4"
                          >
                            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: entry.color }}
                              />
                              {entry.name}
                            </span>
                            <span className="font-semibold tabular-nums text-[#0B1B3A] dark:text-white">
                              {formatCurrency(Number(entry.value || 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }}
                />

                {chartMode === 'pnl' ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name={tr('Pendapatan', 'Revenue')}
                      stroke={primaryStroke}
                      strokeWidth={2.25}
                      fill="url(#gradPrimary)"
                      activeDot={{ r: 4, strokeWidth: 0 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="grossProfit"
                      name={tr('Laba Kotor', 'Gross Profit')}
                      stroke={secondaryStroke}
                      strokeWidth={2}
                      fill="url(#gradSecondary)"
                      activeDot={{ r: 4, strokeWidth: 0 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="netIncome"
                      name={tr('Laba Bersih', 'Net Income')}
                      stroke={goldStroke}
                      strokeWidth={2}
                      fill="url(#gradGold)"
                      activeDot={{ r: 4, strokeWidth: 0 }}
                    />
                  </>
                ) : (
                  <>
                    <Area
                      type="monotone"
                      dataKey="po"
                      name={tr('Pembelian (PO)', 'Procurement (PO)')}
                      stroke={primaryStroke}
                      strokeWidth={2.25}
                      fill="url(#gradPrimary)"
                      activeDot={{ r: 4, strokeWidth: 0 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="so"
                      name={tr('Penjualan (SO)', 'Sales (SO)')}
                      stroke={goldStroke}
                      strokeWidth={2.25}
                      fill="url(#gradGold)"
                      activeDot={{ r: 4, strokeWidth: 0 }}
                    />
                  </>
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
