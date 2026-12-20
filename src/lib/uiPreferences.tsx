import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { GlobalSearchEntityType } from '../models/erpUpgrades';
import type { QuickCreateKind } from '../models/navigationModel';
import type { AppModule } from '../models/types';

export type TableDensity = 'comfortable' | 'compact';
export type ThemeMode = 'light' | 'dark';

export interface DrawerTarget {
  entityType: GlobalSearchEntityType;
  id: string;
}

export interface CloneDraftTarget {
  kind: 'po' | 'so' | 'quotation';
  sourceId: string;
  nonce: number;
}

export interface QuickCreateIntent {
  kind: QuickCreateKind;
  nonce: number;
}

interface UiPreferencesContextValue {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  density: TableDensity;
  setDensity: (d: TableDensity) => void;
  toggleDensity: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  moduleTabs: Partial<Record<AppModule, string>>;
  getModuleTab: (mod: AppModule, fallback: string) => string;
  setModuleTab: (mod: AppModule, tab: string) => void;
  recentModules: AppModule[];
  recordModuleVisit: (mod: AppModule) => void;
  quickCreateIntent: QuickCreateIntent | null;
  triggerQuickCreate: (kind: QuickCreateKind) => void;
  clearQuickCreate: () => void;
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

const THEME_STORAGE_KEY = 'dqh_theme_v1';
const DENSITY_STORAGE_KEY = 'dqh_table_density_v1';
const SIDEBAR_STORAGE_KEY = 'dqh_sidebar_collapsed_v1';
const MODULE_TABS_STORAGE_KEY = 'dqh_module_tabs_v1';
const RECENT_MODULES_STORAGE_KEY = 'dqh_recent_modules_v1';

function applyThemeToDocument(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#080C14' : '#0B1B3A');
  }
}

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const [density, setDensityState] = useState<TableDensity>(() => {
    try {
      const saved = window.localStorage.getItem(DENSITY_STORAGE_KEY);
      return saved === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [moduleTabs, setModuleTabsState] = useState<Partial<Record<AppModule, string>>>(() => {
    try {
      const raw = window.sessionStorage.getItem(MODULE_TABS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  const [recentModules, setRecentModulesState] = useState<AppModule[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_MODULES_STORAGE_KEY);
      if (!raw) return ['dashboard'];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : ['dashboard'];
    } catch {
      return ['dashboard'];
    }
  });

  const [quickCreateIntent, setQuickCreateIntent] = useState<QuickCreateIntent | null>(null);
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null);
  const [cloneTarget, setCloneTarget] = useState<CloneDraftTarget | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyThemeToDocument(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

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

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed(!sidebarCollapsed);
  }, [sidebarCollapsed, setSidebarCollapsed]);

  const setModuleTab = useCallback((mod: AppModule, tab: string) => {
    setModuleTabsState((prev) => {
      if (prev[mod] === tab) return prev;
      const next = { ...prev, [mod]: tab };
      try {
        window.sessionStorage.setItem(MODULE_TABS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const getModuleTab = useCallback(
    (mod: AppModule, fallback: string) => moduleTabs[mod] || fallback,
    [moduleTabs]
  );

  const recordModuleVisit = useCallback((mod: AppModule) => {
    setRecentModulesState((prev) => {
      const next = [mod, ...prev.filter((m) => m !== mod)].slice(0, 5);
      try {
        window.localStorage.setItem(RECENT_MODULES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const triggerQuickCreate = useCallback((kind: QuickCreateKind) => {
    setQuickCreateIntent({ kind, nonce: Date.now() });
  }, []);

  const clearQuickCreate = useCallback(() => {
    setQuickCreateIntent(null);
  }, []);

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
        theme,
        setTheme,
        toggleTheme,
        density,
        setDensity,
        toggleDensity,
        sidebarCollapsed,
        setSidebarCollapsed,
        toggleSidebarCollapsed,
        moduleTabs,
        getModuleTab,
        setModuleTab,
        recentModules,
        recordModuleVisit,
        quickCreateIntent,
        triggerQuickCreate,
        clearQuickCreate,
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
