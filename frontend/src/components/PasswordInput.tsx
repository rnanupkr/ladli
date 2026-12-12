import { Eye, EyeOff } from "lucide-react";
import { forwardRef, InputHTMLAttributes, useState } from "react";
import { useT } from "../i18n";

/**
 * Password box with a clearly worded "Show" button. People who rarely type on a phone make mistakes
 * they cannot see behind dots; seeing the letters once avoids a failed login or a mismatching password.
 */
export const PasswordInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function PasswordInput({ className = "input", ...rest }, ref) {
    const { t } = useT();
    const [shown, setShown] = useState(false);
    return (
      <div className="relative">
        <input ref={ref} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${className} pr-24`} {...rest} />
        <button type="button" onClick={() => setShown((v) => !v)} aria-pressed={shown}
          className="absolute inset-y-0 right-1 my-auto inline-flex h-10 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-brand-700 active:bg-slate-100">
          {shown ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />} {shown ? t("Hide") : t("Show")}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";
