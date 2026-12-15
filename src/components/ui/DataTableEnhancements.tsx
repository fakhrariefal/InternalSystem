import { ChevronLeft, ChevronRight, Rows3, Rows4 } from 'lucide-react';
import React from 'react';
import { useI18n } from '../../lib/i18n';
import { useUiPreferences } from '../../lib/uiPreferences';
import { cn } from '../../lib/utils';
import type { TablePeriodPreset } from '../../models/erpUpgrades';
import { Button } from './primitives';

export function DensityToggleButton() {
  const { density, toggleDensity } = useUiPreferences();
  const { tr } = useI18n();
  const isCompact = density === 'compact';

  const tooltipLabel = isCompact
    ? tr('Tampilan Padat — klik untuk Nyaman', 'Compact view — switch to Comfortable')
    : tr('Tampilan Nyaman — klik untuk Padat', 'Comfortable view — switch to Compact');

  return (
    <div className="relative inline-flex group shrink-0">
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={toggleDensity}
        title={tooltipLabel}
        aria-label={tooltipLabel}
        data-testid="density-toggle-btn"
        className="shrink-0"
      >
        {isCompact ? (
          <Rows4 className="h-4 w-4 text-[#1B5E99] dark:text-[#D9AA32]" />
        ) : (
          <Rows3 className="h-4 w-4 text-slate-600 dark:text-slate-300" />
        )}
      </Button>
      <span
        role="tooltip"
        className="pointer-events-none hidden sm:block opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity absolute right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded-md bg-[#0B1B3A] dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-white shadow-lg border border-white/10"
      >
        {isCompact ? tr('Mode Padat', 'Compact') : tr('Mode Nyaman', 'Comfortable')}
      </span>
    </div>
  );
}

export function PeriodFilterChips({
  value,
  onChange,
}: {
  value: TablePeriodPreset;
  onChange: (preset: TablePeriodPreset) => void;
}) {
  const { tr } = useI18n();
  const options: Array<{ id: TablePeriodPreset; label: string }> = [
    { id: 'all', label: tr('Semua', 'All') },
    { id: 'month', label: tr('Bulan Ini', 'This Month') },
    { id: '30d', label: tr('30 Hari', '30 Days') },
    { id: '90d', label: tr('90 Hari', '90 Days') },
  ];

  return (
    <div
      role="group"
      aria-label={tr('Filter periode', 'Period filter')}
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#10213F] p-0.5 shrink-0"
    >
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          onClick={() => onChange(opt.id)}
          className={cn(
            'min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer',
            value === opt.id
              ? 'bg-[#0B1B3A] dark:bg-[#1B5E99] text-white shadow-2xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#0B1B3A] dark:hover:text-white hover:bg-white dark:hover:bg-[#172C52]'
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function TablePaginationBar({
  totalItems,
  currentPage,
  totalPages,
  pageSize,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
}: {
  totalItems: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const { tr } = useI18n();
  if (totalItems === 0) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="tabular-nums">
          {tr(
            `Menampilkan ${startIndex + 1}–${endIndex} dari ${totalItems} data`,
            `Showing ${startIndex + 1}–${endIndex} of ${totalItems} rows`
          )}
        </span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
          ·
        </span>
        <label className="inline-flex items-center gap-1.5">
          <span>{tr('Baris:', 'Rows:')}</span>
          <select
            aria-label={tr('Baris per halaman', 'Rows per page')}
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#10213F] px-2 py-1 text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B5E99]"
          >
            {[25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1.5 self-end sm:self-auto">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          aria-label={tr('Halaman sebelumnya', 'Previous page')}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{tr('Prev', 'Prev')}</span>
        </Button>
        <span className="px-2.5 font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums whitespace-nowrap">
          {currentPage} / {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          aria-label={tr('Halaman berikutnya', 'Next page')}
        >
          <span className="hidden sm:inline">{tr('Next', 'Next')}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function ModuleSkeletonLoader() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading module">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-24 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-[#0D1B35] p-4 space-y-2.5"
          >
            <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-6 w-32 rounded bg-slate-200 dark:bg-slate-700" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-[#0D1B35] p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="h-5 w-44 rounded bg-slate-200 dark:bg-slate-700" />
          <div className="h-9 w-28 rounded-lg bg-slate-200 dark:bg-slate-700" />
        </div>
        <div className="space-y-2.5 pt-2">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="h-10 w-full rounded bg-slate-100 dark:bg-slate-800" />
          ))}
        </div>
      </div>
    </div>
  );
}
