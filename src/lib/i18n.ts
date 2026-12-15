import React, { createContext, useContext, useState } from 'react';

type Lang = 'id' | 'en';

interface I18nContextType {
  lang: Lang;
  setLang: (lang: Lang) => void;
  tr: (id: string, en: string) => string;
}

const I18nContext = createContext<I18nContextType>({
  lang: 'id',
  setLang: () => {},
  tr: (id) => id,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>('id');
  const tr = (id: string, en: string) => (lang === 'id' ? id : en);
  return React.createElement(
    I18nContext.Provider,
    { value: { lang, setLang, tr } },
    children
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
