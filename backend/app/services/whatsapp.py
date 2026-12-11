"""WhatsApp alerts to the owner through the Meta WhatsApp Cloud API (no SDK, no extra package).

Every alert for the administrator goes through ``core.notify_admins``; this module forwards the important ones
to WhatsApp as well.  Sending never slows down or breaks the request that caused the alert: it runs in a
small background thread, every failure is only logged, and nothing is sent unless it is configured.

Meta only lets a business start a conversation with an approved *template*.  Create a template with ONE
variable in the body, for example  ``Laadli alert: {{1}}``  and put its name in WHATSAPP_TEMPLATE_NAME.
Without a template name plain text is sent, which WhatsApp delivers only within 24 hours after the owner
last wrote to the business number.
"""
import json
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

from flask import current_app, has_app_context

# alert kind -> where the owner should look
SENT_KINDS = {
    "NEW_ORDER": "/admin/approvals",
    "PAYMENT_SUBMITTED": "/admin/payments",
    "CANCELLATION_REQUEST": "/admin/orders",
    "NEW_SUBSCRIPTION": "/admin/approvals",
    "SUBSCRIPTION_CANCELLATION_REQUEST": "/admin/subscriptions",
    "DELIVERY_CANCELLATION_REQUEST": "/admin/today",
}
MAX_TEXT = 900


def _digits(number):
    d = re.sub(r"\D", "", str(number or ""))
    if len(d) == 10:
        d = "91" + d
    return d if 11 <= len(d) <= 15 else ""


def recipients(cfg):
    return [d for d in (_digits(n) for n in str(cfg.get("WHATSAPP_ADMIN_NUMBERS", "")).split(",")) if d]


def enabled(cfg):
    return (cfg.get("WHATSAPP_PROVIDER") == "meta" and bool(cfg.get("WHATSAPP_PHONE_NUMBER_ID"))
            and bool(cfg.get("WHATSAPP_ACCESS_TOKEN")) and bool(recipients(cfg)))


def build_text(title, message, kind, base_url=""):
    text = f"{title}: {message}"
    path = SENT_KINDS.get(kind)
    if path and base_url:
        text += f" - {base_url.rstrip('/')}{path}"
    # templates do not accept new lines, tabs or long runs of spaces
    return re.sub(r"\s+", " ", text).strip()[:MAX_TEXT]


def build_payload(to, text, template=None, lang="en"):
    if template:
        return {"messaging_product": "whatsapp", "to": to, "type": "template",
                "template": {"name": template, "language": {"code": lang},
                             "components": [{"type": "body", "parameters": [{"type": "text", "text": text}]}]}}
    return {"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": text, "preview_url": False}}


def _post(url, token, payload):
    """Returns (ok, detail).  Never raises."""
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            resp.read()
        return True, "sent"
    except urllib.error.HTTPError as exc:
        try:
            detail = json.loads(exc.read().decode() or "{}").get("error", {}).get("message", "")
        except Exception:  # noqa: BLE001
            detail = ""
        return False, f"HTTP {exc.code} {detail}".strip()
    except Exception as exc:  # noqa: BLE001 - network problems must never reach the caller
        return False, f"{type(exc).__name__}: {exc}"


def deliver(cfg, text, log=None):
    """Send ``text`` to every owner number.  Returns a list of (number, ok, detail)."""
    url = f"https://graph.facebook.com/{cfg.get('WHATSAPP_API_VERSION', 'v21.0')}/{cfg['WHATSAPP_PHONE_NUMBER_ID']}/messages"
    results = []
    for to in recipients(cfg):
        payload = build_payload(to, text, cfg.get("WHATSAPP_TEMPLATE_NAME") or None, cfg.get("WHATSAPP_TEMPLATE_LANG", "en"))
        ok, detail = _post(url, cfg["WHATSAPP_ACCESS_TOKEN"], payload)
        results.append((to, ok, detail))
        if log and not ok:
            log.warning("WhatsApp alert to ...%s failed: %s", to[-4:], detail)
    return results


def _spawn(fn):
    threading.Thread(target=fn, daemon=True).start()


def send_admin_alert(title, message, kind):
    """Called for every administrator alert.  Does nothing unless the alert is important and WhatsApp is set up."""
    try:
        if kind not in SENT_KINDS or not has_app_context():
            return
        cfg = dict(current_app.config)
        if not enabled(cfg):
            return
        text = build_text(title, message, kind, cfg.get("PUBLIC_BASE_URL", ""))
        log = current_app.logger
        _spawn(lambda: deliver(cfg, text, log))
    except Exception:  # noqa: BLE001 - an alert problem must never break an order or a payment
        current_app.logger.exception("WhatsApp alert could not be started")
