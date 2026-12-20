import { ArrowRight } from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusLabel,
} from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import { useUiPreferences } from '../../../lib/uiPreferences';
import { formatCompactIdr, formatCurrency } from '../../../models/erpLogic';
import type { AppModule } from '../../../models/types';
import type { RecentOrderRow } from '../utils/dashboardHelpers';

interface DashboardRecentOrdersCardProps {
  orders: RecentOrderRow[];
  canOpenSales: boolean;
  canOpenPurchasing: boolean;
  onNavigateModule: (mod: AppModule) => void;
}

export function DashboardRecentOrdersCard({
  orders,
  canOpenSales,
  canOpenPurchasing,
  onNavigateModule,
}: DashboardRecentOrdersCardProps) {
  const { lang, tr } = useI18n();
  const { openDetailDrawer } = useUiPreferences();

  const viewAllTarget: AppModule | null = canOpenSales
    ? 'sales'
    : canOpenPurchasing
    ? 'purchasing'
    : null;

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="text-[15px]">
          {tr('Order Terbaru', 'Recent Orders')}
        </CardTitle>
        {viewAllTarget && (
          <button
            type="button"
            onClick={() => onNavigateModule(viewAllTarget)}
            className="text-xs font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {tr('Lihat semua', 'View all')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </CardHeader>

      <CardContent className="p-0 flex-1 overflow-x-auto">
        {orders.length === 0 ? (
          <div className="py-12 px-5 text-center text-xs text-slate-500 dark:text-slate-400">
            {tr('Belum ada transaksi PO atau SO tercatat.', 'No PO or SO orders recorded yet.')}
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#1F293B] text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 sm:pl-5 pr-3">{tr('Kode', 'Order ID')}</th>
                <th className="py-2.5 px-3">{tr('Partner', 'Partner')}</th>
                <th className="py-2.5 px-3 text-right">{tr('Nilai', 'Amount')}</th>
                <th className="py-2.5 pl-3 pr-4 sm:pr-5 text-right">{tr('Status', 'Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
              {orders.map((order) => (
                <tr
                  key={`${order.orderType}-${order.id}`}
                  onClick={() =>
                    openDetailDrawer({
                      entityType: order.entityType,
                      id: order.id,
                    })
                  }
                  className="hover:bg-[#F4F7FB]/80 dark:hover:bg-[#172033]/70 transition-colors cursor-pointer"
                >
                  <td className="py-3 pl-4 sm:pl-5 pr-3 whitespace-nowrap">
                    <span className="font-mono text-xs font-semibold text-[#0B1B3A] dark:text-slate-100">
                      {order.code}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[13px] text-slate-700 dark:text-slate-300 max-w-[200px] truncate">
                    {order.partnerName}
                  </td>
                  <td
                    className="py-3 px-3 text-right text-[13px] font-semibold tabular-nums text-[#0B1B3A] dark:text-slate-100 whitespace-nowrap"
                    title={formatCurrency(order.originalAmount, order.currency)}
                  >
                    {formatCompactIdr(order.amountIdr, lang)}
                  </td>
                  <td className="py-3 pl-3 pr-4 sm:pr-5 text-right whitespace-nowrap">
                    <StatusLabel status={order.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
