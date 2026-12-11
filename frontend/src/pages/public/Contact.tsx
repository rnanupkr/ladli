import { MapPin, MessageCircle, Phone } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "../../components/ui";
import { Field } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";

export default function Contact() {
  const { settings } = useConfig();
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const digits = (settings.whatsapp_number || "").replace(/\D/g, "");
  const wa = digits ? `91${digits.slice(-10)}` : "";
  function send(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setErr("Please enter your name");
    if (msg.trim().length < 5) return setErr("Please write your message");
    setErr("");
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${settings.business_name}, I am ${name.trim()}. ${msg.trim()}`)}`, "_blank", "noopener");
  }
  return (
    <div className="mx-auto max-w-4xl px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="Contact us" subtitle="We usually reply within a few minutes during business hours." />
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card space-y-4 p-4 sm:p-6">
          <p className="flex items-start gap-3"><MapPin className="mt-0.5 text-brand-600" size={20} /><span>{settings.business_address}</span></p>
          {settings.contact_number ? <p className="flex items-center gap-3"><Phone className="text-brand-600" size={20} /><a className="inline-flex min-h-[44px] items-center font-semibold text-brand-700" href={`tel:${settings.contact_number}`}>{settings.contact_number}</a></p> : <p className="text-sm text-slate-500">Phone number not published yet.</p>}
          {wa && <a className="btn-aqua w-full sm:w-auto" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Chat on WhatsApp</a>}
        </div>
        <form onSubmit={send} className="card space-y-4 p-4 sm:p-6" noValidate>
          <h2 className="font-semibold">Send us a message on WhatsApp</h2>
          <Field label="Your name" required><input className="input" value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Message" required><textarea rows={4} className="input" value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
          {err && <p className="text-sm font-medium text-rose-600" role="alert">{err}</p>}
          {wa ? <button className="btn-primary w-full" type="submit"><MessageCircle size={16} /> Open WhatsApp</button> : <p className="text-sm text-slate-500">WhatsApp messaging is not configured yet. Please call us.</p>}
        </form>
      </div>
    </div>
  );
}
