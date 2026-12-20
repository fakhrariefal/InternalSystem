import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import { cn } from '../../../lib/utils';
import type { AppModule } from '../../../models/types';
import { formatRelativeTime, type ActivityFeedItem } from '../utils/dashboardHelpers';

interface DashboardActivityFeedCardProps {
  items: ActivityFeedItem[];
  onNavigateModule: (mod: AppModule) => void;
  onOpenAttentionTab: () => void;
}

export function DashboardActivityFeedCard({
  items,
  onNavigateModule,
  onOpenAttentionTab,
}: DashboardActivityFeedCardProps) {
  const { lang, tr } = useI18n();

  return (
    <Card className="flex flex-col h-full">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="text-[15px]">
          {tr('Aktivitas Terkini', 'Activity Feed')}
        </CardTitle>
        <button
          type="button"
          onClick={onOpenAttentionTab}
          className="text-xs font-semibold text-[#1B5E99] dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          {tr('Lihat semua', 'View all')}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </CardHeader>

      <CardContent className="p-0 flex-1">
        {items.length === 0 ? (
          <div className="py-12 px-5 text-center text-xs text-slate-500 dark:text-slate-400">
            {tr('Belum ada aktivitas terbaru.', 'No recent activity yet.')}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-[#1F293B]">
            {items.map((item) => {
              const Icon =
                item.source === 'stock'
                  ? Boxes
                  : item.severity === 'critical' || item.severity === 'warning'
                  ? AlertTriangle
                  : item.severity === 'success'
                  ? CheckCircle2
                  : FileText;

              const iconToneClass =
                item.severity === 'critical'
                  ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                  : item.severity === 'warning'
                  ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400'
                  : item.severity === 'success'
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'bg-[#EBF3FA] text-[#1B5E99] dark:bg-blue-500/15 dark:text-blue-400';

              const clickable = Boolean(item.targetModule);

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => item.targetModule && onNavigateModule(item.targetModule)}
                    className={cn(
                      'w-full px-4 sm:px-5 py-3 flex items-start justify-between gap-3 text-left transition-colors',
                      clickable
                        ? 'hover:bg-[#F4F7FB]/80 dark:hover:bg-[#172033]/70 cursor-pointer'
                        : 'cursor-default'
                    )}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={cn(
                          'mt-0.5 h-7 w-7 rounded-lg flex items-center justify-center shrink-0',
                          iconToneClass
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#0B1B3A] dark:text-slate-100 truncate">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap tabular-nums shrink-0 mt-0.5">
                      {formatRelativeTime(item.timestamp, lang)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
