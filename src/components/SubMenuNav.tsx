import { Check, ChevronDown } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import type { BadgeTone, ModuleBadgeInfo } from '../models/navigationModel';
import { TabsList, TabsTrigger } from './ui/primitives';

export function NavBadge({
  count,
  tone = 'info',
  tooltip,
  compact = false,
  onDark = false,
  className,
}: {
  count: number;
  tone?: BadgeTone;
  tooltip?: string;
  compact?: boolean;
  onDark?: boolean;
  className?: string;
}) {
  if (!count || count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);

  const toneClass = onDark
    ? tone === 'danger'
      ? 'bg-red-500 text-white'
      : tone === 'warning'
      ? 'bg-[#D9AA32] text-[#0B1B3A]'
      : tone === 'neutral'
      ? 'bg-white/15 text-slate-200'
      : 'bg-blue-500/85 text-white'
    : tone === 'danger'
    ? 'bg-red-600 text-white dark:bg-red-500/90'
    : tone === 'warning'
    ? 'bg-[#D9AA32] text-[#0B1B3A] dark:bg-amber-400 dark:text-[#0B1B3A]'
    : tone === 'neutral'
    ? 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-200'
    : 'bg-[#1B5E99] text-white dark:bg-blue-500/85';

  return (
    <span
      title={tooltip}
      className={cn(
        'inline-flex items-center justify-center rounded-full font-bold tabular-nums leading-none shrink-0',
        compact ? 'min-w-[16px] h-4 px-1 text-[10px]' : 'min-w-[18px] h-[18px] px-1.5 text-[10.5px]',
        toneClass,
        className
      )}
    >
      {label}
    </span>
  );
}

export interface ModuleTabBarItem {
  value: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: ModuleBadgeInfo | null;
}

/**
 * Unified module sub-navigation bar:
 * - Desktop (`md+`): crisp underlined `TabsList` with optional icons & actionable `NavBadge`
 * - Mobile (`< md`): clean dropdown picker button when `items.length > 3` so users never hunt
 *   through hidden horizontal tabs on small screens; standard tabs otherwise.
 */
export function ModuleTabBar({
  items,
  activeValue,
  onSelect,
  lang = 'id',
  className,
}: {
  items: ModuleTabBarItem[];
  activeValue: string;
  onSelect: (value: string) => void;
  lang?: 'id' | 'en';
  className?: string;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const useMobilePicker = items.length > 3;

  useEffect(() => {
    if (!mobileOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const activeItem = items.find((i) => i.value === activeValue) || items[0];
  const ActiveIcon = activeItem?.icon;

  return (
    <div className={cn('w-full', className)}>
      {/* Mobile compact picker for 4+ sub-menus */}
      {useMobilePicker && activeItem && (
        <div className="md:hidden relative" ref={dropdownRef}>
          <button
            type="button"
            aria-expanded={mobileOpen}
            aria-haspopup="listbox"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-[#1F293B] bg-white dark:bg-[#111827] text-[#0B1B3A] dark:text-slate-100 shadow-xs cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              {ActiveIcon && (
                <ActiveIcon className="h-4 w-4 text-[#1B5E99] dark:text-blue-400 shrink-0" />
              )}
              <span className="text-sm font-semibold truncate">{activeItem.label}</span>
              {activeItem.badge && (
                <NavBadge
                  count={activeItem.badge.count}
                  tone={activeItem.badge.tone}
                  tooltip={lang === 'en' ? activeItem.badge.tooltipEn : activeItem.badge.tooltipId}
                />
              )}
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-slate-400 shrink-0 transition-transform',
                mobileOpen && 'rotate-180'
              )}
            />
          </button>

          {mobileOpen && (
            <div
              role="listbox"
              aria-label={lang === 'en' ? 'Select section' : 'Pilih sub-menu'}
              className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl border border-slate-200 dark:border-[#1F293B] bg-white dark:bg-[#111827] shadow-xl p-1.5 space-y-0.5"
            >
              {items.map((item) => {
                const Icon = item.icon;
                const isSelected = item.value === activeValue;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelect(item.value);
                      setMobileOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 px-3 min-h-[42px] rounded-lg text-sm transition-colors cursor-pointer text-left',
                      isSelected
                        ? 'bg-[#EBF3FA] dark:bg-blue-500/15 text-[#1B5E99] dark:text-blue-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 font-medium'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {Icon && (
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isSelected ? 'text-[#1B5E99] dark:text-blue-400' : 'text-slate-400'
                          )}
                        />
                      )}
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {item.badge && (
                        <NavBadge
                          count={item.badge.count}
                          tone={item.badge.tone}
                          tooltip={lang === 'en' ? item.badge.tooltipEn : item.badge.tooltipId}
                        />
                      )}
                      {isSelected && <Check className="h-4 w-4 text-[#1B5E99] dark:text-blue-400" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Standard underlined tab bar (desktop always, mobile when <= 3 items) */}
      <div className={cn(useMobilePicker ? 'hidden md:block' : 'block')}>
        <TabsList>
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <TabsTrigger key={item.value} value={item.value} className="whitespace-nowrap">
                {Icon && <Icon className="h-3.5 w-3.5 opacity-80 shrink-0" />}
                <span>{item.label}</span>
                {item.badge && (
                  <NavBadge
                    count={item.badge.count}
                    tone={item.badge.tone}
                    tooltip={lang === 'en' ? item.badge.tooltipEn : item.badge.tooltipId}
                    className="ml-0.5"
                  />
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </div>
    </div>
  );
}

export interface SegmentedSubOption<T extends string = string> {
  value: T;
  label: string;
  badge?: ModuleBadgeInfo | null;
}

/**
 * Secondary segmented switcher rendered inside grouped primary tabs
 * (e.g., Stok: Real-Time | Batch & Expired, Hutang & Piutang: Daftar | Aging Report).
 */
export function SegmentedSubToggle<T extends string = string>({
  options,
  value,
  onChange,
  lang = 'id',
  className,
}: {
  options: SegmentedSubOption<T>[];
  value: T;
  onChange: (value: T) => void;
  lang?: 'id' | 'en';
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-[#1F293B] bg-slate-100/80 dark:bg-[#0D1320]',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 min-h-[34px] rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer',
              active
                ? 'bg-white dark:bg-[#1B263B] text-[#0B1B3A] dark:text-white shadow-xs border border-slate-200/80 dark:border-white/10'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1B3A] dark:hover:text-white border border-transparent'
            )}
          >
            <span>{opt.label}</span>
            {opt.badge && (
              <NavBadge
                count={opt.badge.count}
                tone={opt.badge.tone}
                tooltip={lang === 'en' ? opt.badge.tooltipEn : opt.badge.tooltipId}
                compact
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
