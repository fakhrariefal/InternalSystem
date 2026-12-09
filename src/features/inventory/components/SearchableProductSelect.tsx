import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { Product } from '../../../models/types';
import { getTotalProductStock, isIndentNonStockProduct } from '../utils/inventoryCalculations';
import { matchesProductSearchText } from '../utils/inventoryStockFilters';

export interface SearchableProductSelectProps {
  id?: string;
  products: Product[];
  value: string;
  onChange: (productId: string) => void;
  warehouseId?: string;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export function SearchableProductSelect({
  id,
  products,
  value,
  onChange,
  warehouseId,
  placeholder = 'Pilih produk...',
  disabled = false,
  ariaLabel,
}: SearchableProductSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === value) || null,
    [products, value]
  );

  const filteredProducts = useMemo(() => {
    if (!query.trim()) return products;
    return products.filter((p) => matchesProductSearchText(p, query));
  }, [products, query]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const getProductQty = (p: Product): number => {
    if (warehouseId && warehouseId !== 'ALL') {
      return Number(p.warehouseStocks?.[warehouseId] ?? 0);
    }
    return getTotalProductStock(p);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
        className={cn(
          'min-h-[44px] md:min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-left text-xs sm:text-sm text-slate-900 flex items-center justify-between gap-2 transition-colors',
          'hover:border-[#1B5E99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B5E99]',
          disabled && 'opacity-50 cursor-not-allowed bg-slate-50'
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          {selectedProduct ? (
            <>
              <span className="font-mono font-semibold text-[#154C7E]">
                {selectedProduct.sku}
              </span>
              <span className="text-slate-400 mx-1.5">—</span>
              <span className="font-medium text-[#0B1B3A]">{selectedProduct.name}</span>
            </>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
        </span>
        {selectedProduct && (
          <span
            className={cn(
              'shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
              getProductQty(selectedProduct) > 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-500'
            )}
          >
            {getProductQty(selectedProduct)} {selectedProduct.uomCode}
          </span>
        )}
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-slate-400 transition-transform',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 min-w-full w-[min(420px,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredProducts.length === 1) {
                    e.preventDefault();
                    onChange(filteredProducts[0].id);
                    setOpen(false);
                    setQuery('');
                  }
                }}
                placeholder="Cari SKU, nama produk, atau brand..."
                aria-label="Cari produk dalam daftar"
                className="w-full h-9 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#1B5E99] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Hapus pencarian produk"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div role="listbox" className="max-h-64 overflow-y-auto p-1 divide-y divide-slate-50">
            {filteredProducts.length === 0 ? (
              <div className="py-6 px-3 text-center text-xs text-slate-500">
                Tidak ada SKU yang cocok dengan &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filteredProducts.map((p) => {
                const qty = getProductQty(p);
                const isSelected = p.id === value;
                const indent = isIndentNonStockProduct(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(p.id);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={cn(
                      'w-full text-left rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 text-xs transition-colors',
                      isSelected ? 'bg-[#EBF3FA] text-[#0B1B3A]' : 'hover:bg-slate-50 text-slate-800'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isSelected && <Check className="h-3.5 w-3.5 text-[#1B5E99] shrink-0" />}
                        <span className="font-medium truncate">{p.name}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {p.sku}
                        {p.brand ? ` · ${p.brand}` : ''}
                        {indent ? ' · Indent' : ''}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 font-mono text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded',
                        qty > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      )}
                    >
                      {qty} {p.uomCode}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
