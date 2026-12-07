import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { cn } from '../lib/utils';
import { getCatalogMonogram } from '../models/catalogModel';

interface CatalogProductImageProps {
  src?: string;
  alt: string;
  categoryName?: string;
  className?: string;
  aspectClassName?: string;
  compact?: boolean;
}

export function CatalogProductImage({
  src,
  alt,
  categoryName,
  className,
  aspectClassName = 'aspect-square',
  compact = false,
}: CatalogProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanSrc = (src || '').trim();
  const showImage = Boolean(cleanSrc) && !failed;
  const monogram = getCatalogMonogram(alt);

  return (
    <div
      className={cn(
        'relative w-full overflow-hidden bg-[#F8FAFC] flex items-center justify-center',
        aspectClassName,
        className
      )}
    >
      {showImage ? (
        <img
          src={cleanSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className={cn(
            'h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]',
            compact ? 'p-1.5' : 'p-2.5'
          )}
        />
      ) : (
        <div
          className={cn(
            'flex flex-col items-center justify-center text-center select-none w-full',
            compact ? 'gap-1 px-1.5' : 'gap-1.5 px-3'
          )}
        >
          <div
            className={cn(
              'bg-white border border-slate-200/90 flex items-center justify-center font-bold tracking-tight text-[#1B5E99]',
              compact
                ? 'h-9 w-9 sm:h-10 sm:w-10 rounded-lg text-xs'
                : 'h-12 w-12 rounded-xl text-sm'
            )}
          >
            {monogram}
          </div>
          <div
            className={cn(
              'flex items-center justify-center gap-1 font-medium text-slate-400 tracking-wide max-w-full',
              compact ? 'text-[9px]' : 'text-[10px] uppercase tracking-wider'
            )}
          >
            {!compact && <Package className="h-3 w-3 shrink-0" />}
            <span className={cn('truncate', compact ? 'max-w-[88px] sm:max-w-[110px]' : 'max-w-[140px]')}>
              {categoryName || 'Domestiq Hub'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
