import { MapPin, MessageCircle, Phone } from "lucide-react";
import { useState } from "react";
import { Field, PageHeader } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useT } from "../../i18n";

export default function Contact() {
  const { t } = useT();
  const { settings } = useConfig();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const digits = (settings.whatsapp_number || "").replace(/\D/g, "");
  const wa = digits ? `91${digits.slice(-10)}` : "";
  function send(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setErr("Please write your name");
    if (msg.trim().length < 5) return setErr("Please write your message");
    setErr("");
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(`${t("Hello")} ${settings.business_name}, ${t("I am {name}.", { name: name.trim() })} ${msg.trim()}`)}`, "_blank", "noopener");
  }
  return (
    <div className="mx-auto max-w-4xl px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="Call or message us" />
      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
        <div className="card space-y-3 p-4 sm:p-6">
          {settings.contact_number
            ? <a className="btn-primary btn-lg w-full" href={`tel:${settings.contact_number}`}><Phone size={22} /> {t("Call")} {settings.contact_number}</a>
            : <p className="text-base text-slate-500">{t("Phone number is not added yet.")}</p>}
          {wa && <a className="btn-lg flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer"><MessageCircle size={22} /> {t("Talk on WhatsApp")}</a>}
          {settings.business_address && <p className="flex items-start gap-3 pt-2 text-base"><MapPin className="mt-0.5 shrink-0 text-brand-600" size={22} /><span data-raw>{settings.business_address}</span></p>}
        </div>
        {wa && (
          <form onSubmit={send} className="card space-y-4 p-4 sm:p-6" noValidate>
            <h2 className="text-lg font-bold">{t("Write a message on WhatsApp")}</h2>
            <Field label="Your name" required><input className="input" value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Message" required><textarea rows={4} className="input" value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
            {err && <p className="text-sm font-medium text-rose-600" role="alert">{t(err)}</p>}
            <button className="btn-primary btn-lg w-full" type="submit"><MessageCircle size={20} /> {t("Open WhatsApp")}</button>
          </form>
        )}
      </div>
    </div>
  );
}
