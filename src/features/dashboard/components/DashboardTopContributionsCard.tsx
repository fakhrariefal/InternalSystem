import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  NativeSelect,
} from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import { formatCompactIdr, formatCurrency, type ExecutiveRankItem } from '../../../models/erpLogic';
import { computeRelativeBarWidthPercent } from '../utils/dashboardHelpers';

export type RankingDimension = 'customers' | 'suppliers' | 'categories';

interface DashboardTopContributionsCardProps {
  rankingTab: RankingDimension;
  onRankingTabChange: (tab: RankingDimension) => void;
  items: ExecutiveRankItem[];
  onResetPeriod: () => void;
}

export function DashboardTopContributionsCard({
  rankingTab,
  onRankingTabChange,
  items,
  onResetPeriod,
}: DashboardTopContributionsCardProps) {
  const { lang, tr } = useI18n();
  const topFive = items.slice(0, 5);
  const maxVal = topFive.reduce((m, item) => Math.max(m, item.amountIdr), 0);

  const unitLabel =
    rankingTab === 'categories' ? 'SKU' : rankingTab === 'customers' ? 'SO' : 'PO';

  const barColorClass =
    rankingTab === 'customers'
      ? 'bg-[#1B5E99] dark:bg-blue-500'
      : rankingTab === 'suppliers'
      ? 'bg-[#D9AA32]'
      : 'bg-emerald-600 dark:bg-emerald-500';

  const titleLabel =
    rankingTab === 'customers'
      ? tr('Top Customer', 'Top Customers')
      : rankingTab === 'suppliers'
      ? tr('Top Supplier', 'Top Suppliers')
      : tr('Kategori Stok Utama', 'Top Stock Categories');

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
        <CardTitle className="text-[15px] truncate">{titleLabel}</CardTitle>
        <NativeSelect
          aria-label={tr('Kategori peringkat', 'Ranking category')}
          value={rankingTab}
          onChange={(e) => onRankingTabChange(e.target.value as RankingDimension)}
          className="w-auto min-w-[120px] min-h-[34px] md:min-h-[32px] py-1 pl-2.5 pr-8 text-xs font-medium shrink-0"
        >
          <option value="customers">{tr('Customer', 'Customers')}</option>
          <option value="suppliers">{tr('Supplier', 'Suppliers')}</option>
          <option value="categories">{tr('Kategori Stok', 'Stock Mix')}</option>
        </NativeSelect>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col justify-center pt-4">
        {topFive.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr(
                'Belum ada transaksi pada periode yang dipilih.',
                'No transactions recorded for the selected period.'
              )}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={onResetPeriod}>
              {tr('Tampilkan Semua Periode', 'Show All Periods')}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {topFive.map((item) => {
              const barPct = computeRelativeBarWidthPercent(item.amountIdr, maxVal);
              return (
                <div
                  key={item.id}
                  title={`${item.name}: ${formatCurrency(item.amountIdr)} (${item.count} ${unitLabel})`}
                  className="grid grid-cols-[minmax(0,1.25fr)_minmax(64px,1fr)_auto] items-center gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#0B1B3A] dark:text-slate-200 truncate">
                      {item.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.count} {unitLabel} · {item.sharePercent.toFixed(1)}%
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <div className="text-[13px] font-semibold tabular-nums text-[#0B1B3A] dark:text-slate-100 text-right whitespace-nowrap">
                    {formatCompactIdr(item.amountIdr, lang)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
