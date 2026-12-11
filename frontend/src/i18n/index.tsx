import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { hi, hiPatterns } from "./hi";

/**
 * Two languages: Hindi (default - most users are villagers) and English.
 * The English text itself is the key:  t("Place order")  ->  "पानी मंगवाएँ".  Missing keys fall back to English.
 * Placeholders:  t("{n} cans", { n: 3 }).
 * Messages coming from the server are translated the same way (exact text, or a pattern in hiPatterns).
 */
export type Lang = "hi" | "en";
const STORAGE_KEY = "le_lang";
type Vars = Record<string, string | number | null | undefined>;

function initialLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "hi" || v === "en") return v;
  } catch { /* private mode */ }
  return "hi";
}

let current: Lang = initialLang();
export const currentLang = () => current;

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : s);

export function translate(text: string, vars?: Vars, lang: Lang = current): string {
  if (typeof text !== "string" || !text) return text;
  if (lang === "en") return fill(text, vars);
  const exact = hi[text] ?? hi[text.trim()];
  if (exact !== undefined) return fill(exact, vars);
  for (const [re, out] of hiPatterns) {
    const m = text.match(re);
    if (m) return fill(out.replace(/\$(\d)/g, (_, i) => translate(m[Number(i)] ?? "", undefined, lang)), vars);
  }
  if (import.meta.env.DEV && /[A-Za-z]{3}/.test(text) && !/[\u0900-\u097F]/.test(text)) {
    const w = window as any;
    (w.__missingHi ||= new Set()).add(text);
  }
  return fill(text, vars);
}

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (text: string, vars?: Vars) => string };
const LangContext = createContext<Ctx>({ lang: current, setLang: () => {}, t: (s, v) => translate(s, v) });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  const setLang = useCallback((l: Lang) => {
    current = l;
    try { localStorage.setItem(STORAGE_KEY, l); } catch { /* ignore */ }
    setLangState(l);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const value = useMemo<Ctx>(() => ({ lang, setLang, t: (s, v) => translate(s, v, lang) }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useT = () => useContext(LangContext);
