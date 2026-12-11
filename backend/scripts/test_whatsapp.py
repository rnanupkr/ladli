"""Send one test message to the owner's WhatsApp number(s) and say what happened (never prints the token).

    docker compose run --rm -T --no-deps api python -m scripts.test_whatsapp
"""
import sys

from app import create_app
from app.services import whatsapp


def main():
    app = create_app()
    cfg = dict(app.config)
    if not whatsapp.enabled(cfg):
        sys.exit("WhatsApp is not set up. Needs WHATSAPP_PROVIDER=meta, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN and WHATSAPP_ADMIN_NUMBERS in .env.")
    how = f"template '{cfg['WHATSAPP_TEMPLATE_NAME']}'" if cfg.get("WHATSAPP_TEMPLATE_NAME") else "plain text (only works within 24 hours of the owner writing to the business number)"
    print("Sending as", how)
    failed = 0
    for number, ok, detail in whatsapp.deliver(cfg, "Test alert from Laadli Enterprises. If you can read this, WhatsApp alerts work."):
        print(f"...{number[-4:]}: {'OK' if ok else 'FAILED - ' + detail}")
        failed += 0 if ok else 1
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
