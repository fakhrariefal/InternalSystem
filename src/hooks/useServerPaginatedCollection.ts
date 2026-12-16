import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthMode } from '../controllers/useErpController';
import {
  doesMutationAffectCollection,
  reconcileServerItemsWithLocal,
  subscribeErpTableMutation,
} from '../lib/erpMutationBus';
import { paginateItems } from '../models/erpUpgrades';
import {
  fetchPaginatedErpCollection,
  type ServerPaginatedCollectionKey,
  type ServerPeriodFilter,
} from '../services/supabaseService';
import { useDebouncedValue } from './useDebouncedValue';

export interface UseServerPaginatedCollectionOptions<T> {
  authMode: AuthMode;
  companyId: string;
  collection: ServerPaginatedCollectionKey;
  localItems: T[];
  page: number;
  pageSize: number;
  search?: string;
  debounceMs?: number;
  status?: string;
  periodPreset?: ServerPeriodFilter;
  dateFrom?: string;
  dateTo?: string;
  ledgerType?: 'AP' | 'AR' | 'ALL';
  returnType?: 'PURCHASE_RETURN' | 'SALES_RETURN' | 'ALL';
  warehouseId?: string;
  journalType?: string;
  sortField?: string;
  sortAsc?: boolean;
  /** Optional explicit post-commit sync token (avoid passing pre-commit array length) */
  syncTrigger?: number | string;
}

export interface PaginatedCollectionView<T> {
  items: T[];
  totalItems: number;
  currentPage: number;
  totalPages: number;
  pageSize: number;
  startIndex: number;
  endIndex: number;
  loading: boolean;
  error: string | null;
  isServerPaginated: boolean;
  debouncedSearch: string;
  refresh: () => void;
}

export function useServerPaginatedCollection<T>(
  options: UseServerPaginatedCollectionOptions<T>
): PaginatedCollectionView<T> {
  const {
    authMode,
    companyId,
    collection,
    localItems,
    page,
    pageSize,
    search = '',
    debounceMs = 300,
    status,
    periodPreset,
    dateFrom,
    dateTo,
    ledgerType,
    returnType,
    warehouseId,
    journalType,
    sortField,
    sortAsc,
    syncTrigger,
  } = options;

  const debouncedSearch = useDebouncedValue(search, debounceMs);
  const canQueryServer = authMode === 'supabase' && Boolean(companyId);

  const [serverItems, setServerItems] = useState<T[] | null>(null);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [serverFrom, setServerFrom] = useState(0);
  const [serverTo, setServerTo] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualTick, setManualTick] = useState(0);
  const [mutationTick, setMutationTick] = useState(0);
  const requestSeqRef = useRef(0);

  const refresh = useCallback(() => {
    setManualTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!canQueryServer) return;
    let coalesceTimer: number | null = null;

    const unsubscribe = subscribeErpTableMutation((mutatedTables) => {
      if (!doesMutationAffectCollection(collection, mutatedTables)) return;
      if (coalesceTimer !== null) {
        window.clearTimeout(coalesceTimer);
      }
      coalesceTimer = window.setTimeout(() => {
        coalesceTimer = null;
        setMutationTick((prev) => prev + 1);
      }, 75);
    });

    return () => {
      if (coalesceTimer !== null) {
        window.clearTimeout(coalesceTimer);
      }
      unsubscribe();
    };
  }, [canQueryServer, collection]);

  useEffect(() => {
    if (!canQueryServer) {
      requestSeqRef.current += 1;
      setServerItems(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const reqId = ++requestSeqRef.current;
    setLoading(true);
    setError(null);

    fetchPaginatedErpCollection<T>({
      companyId,
      collection,
      page,
      pageSize,
      search: debouncedSearch,
      status,
      periodPreset,
      dateFrom,
      dateTo,
      ledgerType,
      returnType,
      warehouseId,
      journalType,
      sortField,
      sortAsc,
    })
      .then((result) => {
        if (cancelled || reqId !== requestSeqRef.current) return;
        setServerItems(result.items);
        setServerTotal(result.totalCount);
        setServerTotalPages(result.totalPages);
        setServerFrom(result.from);
        setServerTo(result.to);
      })
      .catch((err) => {
        if (cancelled || reqId !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
        setServerItems(null);
      })
      .finally(() => {
        if (!cancelled && reqId === requestSeqRef.current) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    canQueryServer,
    collection,
    companyId,
    dateFrom,
    dateTo,
    debouncedSearch,
    journalType,
    ledgerType,
    manualTick,
    mutationTick,
    page,
    pageSize,
    periodPreset,
    returnType,
    sortAsc,
    sortField,
    status,
    syncTrigger,
    warehouseId,
  ]);

  const reconciledServerItems = useMemo(
    () => (serverItems ? reconcileServerItemsWithLocal(serverItems, localItems) : null),
    [localItems, serverItems]
  );

  const localPaged = useMemo(
    () => paginateItems(localItems, page, pageSize),
    [localItems, page, pageSize]
  );

  if (canQueryServer && reconciledServerItems !== null) {
    return {
      items: reconciledServerItems,
      totalItems: serverTotal,
      currentPage: Math.min(page, serverTotalPages),
      totalPages: serverTotalPages,
      pageSize,
      startIndex: serverFrom,
      endIndex: serverTo,
      loading,
      error,
      isServerPaginated: true,
      debouncedSearch,
      refresh,
    };
  }

  return {
    items: localPaged.items,
    totalItems: localPaged.totalItems,
    currentPage: localPaged.currentPage,
    totalPages: localPaged.totalPages,
    pageSize: localPaged.pageSize,
    startIndex: localPaged.startIndex,
    endIndex: localPaged.endIndex,
    loading,
    error,
    isServerPaginated: false,
    debouncedSearch,
    refresh,
  };
}
