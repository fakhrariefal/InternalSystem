import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { GlobalSearchEntityType } from '../models/erpUpgrades';
import type { QuickCreateKind } from '../models/navigationModel';
import type { AppModule } from '../models/types';

export type TableDensity = 'comfortable' | 'compact';
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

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
  density: TableDensity;
  setDensity: (d: TableDensity) => void;
  toggleDensity: () => void;
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setThemePreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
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

const DENSITY_STORAGE_KEY = 'dqh_table_density_v1';
const THEME_STORAGE_KEY = 'dqh_theme_pref_v1';
const SIDEBAR_STORAGE_KEY = 'dqh_sidebar_collapsed_v1';
const MODULE_TABS_STORAGE_KEY = 'dqh_module_tabs_v1';
const RECENT_MODULES_STORAGE_KEY = 'dqh_recent_modules_v1';

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [density, setDensityState] = useState<TableDensity>(() => {
    try {
      const saved = window.localStorage.getItem(DENSITY_STORAGE_KEY);
      return saved === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });

  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') {
        return saved;
      }
      return 'system';
    } catch {
      return 'system';
    }
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(readSystemPrefersDark);

  const resolvedTheme: ResolvedTheme =
    themePreference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : themePreference;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    setSystemPrefersDark(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
  }, [resolvedTheme]);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemePreference(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setThemePreference]);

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
        density,
        setDensity,
        toggleDensity,
        themePreference,
        resolvedTheme,
        setThemePreference,
        toggleTheme,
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
