import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { setApiLanguage } from '../api/accounts';
import { DISH_I18N, en, ru, uz, type StringKey } from './strings';

export const LANGS = ['uz', 'ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { uz: 'Oʻzbekcha', ru: 'Русский', en: 'English' };

const DICTS: Record<Lang, Record<StringKey, string>> = { uz, ru, en };
const KEY = 'aik.lang';

type Ctx = {
  lang: Lang;
  /** False until the person picked a language on first launch. */
  chosen: boolean;
  ready: boolean;
  setLang: (l: Lang) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  /** Translates a demo-catalog label (dish name, category, level). */
  td: (label: string) => string;
};

const LangCtx = createContext<Ctx | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('uz');
  const [chosen, setChosen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((v) => {
        if (v && (LANGS as readonly string[]).includes(v)) {
          setLangState(v as Lang);
          setApiLanguage(v as Lang);
          setChosen(true);
        }
      })
      .finally(() => setReady(true));
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    setApiLanguage(l);
    setChosen(true);
    void SecureStore.setItemAsync(KEY, l);
  }, []);

  const value = useMemo<Ctx>(() => {
    const dict = DICTS[lang];
    return {
      lang,
      chosen,
      ready,
      setLang,
      t: (key, vars) => {
        let s = dict[key] ?? uz[key] ?? key;
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
        return s;
      },
      td: (label) => (lang === 'uz' ? label : (DISH_I18N[label]?.[lang] ?? label)),
    };
  }, [lang, chosen, ready, setLang]);

  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

export function useT(): Ctx {
  const v = useContext(LangCtx);
  if (!v) throw new Error('useT outside LangProvider');
  return v;
}

/** Inline trilingual text for demo screens: L('oʻzbekcha', 'русский', 'english'). */
export function useL() {
  const { lang } = useT();
  return (uz: string, ru: string, en: string) => (lang === 'ru' ? ru : lang === 'en' ? en : uz);
}
