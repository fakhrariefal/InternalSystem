import { ArrowRight, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useUiPreferences } from '../lib/uiPreferences';
import { cn } from '../lib/utils';
import { buildGlobalSearchResults, type GlobalSearchResultItem } from '../models/erpUpgrades';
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
  const { tr } = useI18n();
  const { globalSearchOpen, setGlobalSearchOpen, openDetailDrawer } = useUiPreferences();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(
    () => buildGlobalSearchResults(state, query, userRole, 20),
    [state, query, userRole]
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
        className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="h-5 w-5 text-[#1B5E99] shrink-0" aria-hidden="true" />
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
            className="flex-1 bg-transparent text-sm text-[#0B1B3A] placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setGlobalSearchOpen(false)}
            aria-label={tr('Tutup pencarian global', 'Close global search')}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results Body */}
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
          {query.trim() === '' ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[#0B1B3A]">
                {tr('Lompat Cepat Lintas Modul ERP', 'Cross-Module Quick Jump')}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {tr(
                  'Ketik nomor dokumen (mis. PO-2026, SO-2026, INV-AR, QT), kode SKU barang, nama vendor, atau nama customer untuk membuka detail instan.',
                  'Type any document number (e.g. PO-2026, SO-2026, INV-AR, QT), SKU, vendor, or customer name to open its detail drawer immediately.'
                )}
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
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
                    isSelected ? 'bg-[#EBF3FA]' : 'bg-white hover:bg-slate-50'
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="inline-flex items-center justify-center px-2 py-1 rounded-md bg-[#0B1B3A] text-white text-[10px] font-bold tracking-wide shrink-0 tabular-nums">
                      {item.badgeLabel}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0B1B3A] truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.status && (
                      <span className="text-[11px] font-medium text-[#1B5E99] bg-white border border-slate-200 px-2 py-0.5 rounded-md">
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
        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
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
