import { useEffect, useState } from 'react';

/**
 * Menunda perubahan nilai selama `delayMs` ms (default 300ms)
 * agar pencarian server-side / filter ribuan baris tidak memicu query di setiap ketukan keyboard.
 */
export function useDebouncedValue<T>(value: T, delayMs: number = 300): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, Math.max(0, delayMs));
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
