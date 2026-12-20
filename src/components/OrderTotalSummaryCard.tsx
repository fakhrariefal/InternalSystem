import type { ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';
import { formatCurrency } from '../models/erpLogic';
import type { CurrencyCode } from '../models/types';

export interface OrderTotalSummaryCardProps {
  currency: CurrencyCode;
  subtotal: number;
  discountAmount?: number;
  taxAmount: number;
  totalAmount: number;
  companyIsPkp: boolean;
  effectiveTaxRate: number;
  sectionTitle?: string;
  extraMeta?: ReactNode;
  sticky?: boolean;
  className?: string;
}

export function OrderTotalSummaryCard({
  currency,
  subtotal,
  discountAmount = 0,
  taxAmount,
  totalAmount,
  companyIsPkp,
  effectiveTaxRate,
  sectionTitle,
  extraMeta,
  sticky = true,
  className,
}: OrderTotalSummaryCardProps) {
  const { tr } = useI18n();
  const hasDiscount = discountAmount > 0;

  return (
    <div
      className={cn(
        sticky
          ? 'sticky bottom-0 shrink-0 z-20 border-t border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#0F172A] px-4 py-2.5 sm:px-6 sm:py-3'
          : '',
        className
      )}
    >
      <aside
        aria-label={tr('Ringkasan Total', 'Order Total Summary')}
        data-testid="order-total-summary"
        className="rounded-xl border border-[#C6D8EC] dark:border-sky-400/20 bg-[#F3F7FC] dark:bg-[#111827] px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-xs space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#0B1B3A] dark:text-slate-100">
            {sectionTitle || tr('3. Ringkasan Total', '3. Total Summary')}
          </div>
          {extraMeta && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              {extraMeta}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 pt-2 border-t border-[#DCE7F4] dark:border-white/[0.08] items-center">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {tr('Subtotal', 'Subtotal')}
            </div>
            <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
              {formatCurrency(subtotal, currency)}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {tr('Diskon', 'Discount')}
            </div>
            <div
              className={cn(
                'font-mono tabular-nums text-xs sm:text-sm font-semibold truncate',
                hasDiscount ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
              )}
            >
              {hasDiscount ? `-${formatCurrency(discountAmount, currency)}` : formatCurrency(0, currency)}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {companyIsPkp
                ? tr(`Pajak (PPN ${effectiveTaxRate}%)`, `Tax (VAT ${effectiveTaxRate}%)`)
                : tr('Pajak (Non-PKP 0%)', 'Tax (Non-PKP 0%)')}
            </div>
            <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
              {formatCurrency(taxAmount, currency)}
            </div>
          </div>

          <div className="min-w-0 sm:text-right rounded-lg bg-white dark:bg-[#0B0F17] border border-[#C6D8EC] dark:border-sky-400/25 px-2.5 py-1.5 sm:px-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#154C7E] dark:text-sky-400">
              {tr('Grand Total', 'Grand Total')}
            </div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-bold text-[#0B1B3A] dark:text-white truncate">
              {formatCurrency(totalAmount, currency)}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
