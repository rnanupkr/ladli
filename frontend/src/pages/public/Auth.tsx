import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Logo } from "../../components/Logo";
import { ErrorBox, Field } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { homeFor } from "../../routes/guards";
import { parseError, post } from "../../services/api";
import { customerLoginSchema, customerRegisterPasswordSchema, otpVerifySchema, registerSchema, staffLoginSchema, otpRequestSchema } from "../../utils/schemas";

function safeNext(next: string | null, fallback: string) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

/** Customer login / registration. Uses a password while no SMS service exists, otherwise a mobile OTP. */
export function CustomerAuth({ mode }: { mode: "login" | "register" }) {
  const { settings, ready } = useConfig();
  if (!ready) return <div className="mx-auto max-w-md px-3 py-5 sm:px-4 sm:py-10 text-center text-slate-500">Loading...</div>;
  return settings.customer_login === "password" ? <CustomerPasswordAuth mode={mode} /> : <CustomerOtpAuth mode={mode} />;
}

function CustomerPasswordAuth({ mode }: { mode: "login" | "register" }) {
  const { settings } = useConfig();
  const minLen = settings.customer_password_min_length ?? 8;
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"), "/account");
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
        <h1 className="text-center text-xl font-bold">{mode === "login" ? "Customer login" : "Create your account"}</h1>
        <p className="mb-5 text-center text-sm text-slate-500">{mode === "login" ? "Log in with your mobile number or username, and your password." : "Registration is optional. You can always order as a guest."}</p>
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
          {mode === "register" && (
            <Field label="Full name" required error={(errors as any).name?.message}>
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
                <input className="input" type="tel" inputMode="numeric" autoComplete="tel-national" enterKeyHint="next" {...register("mobile")} />
              </Field>
              <Field label="Username (optional)" hint="Lets you log in with a name instead of your mobile number" error={(errors as any).username?.message}>
                <input className="input" autoComplete="off" autoCapitalize="none" {...register("username")} />
              </Field>
              <Field label="Email (optional)" error={(errors as any).email?.message}>
                <input className="input" type="email" autoComplete="email" {...register("email")} />
              </Field>
            </>
          )}
          <Field label="Password" required hint={mode === "register" ? `At least ${minLen} character${minLen === 1 ? "" : "s"}` : undefined} error={(errors as any).password?.message}>
            <input type="password" className="input" autoComplete={mode === "login" ? "current-password" : "new-password"} {...register("password")} />
          </Field>
          {mode === "register" && (
            <Field label="Confirm password" required error={(errors as any).confirm?.message}>
              <input type="password" className="input" autoComplete="new-password" {...register("confirm")} />
            </Field>
          )}
          <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? "Please wait..." : mode === "login" ? "Log in" : "Create account"}</button>
        </form>
        {mode === "login" && <p className="mt-3 text-center text-xs text-slate-500">Forgot your password? Please contact us and we will help.</p>}
        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "login" ? <>New here? <Link className="font-semibold text-brand-700" to="/register">Create an account</Link></> : <>Already registered? <Link className="font-semibold text-brand-700" to="/login">Log in</Link></>}
        </p>
        {mode === "login" && (
          <p className="mt-3 text-center text-xs text-slate-500">Administrator or delivery employee? <Link className="font-semibold text-brand-700" to="/staff">Staff login</Link></p>
        )}
      </div>
    </div>
  );
}

function CustomerOtpAuth({ mode }: { mode: "login" | "register" }) {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"), "/account");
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
        <h1 className="text-center text-xl font-bold">{mode === "login" ? "Customer login" : "Create your account"}</h1>
        <p className="mb-5 text-center text-sm text-slate-500">{mode === "login" ? "Log in with your mobile number - no password needed." : "Registration is optional. You can always order as a guest."}</p>
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        {stage === "details" ? (
          <form onSubmit={detailsForm.handleSubmit(sendOtp)} className="space-y-4" noValidate>
            {mode === "register" && (
              <Field label="Full name" required error={(detailsForm.formState.errors as any).name?.message}>
                <input className="input" autoComplete="name" {...detailsForm.register("name")} />
              </Field>
            )}
            <Field label="Mobile number" required error={(detailsForm.formState.errors as any).mobile?.message}>
              <input className="input" type="tel" inputMode="numeric" autoComplete="tel-national" enterKeyHint="next" {...detailsForm.register("mobile")} />
            </Field>
            {mode === "register" && (
              <Field label="Email (optional)" error={(detailsForm.formState.errors as any).email?.message}>
                <input className="input" type="email" autoComplete="email" {...detailsForm.register("email")} />
              </Field>
            )}
            <button className="btn-primary w-full" disabled={detailsForm.formState.isSubmitting}>{detailsForm.formState.isSubmitting ? "Sending..." : "Send OTP"}</button>
          </form>
        ) : (
          <form onSubmit={otpForm.handleSubmit(verify)} className="space-y-4" noValidate>
            <p className="text-sm text-slate-600">Enter the 6-digit OTP sent to <b>{mobile}</b>.</p>
            {info?.dev_otp && (
              <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-bold">DEVELOPMENT MODE</p>
                <p>{info.dev_notice}</p>
                <p className="mt-1">OTP: <b className="font-mono text-base">{info.dev_otp}</b> <button type="button" className="ml-2 underline" onClick={() => otpForm.setValue("otp", info.dev_otp)}>fill</button></p>
              </div>
            )}
            <Field label="OTP" required error={(otpForm.formState.errors as any).otp?.message}>
              <input className="input text-center text-lg tracking-[0.5em]" inputMode="numeric" maxLength={6} autoComplete="one-time-code" {...otpForm.register("otp")} />
            </Field>
            <button className="btn-primary w-full" disabled={otpForm.formState.isSubmitting}>{otpForm.formState.isSubmitting ? "Verifying..." : mode === "login" ? "Log in" : "Verify and register"}</button>
            <button type="button" className="btn-ghost w-full" onClick={() => { setStage("details"); setError(null); }}>Change number</button>
          </form>
        )}
        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "login" ? <>New here? <Link className="font-semibold text-brand-700" to="/register">Create an account</Link></> : <>Already registered? <Link className="font-semibold text-brand-700" to="/login">Log in</Link></>}
        </p>
        {mode === "login" && (
          <p className="mt-3 text-center text-xs text-slate-500">Administrator or delivery employee? <Link className="font-semibold text-brand-700" to="/staff">Staff login</Link></p>
        )}
      </div>
    </div>
  );
}

/** Admin / delivery employee login (password). */
export function StaffLogin() {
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
    <div className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-br from-brand-700 to-aqua-600 px-4">
      <div className="card w-full max-w-sm p-4 sm:p-6">
        <div className="mb-5 flex justify-center"><Logo /></div>
        <h1 className="text-center text-xl font-bold">Staff login</h1>
        <p className="mb-5 text-center text-sm text-slate-500">Administrators and delivery employees - one password, several ways to sign in</p>
        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
          <Field label="Mobile, username, email or employee code" required error={(errors as any).identifier?.message}>
            <input className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...register("identifier")} />
          </Field>
          <Field label="Password" required error={(errors as any).password?.message}>
            <input type="password" className="input" autoComplete="current-password" enterKeyHint="go" {...register("password")} />
          </Field>
          <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? "Signing in..." : "Sign in"}</button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-500">Customer? <Link to="/login" className="font-semibold text-brand-700">Customer login</Link> &middot; <Link to="/" className="hover:text-brand-700">Back to website</Link></p>
      </div>
    </div>
  );
}
