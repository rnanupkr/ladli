"""WhatsApp alerts to the owner."""
from app.services import whatsapp

from .conftest import order_payload

CFG = {"WHATSAPP_PROVIDER": "meta", "WHATSAPP_PHONE_NUMBER_ID": "1234567890", "WHATSAPP_ACCESS_TOKEN": "tok-secret",
       "WHATSAPP_ADMIN_NUMBERS": "98258 78913, +91 99999 11111", "WHATSAPP_TEMPLATE_NAME": "laadli_alert",
       "WHATSAPP_TEMPLATE_LANG": "en", "WHATSAPP_API_VERSION": "v21.0"}


def capture(monkeypatch, app, **cfg):
    sent = []
    monkeypatch.setattr(whatsapp, "_spawn", lambda fn: fn())
    monkeypatch.setattr(whatsapp, "_post", lambda url, token, payload: (sent.append((url, token, payload)) or (True, "sent")))
    app.config.update({**CFG, **cfg})
    return sent


def test_numbers_and_switch(app):
    assert whatsapp.recipients(CFG) == ["919825878913", "919999911111"]
    assert whatsapp.enabled(CFG)
    assert not whatsapp.enabled({**CFG, "WHATSAPP_PROVIDER": "none"})
    assert not whatsapp.enabled({**CFG, "WHATSAPP_ACCESS_TOKEN": ""})
    assert not whatsapp.enabled({**CFG, "WHATSAPP_ADMIN_NUMBERS": "abc"})


def test_new_order_goes_to_both_numbers_as_template(client, seed, app, monkeypatch):
    sent = capture(monkeypatch, app)
    assert client.post("/api/public/orders", json=order_payload(seed["products"], qty=(2, 0, 0))).status_code == 201
    assert len(sent) == 2
    url, token, payload = sent[0]
    assert url == "https://graph.facebook.com/v21.0/1234567890/messages" and token == "tok-secret"
    assert payload["type"] == "template" and payload["to"] == "919825878913" and payload["template"]["name"] == "laadli_alert"
    text = payload["template"]["components"][0]["parameters"][0]["text"]
    assert text.startswith("New order received: LE-") and "2 cans" in text and "/admin/approvals" in text
    assert "\n" not in text and "  " not in text


def test_plain_text_without_a_template(client, seed, app, monkeypatch):
    sent = capture(monkeypatch, app, WHATSAPP_TEMPLATE_NAME="")
    client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0)))
    assert sent[0][2]["type"] == "text" and "New order received" in sent[0][2]["text"]["body"]


def test_nothing_is_sent_when_switched_off_or_for_other_alerts(client, seed, app, monkeypatch):
    sent = capture(monkeypatch, app, WHATSAPP_PROVIDER="none")
    assert client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0))).status_code == 201
    assert sent == []
    app.config["WHATSAPP_PROVIDER"] = "meta"
    from app.services.core import notify_admins
    with app.app_context():
        notify_admins("Delivery rejected", "x", kind="DELIVERY_REJECTED")
    assert sent == []


def test_a_failing_whatsapp_never_breaks_the_order(client, seed, app, monkeypatch):
    monkeypatch.setattr(whatsapp, "_spawn", lambda fn: fn())
    monkeypatch.setattr(whatsapp, "_post", lambda *a: (False, "HTTP 401 Invalid token"))
    app.config.update(CFG)
    assert client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0))).status_code == 201
    monkeypatch.setattr(whatsapp, "_post", lambda *a: (_ for _ in ()).throw(RuntimeError("boom")))
    assert client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0))).status_code == 201


def test_payment_submitted_alert(client, seed, app, monkeypatch):
    sent = capture(monkeypatch, app)
    o = client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0))).get_json()["data"]
    sent.clear()
    r = client.post(f"/api/public/track/{o['tracking_token']}/payment", json={"transaction_ref": "UTR777888999"})
    assert r.status_code in (200, 201)
    texts = [p[2]["template"]["components"][0]["parameters"][0]["text"] for p in sent]
    assert len(texts) == 2 and texts[0].startswith("Payment submitted: ") and "/admin/payments" in texts[0]
