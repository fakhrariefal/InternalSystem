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
}

export function CatalogProductImage({
  src,
  alt,
  categoryName,
  className,
  aspectClassName = 'aspect-[4/3]',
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
        'relative w-full overflow-hidden bg-slate-50 border-b border-slate-100 flex items-center justify-center',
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
          className="h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 text-center px-3 select-none">
          <div className="h-12 w-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-sm font-bold tracking-tight text-[#1B5E99]">
            {monogram}
          </div>
          <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase tracking-wider">
            <Package className="h-3 w-3" />
            <span className="truncate max-w-[140px]">
              {categoryName || 'PT Domestiq Hub'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
