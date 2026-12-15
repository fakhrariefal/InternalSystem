import React, { createContext, useContext, useState } from 'react';

interface UiPreferencesContextType {
  moduleTabs: Record<string, string>;
  setModuleTab: (module: string, tab: string) => void;
  getModuleTab: (module: string, defaultTab: string) => string;
}

const UiPreferencesContext = createContext<UiPreferencesContextType>({
  moduleTabs: {},
  setModuleTab: () => {},
  getModuleTab: (_, def) => def,
});

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [moduleTabs, setModuleTabs] = useState<Record<string, string>>({});
  const setModuleTab = (mod: string, tab: string) => setModuleTabs((p) => ({ ...p, [mod]: tab }));
  const getModuleTab = (mod: string, def: string) => moduleTabs[mod] || def;
  return React.createElement(
    UiPreferencesContext.Provider,
    { value: { moduleTabs, setModuleTab, getModuleTab } },
    children
  );
}

export function useUiPreferences() {
  return useContext(UiPreferencesContext);
}
