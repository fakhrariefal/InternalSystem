import { Minus, Plus } from 'lucide-react';
import React from 'react';
import { cn } from '../../lib/utils';
import { sanitizeCatalogQty } from '../../models/catalogModel';

interface CatalogQtyStepperProps {
  qty: number;
  unitLabel?: string;
  itemName: string;
  onChangeQty: (nextQty: number) => void;
  compact?: boolean;
}

export function CatalogQtyStepper({
  qty,
  unitLabel,
  itemName,
  onChangeQty,
  compact = false,
}: CatalogQtyStepperProps) {
  const safeQty = sanitizeCatalogQty(qty, 1);

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-md border border-slate-200 bg-white overflow-hidden',
        compact ? 'h-6' : 'h-8'
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onChangeQty(Math.max(1, safeQty - 1));
        }}
        disabled={safeQty <= 1}
        aria-label={`Kurangi qty ${itemName}`}
        className={cn(
          'inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-[#0B1B3A] disabled:opacity-35 disabled:pointer-events-none cursor-pointer transition-colors',
          compact ? 'w-5 h-full' : 'w-7 h-full'
        )}
      >
        <Minus className={compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} />
      </button>

      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={`Jumlah ${itemName}${unitLabel ? ` (${unitLabel})` : ''}`}
        value={String(safeQty)}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const digits = e.target.value.replace(/[^\d]/g, '');
          if (!digits) {
            onChangeQty(1);
            return;
          }
          onChangeQty(sanitizeCatalogQty(digits, 1));
        }}
        className={cn(
          'border-x border-slate-200 bg-transparent text-center font-mono font-semibold text-[#0B1B3A] tabular-nums focus:outline-none focus:bg-[#EFF5FB]',
          compact ? 'w-8 h-full text-[11px]' : 'w-11 h-full text-xs'
        )}
      />

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onChangeQty(safeQty + 1);
        }}
        aria-label={`Tambah qty ${itemName}`}
        className={cn(
          'inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-[#0B1B3A] cursor-pointer transition-colors',
          compact ? 'w-5 h-full' : 'w-7 h-full'
        )}
      >
        <Plus className={compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} />
      </button>
    </div>
  );
}
