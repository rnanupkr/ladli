import { Languages } from "lucide-react";
import { Lang, useT } from "../i18n";

/** Top-of-page language choice, shown on every screen.  Real radio buttons, large enough for a thumb. */
export default function LanguageSwitch({ dark = false }: { dark?: boolean }) {
  const { lang, setLang } = useT();
  const opt = (value: Lang, text: string) => (
    <label
      className={`flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full px-3.5 text-[15px] font-semibold transition ${
        lang === value ? (dark ? "bg-white text-brand-800" : "bg-brand-600 text-white") : dark ? "text-white/90" : "text-slate-600"
      }`}
    >
      <input type="radio" name="site-language" value={value} checked={lang === value} onChange={() => setLang(value)} className="h-4 w-4 accent-current" />
      <span lang={value}>{text}</span>
    </label>
  );
  return (
    <div className={`safe-top ${dark ? "bg-brand-900 text-white" : "border-b border-slate-200 bg-slate-50"}`}>
      <div role="radiogroup" aria-label="भाषा / Language" className="mx-auto flex max-w-6xl items-center justify-center gap-1.5 px-3 py-1">
        <Languages size={18} aria-hidden className={dark ? "text-white/70" : "text-slate-400"} />
        <span className={`mr-1 text-sm ${dark ? "text-white/80" : "text-slate-500"}`}>भाषा / Language:</span>
        {opt("hi", "हिंदी")}
        {opt("en", "English")}
      </div>
    </div>
  );
}
