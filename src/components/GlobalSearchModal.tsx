import { ArrowRight, Clock, Plus, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MODULE_LABELS, useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import { buildGlobalSearchResults, type GlobalSearchResultItem } from '../models/erpUpgrades';
import { getQuickCreateActions } from '../models/navigationModel';
import { canAccessModule } from '../models/rbac';
import type { AppModule, ErpState, UserRole } from '../models/types';

interface GlobalSearchModalProps {
  state: ErpState;
  userRole: UserRole;
  onNavigateModule: (mod: AppModule) => void;
}

export function GlobalSearchModal({
  state,
  userRole,
  onNavigateModule,
}: GlobalSearchModalProps) {
  const { lang, tr } = useI18n();
  const {
    globalSearchOpen,
    setGlobalSearchOpen,
    openDetailDrawer,
    recentModules,
    triggerQuickCreate,
  } = useUiPreferences();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(
    () => buildGlobalSearchResults(state, query, userRole, 20),
    [state, query, userRole]
  );

  const quickActions = useMemo(() => getQuickCreateActions(userRole), [userRole]);
  const accessibleRecentModules = useMemo(
    () => recentModules.filter((m) => canAccessModule(userRole, m)).slice(0, 4),
    [recentModules, userRole]
  );

  useEffect(() => {
    if (globalSearchOpen) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [globalSearchOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleSelect = (item: GlobalSearchResultItem) => {
    setGlobalSearchOpen(false);
    onNavigateModule(item.module);
    openDetailDrawer({ entityType: item.entityType, id: item.id });
  };

  if (!globalSearchOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0B1B3A]/60 backdrop-blur-[2px] p-4 pt-12 sm:pt-20"
      role="dialog"
      aria-modal="true"
      aria-label={tr('Pencarian Cepat Global ERP', 'Global ERP Quick Search')}
      onClick={() => setGlobalSearchOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-[#1F293B] bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1F293B]">
          <Search className="h-5 w-5 text-[#1B5E99] dark:text-blue-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setGlobalSearchOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => (results.length === 0 ? 0 : (prev + 1) % results.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  results.length === 0 ? 0 : (prev - 1 + results.length) % results.length
                );
              } else if (e.key === 'Enter' && results[selectedIndex]) {
                e.preventDefault();
                handleSelect(results[selectedIndex]);
              }
            }}
            placeholder={tr(
              'Cari No. PO, SO, Quotation, Invoice, SKU Produk, Supplier, Customer, atau Jurnal...',
              'Search PO, SO, Quotation, Invoice, Product SKU, Supplier, Customer, or Journal...'
            )}
            aria-label={tr('Kata kunci pencarian cepat', 'Quick search query')}
            className="flex-1 bg-transparent text-sm text-[#0B1B3A] dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setGlobalSearchOpen(false)}
            aria-label={tr('Tutup pencarian global', 'Close global search')}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-[#0B1B3A] dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results Body */}
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 dark:divide-[#1F293B]">
          {query.trim() === '' ? (
            <div className="p-4 sm:p-5 space-y-4">
              {quickActions.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-400">
                    {tr('Pintasan Aksi Cepat', 'Quick Create Actions')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {quickActions.map((act) => (
                      <button
                        key={act.kind}
                        type="button"
                        onClick={() => {
                          setGlobalSearchOpen(false);
                          onNavigateModule(act.targetModule);
                          triggerQuickCreate(act.kind);
                        }}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700/80 px-3 py-2.5 text-left hover:border-[#1B5E99]/50 dark:hover:border-blue-500/50 hover:bg-[#F4F7FB] dark:hover:bg-[#172033] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Plus className="h-4 w-4 text-[#1B5E99] dark:text-blue-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                              {lang === 'en' ? act.labelEn : act.labelId}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {lang === 'en' ? act.descriptionEn : act.descriptionId}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {accessibleRecentModules.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                    <Clock className="h-3 w-3" />
                    {tr('Modul Terakhir Dibuka', 'Recent Modules')}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {accessibleRecentModules.map((mod) => (
                      <button
                        key={mod}
                        type="button"
                        onClick={() => {
                          setGlobalSearchOpen(false);
                          onNavigateModule(mod);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#172033] px-3 py-1.5 text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 hover:border-[#1B5E99]/50 dark:hover:border-blue-500/50 hover:bg-[#F4F7FB] dark:hover:bg-[#1E293B] transition-colors cursor-pointer"
                      >
                        <span>{lang === 'en' ? MODULE_LABELS[mod].en : MODULE_LABELS[mod].id}</span>
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-[#1F293B]">
                {tr(
                  'Atau ketik nomor PO, SO, Quotation, Invoice, SKU barang, vendor, customer, atau jurnal untuk langsung membuka rinciannya.',
                  'Or type any PO, SO, Quotation, Invoice, SKU, vendor, customer, or journal entry to jump directly to its details.'
                )}
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {tr(
                `Tidak ada hasil untuk "${query}" yang dapat diakses oleh role Anda.`,
                `No accessible results found for "${query}".`
              )}
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={`${item.entityType}-${item.id}`}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleSelect(item)}
                  className={cn(
                    'w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer',
                    isSelected
                      ? 'bg-[#EBF3FA] dark:bg-[#172033]'
                      : 'bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-[#172033]/60'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="inline-flex items-center justify-center px-2 py-1 rounded-md bg-[#0B1B3A] dark:bg-blue-600/20 dark:text-blue-300 dark:border dark:border-blue-500/30 text-white text-xs font-semibold tracking-wide shrink-0 tabular-nums">
                      {item.badgeLabel}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.status && (
                      <span className="text-xs font-medium text-[#1B5E99] dark:text-blue-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md">
                        {item.status}
                      </span>
                    )}
                    <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Keyboard Footer */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0D1422] border-t border-slate-200 dark:border-[#1F293B] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span>↑↓ {tr('Pilih', 'Navigate')}</span>
            <span>Enter {tr('Buka Detail', 'Open Detail')}</span>
            <span>Esc {tr('Tutup', 'Close')}</span>
          </div>
          <span className="tabular-nums">
            {results.length > 0 ? `${results.length} ${tr('hasil', 'matches')}` : 'Ctrl / Cmd + K'}
          </span>
        </div>
      </div>
    </div>
  );
}
