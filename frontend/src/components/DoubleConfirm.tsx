import { AlertTriangle } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { useToast } from "./Toast";
import { useT } from "../i18n";
import { parseError } from "../services/api";
import { Modal } from "./ui";

/**
 * Asks twice before something that changes the past (old attendance, old leave, a salary entry).
 * Step 1 says what will change; step 2 asks once more, in red.  Nothing is sent until the second "yes".
 */
export function DoubleConfirm({ open, title, children, yesLabel = "Yes, change it", intro = "This is about a day that has already passed.", last = "Last check: this changes the old record and can change the salary. Is it correct?", check, onClose, onConfirmed }: {
  open: boolean; title: string; children?: ReactNode; yesLabel?: string; intro?: string; last?: string;
  /** Returns a message when step 1 is not filled in correctly; step 2 is then not shown. */
  check?: () => string | null;
  onClose: () => void; onConfirmed: () => Promise<void>;
}) {
  const { t } = useT();
  const toast = useToast();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!open) { setStep(1); setBusy(false); } }, [open]);
  async function go() {
    setBusy(true);
    try { await onConfirmed(); onClose(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={step === 1 ? title : "Are you really sure?"}>
      <div className="space-y-4">
        {step === 1 ? (
          <>
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-base text-amber-900"><AlertTriangle size={20} className="mt-0.5 shrink-0" />{t(intro)}</p>
            {children}
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-secondary btn-lg" onClick={onClose}>{t("No, go back")}</button>
              <button className="btn-primary btn-lg" onClick={() => { const problem = check?.(); if (problem) toast.error(problem); else setStep(2); }}>{t("Yes, continue")}</button>
            </div>
          </>
        ) : (
          <>
            <p className="rounded-xl bg-rose-50 p-3 text-base font-semibold text-rose-800">{t(last)}</p>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-secondary btn-lg" onClick={onClose} disabled={busy}>{t("No, go back")}</button>
              <button className="btn-danger btn-lg" onClick={go} disabled={busy}>{busy ? t("Please wait...") : t(yesLabel)}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
