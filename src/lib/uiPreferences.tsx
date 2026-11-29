import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { GlobalSearchEntityType } from '../models/erpUpgrades';

export type TableDensity = 'comfortable' | 'compact';

export interface DrawerTarget {
  entityType: GlobalSearchEntityType;
  id: string;
}

export interface CloneDraftTarget {
  kind: 'po' | 'so' | 'quotation';
  sourceId: string;
  nonce: number;
}

interface UiPreferencesContextValue {
  density: TableDensity;
  setDensity: (d: TableDensity) => void;
  toggleDensity: () => void;
  drawerTarget: DrawerTarget | null;
  openDetailDrawer: (target: DrawerTarget) => void;
  closeDetailDrawer: () => void;
  cloneTarget: CloneDraftTarget | null;
  triggerCloneDraft: (kind: 'po' | 'so' | 'quotation', sourceId: string) => void;
  clearCloneDraft: () => void;
  globalSearchOpen: boolean;
  setGlobalSearchOpen: (open: boolean) => void;
}

const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(null);

const DENSITY_STORAGE_KEY = 'dqh_table_density_v1';

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [density, setDensityState] = useState<TableDensity>(() => {
    try {
      const saved = window.localStorage.getItem(DENSITY_STORAGE_KEY);
      return saved === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);
  const [cloneTarget, setCloneTarget] = useState<CloneDraftTarget | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  const setDensity = useCallback((d: TableDensity) => {
    setDensityState(d);
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, d);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const toggleDensity = useCallback(() => {
    setDensity(density === 'comfortable' ? 'compact' : 'comfortable');
  }, [density, setDensity]);

  const openDetailDrawer = useCallback((target: DrawerTarget) => {
    setDrawerTarget(target);
  }, []);

  const closeDetailDrawer = useCallback(() => {
    setDrawerTarget(null);
  }, []);

  const triggerCloneDraft = useCallback((kind: 'po' | 'so' | 'quotation', sourceId: string) => {
    setCloneTarget({ kind, sourceId, nonce: Date.now() });
  }, []);

  const clearCloneDraft = useCallback(() => {
    setCloneTarget(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <UiPreferencesContext.Provider
      value={{
        density,
        setDensity,
        toggleDensity,
        drawerTarget,
        openDetailDrawer,
        closeDetailDrawer,
        cloneTarget,
        triggerCloneDraft,
        clearCloneDraft,
        globalSearchOpen,
        setGlobalSearchOpen,
      }}
    >
      <div className={density === 'compact' ? 'erp-density-compact' : 'erp-density-comfortable'}>
        {children}
      </div>
    </UiPreferencesContext.Provider>
  );
}

export function useUiPreferences() {
  const ctx = useContext(UiPreferencesContext);
  if (!ctx) {
    throw new Error('useUiPreferences must be used within UiPreferencesProvider');
  }
  return ctx;
}
