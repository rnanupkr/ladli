import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Logo } from "../../components/Logo";
import { PasswordInput } from "../../components/PasswordInput";
import { PhoneInput } from "../../components/PhoneInput";
import { ErrorBox, Field } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { useT } from "../../i18n";
import { homeFor } from "../../routes/guards";
import { parseError, post } from "../../services/api";
import { scrollToFirstError } from "../../utils/scroll";
import { customerLoginSchema, customerRegisterPasswordSchema, otpVerifySchema, registerSchema, staffLoginSchema, otpRequestSchema } from "../../utils/schemas";

function safeNext(next: string | null, fallback: string) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

/** Customer login / registration. Uses a password while no SMS service exists, otherwise a mobile OTP. */
export function CustomerAuth({ mode }: { mode: "login" | "register" }) {
  const { t } = useT();
  const { settings, ready } = useConfig();
  if (!ready) return <div className="mx-auto max-w-md px-3 py-5 sm:px-4 sm:py-10 text-center text-slate-500">{t("Loading...")}</div>;
  return settings.customer_login === "password" ? <CustomerPasswordAuth mode={mode} /> : <CustomerOtpAuth mode={mode} />;
}

function CustomerPasswordAuth({ mode }: { mode: "login" | "register" }) {
  const { t } = useT();
  const { settings } = useConfig();
  const minLen = settings.customer_password_min_length ?? 8;
  const [params] = useSearchParams();
  const from = (useLocation().state as any)?.from;
  const next = safeNext(params.get("next") || from || null, "/account");
  const { user, completeSession } = useAuth();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({
    resolver: zodResolver(mode === "register" ? customerRegisterPasswordSchema(minLen) : customerLoginSchema) as any,
  });
  if (user) return <Navigate to={user.role === "customer" ? next : homeFor(user.role)} replace />;

  async function submit(v: any) {
    setError(null);
    try {
      const body = mode === "register"
        ? { name: v.name, mobile: v.mobile, username: v.username || null, email: v.email || null, password: v.password }
        : { identifier: v.identifier, password: v.password };
      const { data } = await post(mode === "register" ? "/auth/customer/register" : "/auth/customer/login", body);
      completeSession(data);
      nav(next, { replace: true });
    } catch (e) {
      setError(parseError(e).message);
    }
  }

  return (
    <div className="mx-auto max-w-md px-3 py-5 sm:px-4 sm:py-10">
      <div className="card p-4 sm:p-6">
        <div className="mb-5 flex justify-center"><Logo /></div>
        <h1 className="text-center text-2xl font-bold">{mode === "login" ? t("Log in") : t("Make your account")}</h1>
        <p className="mb-5 text-center text-base text-slate-600">{mode === "login" ? t("Write your mobile number and password.") : t("Not needed for ordering water. It helps you see your orders and get daily water.")}</p>
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        <form onSubmit={handleSubmit(submit, scrollToFirstError)} className="space-y-4" noValidate>
          {mode === "register" && (
            <Field label="Your name" required error={(errors as any).name?.message}>
              <input className="input" autoComplete="name" enterKeyHint="next" {...register("name")} />
            </Field>
          )}
          {mode === "login" ? (
            <Field label="Mobile number or username" required error={(errors as any).identifier?.message}>
              <input className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...register("identifier")} />
            </Field>
          ) : (
            <>
              <Field label="Mobile number" required error={(errors as any).mobile?.message}>
                <PhoneInput enterKeyHint="next" {...register("mobile")} />
              </Field>
              <details className="rounded-xl border border-slate-200 px-3 py-1" open={!!((errors as any).username || (errors as any).email)}>
                <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-brand-700">{t("More (optional)")}</summary>
                <div className="space-y-4 pb-3 pt-1">
                  <Field label="Username (optional)" hint="You can log in with this name instead of the mobile number" error={(errors as any).username?.message}>
                    <input className="input" autoComplete="off" autoCapitalize="none" {...register("username")} />
                  </Field>
                  <Field label="Email (optional)" error={(errors as any).email?.message}>
                    <input className="input" type="email" autoComplete="email" {...register("email")} />
                  </Field>
                </div>
              </details>
            </>
          )}
          <Field label="Password" required hint={mode === "register" ? t("At least {n} characters", { n: minLen }) : undefined} error={(errors as any).password?.message}>
            <PasswordInput autoComplete={mode === "login" ? "current-password" : "new-password"} enterKeyHint={mode === "login" ? "go" : "next"} {...register("password")} />
          </Field>
          {mode === "register" && (
            <Field label="Confirm password (write again)" required error={(errors as any).confirm?.message}>
              <PasswordInput autoComplete="new-password" enterKeyHint="go" {...register("confirm")} />
            </Field>
          )}
          <button className="btn-primary btn-lg w-full" disabled={isSubmitting}>{isSubmitting ? t("Please wait...") : mode === "login" ? t("Log in") : t("Create account")}</button>
        </form>
        {mode === "login" && <p className="mt-3 text-center text-sm text-slate-500">{t("Forgot password? Call us, we will help.")}</p>}
        <AuthLinks mode={mode} />
      </div>
    </div>
  );
}

function AuthLinks({ mode }: { mode: "login" | "register" }) {
  const { t } = useT();
  return (
    <div className="mt-5 space-y-3 text-center">
      {mode === "login"
        ? <Link className="btn-secondary w-full" to="/register">{t("New here? Make account")}</Link>
        : <Link className="btn-secondary w-full" to="/login">{t("Already have an account? Log in")}</Link>}
      {mode === "login" && <p className="text-sm text-slate-500">{t("Owner or delivery staff?")} <Link className="font-semibold text-brand-700" to="/staff">{t("Staff login")}</Link></p>}
    </div>
  );
}

function CustomerOtpAuth({ mode }: { mode: "login" | "register" }) {
  const { t } = useT();
  const [params] = useSearchParams();
  const from = (useLocation().state as any)?.from;
  const next = safeNext(params.get("next") || from || null, "/account");
  const { user, completeSession } = useAuth();
  const nav = useNavigate();
  const [stage, setStage] = useState<"details" | "otp">("details");
  const [info, setInfo] = useState<any>(null);
  const [mobile, setMobile] = useState("");
  const [profile, setProfile] = useState<{ name?: string; email?: string }>({});
  const [error, setError] = useState<string | null>(null);

  const detailsForm = useForm<any>({ resolver: zodResolver(mode === "register" ? registerSchema : otpRequestSchema) as any });
  const otpForm = useForm<any>({ resolver: zodResolver(otpVerifySchema) as any });

  if (user) return <Navigate to={user.role === "customer" ? next : homeFor(user.role)} replace />;

  async function sendOtp(v: any) {
    setError(null);
    try {
      const { data } = await post("/auth/customer/otp/request", { mobile: v.mobile, purpose: mode });
      setMobile(v.mobile);
      setProfile({ name: v.name, email: v.email || undefined });
      setInfo(data);
      setStage("otp");
    } catch (e) {
      setError(parseError(e).message);
    }
  }
  async function verify(v: any) {
    setError(null);
    try {
      const { data } = await post("/auth/customer/otp/verify", { mobile, otp: v.otp, purpose: mode, ...(mode === "register" ? { name: profile.name, email: profile.email || null } : {}) });
      completeSession(data);
      nav(next, { replace: true });
    } catch (e) {
      setError(parseError(e).message);
    }
  }

  return (
    <div className="mx-auto max-w-md px-3 py-5 sm:px-4 sm:py-10">
      <div className="card p-4 sm:p-6">
        <div className="mb-5 flex justify-center"><Logo /></div>
        <h1 className="text-center text-2xl font-bold">{mode === "login" ? t("Log in") : t("Make your account")}</h1>
        <p className="mb-5 text-center text-base text-slate-600">{mode === "login" ? t("Write your mobile number. We will send a code by SMS.") : t("Not needed for ordering water. It helps you see your orders and get daily water.")}</p>
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        {stage === "details" ? (
          <form onSubmit={detailsForm.handleSubmit(sendOtp, scrollToFirstError)} className="space-y-4" noValidate>
            {mode === "register" && (
              <Field label="Your name" required error={(detailsForm.formState.errors as any).name?.message}>
                <input className="input" autoComplete="name" {...detailsForm.register("name")} />
              </Field>
            )}
            <Field label="Mobile number" required error={(detailsForm.formState.errors as any).mobile?.message}>
              <PhoneInput enterKeyHint="next" {...detailsForm.register("mobile")} />
            </Field>
            {mode === "register" && (
              <Field label="Email (optional)" error={(detailsForm.formState.errors as any).email?.message}>
                <input className="input" type="email" autoComplete="email" {...detailsForm.register("email")} />
              </Field>
            )}
            <button className="btn-primary btn-lg w-full" disabled={detailsForm.formState.isSubmitting}>{detailsForm.formState.isSubmitting ? t("Please wait...") : t("Send OTP")}</button>
          </form>
        ) : (
          <form onSubmit={otpForm.handleSubmit(verify, scrollToFirstError)} className="space-y-4" noValidate>
            <p className="text-base text-slate-600">{t("Write the 6-digit code sent to {mobile}.", { mobile })}</p>
            {info?.dev_otp && (
              <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-bold">DEVELOPMENT MODE</p>
                <p>{info.dev_notice}</p>
                <p className="mt-1">OTP: <b className="font-mono text-base">{info.dev_otp}</b> <button type="button" className="ml-2 underline" onClick={() => otpForm.setValue("otp", info.dev_otp)}>{t("fill")}</button></p>
              </div>
            )}
            <Field label="OTP" required error={(otpForm.formState.errors as any).otp?.message}>
              <input className="input text-center text-lg tracking-[0.5em]" inputMode="numeric" maxLength={6} autoComplete="one-time-code" {...otpForm.register("otp")} />
            </Field>
            <button className="btn-primary btn-lg w-full" disabled={otpForm.formState.isSubmitting}>{otpForm.formState.isSubmitting ? t("Please wait...") : mode === "login" ? t("Log in") : t("Create account")}</button>
            <button type="button" className="btn-ghost w-full" onClick={() => { setStage("details"); setError(null); }}>{t("Change number")}</button>
          </form>
        )}
        <AuthLinks mode={mode} />
      </div>
    </div>
  );
}

/** Admin / delivery employee login (password). */
export function StaffLogin() {
  const { t } = useT();
  const { user, loginStaff } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(staffLoginSchema) as any });
  if (user && user.role !== "customer") return <Navigate to={homeFor(user.role)} replace />;
  async function submit(v: any) {
    setError(null);
    try {
      const u = await loginStaff(v.identifier, v.password);
      const from = (loc.state as any)?.from;
      nav(from && from.startsWith(`/${u.role}`) ? from : homeFor(u.role), { replace: true });
    } catch (e) {
      setError(parseError(e).message);
    }
  }
  return (
    <div className="flex min-h-[80dvh] items-center justify-center py-6 bg-gradient-to-br from-brand-700 to-aqua-600 px-4">
      <div className="card w-full max-w-sm p-4 sm:p-6">
        <div className="mb-5 flex justify-center"><Logo /></div>
        <h1 className="text-center text-2xl font-bold">{t("Staff login")}</h1>
        <p className="mb-5 text-center text-base text-slate-600">{t("For the owner and delivery staff")}</p>
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        <form onSubmit={handleSubmit(submit, scrollToFirstError)} className="space-y-4" noValidate>
          <Field label="Login ID or mobile number" hint="Username or email also works" required error={(errors as any).identifier?.message}>
            <input className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...register("identifier")} />
          </Field>
          <Field label="Password" required error={(errors as any).password?.message}>
            <PasswordInput autoComplete="current-password" enterKeyHint="go" {...register("password")} />
          </Field>
          <button className="btn-primary btn-lg w-full" disabled={isSubmitting}>{isSubmitting ? t("Please wait...") : t("Log in")}</button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-500">{t("Customer?")} <Link to="/login" className="font-semibold text-brand-700">{t("Customer login")}</Link> &middot; <Link to="/" className="hover:text-brand-700">{t("Back to home")}</Link></p>
      </div>
    </div>
  );
}
