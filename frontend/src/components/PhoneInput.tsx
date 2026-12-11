import { ChangeEvent, forwardRef, InputHTMLAttributes } from "react";

/** Keeps only the digits of a typed or pasted phone number (drops +91 / 0 in front, spaces, dashes, letters). */
export function digitsOnly(value: string, max = 10): string {
  let d = (value || "").replace(/\D/g, "");
  if (max === 10) {
    if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
    else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  }
  return d.slice(0, max);
}

/**
 * Phone number box that accepts only digits.  Works with react-hook-form's register() and as a normal controlled input.
 * Letters and symbols can not be typed or pasted.
 */
export const PhoneInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { digits?: number }>(
  function PhoneInput({ digits = 10, onChange, className = "input", ...rest }, ref) {
    function change(e: ChangeEvent<HTMLInputElement>) {
      const clean = digitsOnly(e.target.value, digits);
      if (clean !== e.target.value) e.target.value = clean;
      onChange?.(e);
    }
    return (
      <input
        ref={ref}
        type="tel"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="tel-national"
        className={className}
        onChange={change}
        {...rest}
      />
    );
  },
);

PhoneInput.displayName = "PhoneInput";
