# Laadli Enterprises - Water Can Distribution Management

A production-oriented web application for a water-can distribution business in Jaipur: public ordering (guest or registered),
UPI payment with an admin verification step, monthly subscriptions with automatic daily deliveries, an administrator console
built around *today's delivery queue*, and a mobile-first portal for ~15 delivery employees.

* Currency INR, dates **DD-MM-YYYY**, 12-hour time, timezone **Asia/Kolkata** (stored in UTC, displayed in IST).
* Three roles, enforced by the **backend** on every request: administrator, delivery employee, customer (plus guests who need no account).

## Contents
1. [Technology stack](#technology-stack) - 2. [Features](#features) - 3. [Architecture](#architecture) - 4. [Folder structure](#folder-structure)
5. [Local setup](#local-setup) - 6. [Environment variables](#environment-variables) - 7. [MongoDB Atlas](#mongodb-atlas-configuration)
8. [Authentication](#authentication-setup) - 9. [OTP provider](#otp-provider-configuration) - 10. [UPI](#upi-configuration) - 11. [WhatsApp](#whatsapp-configuration)
12. [Indexes](#database-indexes) - 13. [Scheduler](#scheduler-operation) - 14. [Testing](#testing) - 15. [Production deployment](#production-deployment)
16. [Troubleshooting](#troubleshooting) - 17. [Documentation](#documentation) - 18. [Known limitations](#known-limitations)

## Technology stack
| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, TypeScript, Tailwind CSS, React Router, Axios, React Hook Form, Zod, Lucide icons |
| Backend | Python 3.11+ / Flask 3, Flask-JWT-Extended, Flask-CORS, Flask-Limiter, PyMongo, Pydantic v2, `qrcode`, Pillow, Gunicorn |
| Database | MongoDB (Atlas in production) |
| Tests | pytest (+ mongomock, or a real MongoDB), Vitest + Testing Library, Playwright browser scripts |
| Hosting | Ubuntu on AWS EC2, Nginx, Let's Encrypt (certbot), systemd |

## Features
**Customers / guests** - browse three configurable water qualities; order without an account; server-calculated totals; default delivery slot of exactly *now + 4 hours*
(configurable, validated server-side) up to 30 days ahead; dynamic UPI QR with the exact amount; WhatsApp click-to-chat to share the payment screenshot; optional screenshot upload;
private tracking link; cancellation request; optional OTP registration with saved addresses, order history and monthly subscriptions.

**Administrator** - *Today's deliveries* is the default screen (counters, totals per quality and per employee, filters, table/card views, bulk assign and reassign); future deliveries;
assignment queue; order approvals (verify payment, confirm, **approve on credit / pay-on-delivery without ever marking it paid**, reject, reschedule, cancel); payment verification and recording;
subscriptions (approve, pause, resume, edit, cancel); employees, customers, products and pricing, settings; **14 reports with CSV export**; audit log; in-app notifications.

**Employees** - see only their own deliveries; accept; reject with a mandatory reason (returns to the admin queue); complete; history, rejected list, reports (labelled *order value*, not salary).

**Engineering** - atomic compare-and-set state transitions, idempotency keys, price snapshots, unique indexes against duplicate deliveries, idempotent catch-up scheduler with a lease lock, JWT access + rotating HttpOnly refresh cookie, rate limiting, validated and re-encoded uploads kept outside the web root, CSV formula-injection protection, audit trail.

## Architecture
```
Browser (React SPA) --HTTPS--> Nginx --> Gunicorn/Flask (/api)  -->  MongoDB Atlas
                                  |                 ^
                          static build              |  laadli-scheduler (separate process, idempotent)
```
* Backend layering: `routes` (HTTP, auth guard) -> `validators` (Pydantic) -> `services` (all business rules) -> MongoDB. Routes contain no business logic.
* Orders, payments and deliveries each have their **own status** field; a *delivery* is one document per physical delivery (a confirmed one-time order or one subscription day).
* See `docs/ORDER_LIFECYCLE.md`, `docs/SUBSCRIPTION_WORKFLOW.md`, `docs/DATABASE_DESIGN.md`.

## Folder structure
```
laadli-enterprises/
  backend/
    app/            __init__ (app factory), config, db, routes/, services/, validators/, middleware/, scheduler/, utils/
    scripts/        init_db.py, create_admin.py, seed_dev.py (development only)
    tests/          pytest suite (88 tests)
    wsgi.py run.py gunicorn.conf.py requirements*.txt
  frontend/
    src/            pages/{public,customer,admin,employee}, components/, layouts/, context/, hooks/, services/, utils/, test/
    e2e/            Playwright browser scripts (need a running stack)
  deployment/       nginx/, systemd/, scripts/ (bootstrap-server, deploy, init-db, create-admin, backup, restore)
  docs/             database, API, lifecycle, subscription, deployment, admin and employee guides
  .env.example  .gitignore  LICENSE  README.md
```

## Local setup
Prerequisites: Python 3.11+, Node 20+, and MongoDB (local `mongod`, Docker, or an Atlas free cluster).

```bash
# 1. Database (pick one)
mongod --dbpath ./.mongo-data --port 27017            # local   (or:  docker run -p 27017:27017 mongo:7)

# 2. Backend
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
cp ../.env.example .env                                # defaults work for local development
python -m scripts.seed_dev                             # DEV ONLY demo data (refuses to run in production)
python run.py                                          # http://127.0.0.1:5000

# 3. Frontend (second terminal)
cd frontend
npm install
npm run dev                                            # http://localhost:5173  (proxies /api to :5000)
```
Development logins created by `seed_dev`: admin mobile `9000000001`, employees `EMP001`-`EMP003`, all with password `Laadli@Dev123`.
Customers log in by OTP; in development the OTP is shown on the screen. **Never run the seed script against production** (it is blocked when `APP_ENV=production`).

To create a real administrator: `python -m scripts.create_admin` (prompts; there are no default credentials).

## Environment variables
All configuration is in the environment; see [`.env.example`](.env.example) for the complete, commented list. The important ones:

| Variable | Meaning |
|---|---|
| `APP_ENV` | `development` or `production` (production enforces the safety checks below) |
| `SECRET_KEY`, `JWT_SECRET_KEY` | Random >= 32 chars. Production refuses defaults |
| `MONGO_URI`, `MONGO_DB_NAME` | Database connection |
| `PUBLIC_BASE_URL`, `CORS_ORIGINS` | Public site URL (tracking links) and allowed browser origins |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | Refresh cookie flags (`COOKIE_SECURE=true` required in production) |
| `TRUSTED_PROXY_COUNT` | Reverse proxies in front of Flask (1 behind Nginx) - needed for correct per-client rate limits |
| `OTP_PROVIDER` | `dev` / `twilio` / `none` (`dev` is refused in production) |
| `UPLOAD_DIR`, `MAX_UPLOAD_MB` | Where payment screenshots/product images are stored (outside the web root) |
| `SCHEDULER_INTERVAL_SECONDS`, `SUBSCRIPTION_LOOKAHEAD_DAYS` | Scheduler cadence (900 s) and generation window (7 days) |

Business settings (UPI ID, WhatsApp number, lead time, booking horizon, cancellation rules, prices) are edited by the admin in the app, not in env files.

## MongoDB Atlas configuration
1. Create a cluster, a database user with **readWrite on `laadli_enterprises` only**, and allow-list the server's fixed IP (not `0.0.0.0/0`).
2. Put the `mongodb+srv://...` string (in double quotes) in `MONGO_URI`.
3. Run `python -m scripts.init_db` (or `deployment/scripts/init-db.sh`) once to create indexes and default settings.
4. Free **M0** clusters are limited and lack proper backups - use M10+ for production data.

## Authentication setup
* **Staff** sign in at `/staff` with mobile, email or employee code + password (scrypt hashes). Create the first admin with `scripts/create_admin.py`; employees are created by the admin in the UI.
* **Customers** sign in by mobile OTP at `/login` (register at `/register`); guests need nothing.
* Access JWT (15 min) is kept in browser memory only; the refresh token is an opaque, rotating, hash-stored **HttpOnly SameSite=Strict** cookie scoped to `/api/auth`. Deactivating a user revokes their refresh tokens.

## OTP provider configuration
| `OTP_PROVIDER` | Behaviour |
|---|---|
| `dev` | OTP is returned in the API response and shown on screen. **Development only.** |
| `twilio` | Sends SMS through the Twilio Messages API. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`. India requires DLT-registered sender/templates - see Twilio's India documentation. |
| `none` | OTP login/registration disabled. Customers order as guests. A good default until SMS is arranged. |

Codes are 6 digits, HMAC-hashed at rest, expire after 5 minutes, allow 5 attempts, a 30 s resend cooldown and 5 requests per hour per number. Only the Twilio REST call is provider specific (`TwilioOtpProvider` in `app/services/auth.py`) - add another provider by subclassing `OtpProvider`.
The Twilio integration is implemented but could not be exercised against the live service without credentials.

## UPI configuration
Admin -> **Settings**: set **UPI ID** (e.g. `laadli@okbank`) and **payee name**. The server builds `upi://pay?pa=<id>&pn=<name>&am=<exact amount>&cu=INR&tn=<order ref>` and renders it as a QR PNG,
so customers cannot alter the amount in the browser. UPI itself gives the app no callback: payment is *claimed* by the customer and **confirmed by the admin** against the bank/UPI statement. Without a UPI ID the customer sees a "contact us to pay" message instead of a QR.

## WhatsApp configuration
Admin -> **Settings** -> *WhatsApp number* (10-digit). The app uses WhatsApp **click-to-chat** links (`https://wa.me/91XXXXXXXXXX?text=...`) with a prefilled message containing the order reference, amount and tracking link; no WhatsApp Business API account is required.
Admins also get a "contact customer" WhatsApp link on every order. (Automatic outbound WhatsApp messages would need the WhatsApp Business API and are out of scope.)

## Database indexes
Defined in `backend/app/db.py` (`INDEXES`) and applied idempotently by `scripts/init_db.py`; in development the app also ensures them on start-up. Highlights: unique `order_ref`, `sub_ref`, tracking-token hash, `customers.mobile`, `employees.employee_code`, and the compound unique
`deliveries(subscription_id, delivery_date, order_id)` that makes duplicate daily deliveries impossible; TTL indexes for OTPs, refresh tokens, idempotency keys and locks. Full list: `docs/DATABASE_DESIGN.md`.

## Scheduler operation
`python -m app.scheduler.runner` (service `laadli-scheduler`) runs a cycle on start-up and every 15 minutes: for each active subscription it creates all missing deliveries up to *today + 7 days* (catching up after downtime), then repairs any confirmed order lacking a delivery.
It is idempotent (unique index), single-instance (database lease), stops cleanly on SIGTERM and records its last run on the admin dashboard. `--once` runs one cycle and exits; the admin can also press **Generate deliveries now**.

## Testing
```bash
# Backend: 88 tests (auth, orders, payments, scheduling, subscriptions, scheduler idempotency, role isolation, security/config)
cd backend && source .venv/bin/activate && pytest -q
#   against a real MongoDB instead of mongomock:
TEST_MONGO_URI=mongodb://127.0.0.1:27017 pytest -q

# Frontend: validation, formatting, login and order-form workflows
cd frontend && npm test && npm run build          # build also type-checks

# Browser end-to-end scripts (need the stack running: backend :5000, `npm run dev`, seeded data)
cd frontend && node e2e/full-lifecycle.mjs        # guest order -> pay -> verify -> approve -> assign -> employee delivers
node e2e/customer-subscription.mjs                # OTP registration -> subscription -> approval -> daily deliveries
node e2e/admin-pages.mjs                          # every admin screen, CSV export, settings, employee creation
```
The eight business scenarios in the specification (guest order with default slot, credit approval, subscription generation and duplicate prevention, employee rejection and reassignment, scheduler catch-up, cancellation policies, role isolation, price snapshots) are covered by `backend/tests`.

## Production deployment
**Docker (recommended, portable):** `docker compose` runs web + API + scheduler; see **[docs/DOCKER_DEPLOYMENT.md](docs/DOCKER_DEPLOYMENT.md)** (`./deployment/docker/first-run.sh`).
The classic Nginx + systemd (no Docker) route is described below.

Step-by-step instructions, AWS cost notes, backups and a security checklist are in **[docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)**. In short:
`bootstrap-server.sh` -> create `/etc/laadli/laadli.env` -> `deploy.sh` -> `create-admin.sh` -> Nginx + certbot (`deployment/nginx/`). Services: `laadli-api` (Gunicorn on 127.0.0.1:8000) and `laadli-scheduler`.

## Troubleshooting
| Symptom | Likely cause / fix |
|---|---|
| API won't start in production: "Invalid production configuration" | Default secrets, `OTP_PROVIDER=dev`, `COOKIE_SECURE=false` or a mock DB - fix the env file |
| `ServerSelectionTimeoutError` | Wrong `MONGO_URI`, or Atlas IP allow-list doesn't contain the server's IP |
| Customer sees "Too many requests" | Per-IP rate limit. Behind Nginx make sure `TRUSTED_PROXY_COUNT=1`, otherwise all users share one address |
| Login works but refresh/logout loops in production | Site not on HTTPS while `COOKIE_SECURE=true`, or `CORS_ORIGINS`/domain mismatch |
| No QR / "online payment is not set up" | Set the UPI ID in Admin -> Settings |
| Subscription days not appearing | `systemctl status laadli-scheduler`; `journalctl -u laadli-scheduler`; press *Generate deliveries now* |
| Upload rejected | JPEG/PNG/WEBP only, <= 5 MB; Nginx `client_max_body_size` is 6 MB |
| `npm test` can't find a label | Form fields are labelled via `Field`; query by label text |
| Frontend shows blank page after deploy | `index.html` cached? Nginx serves it with `no-cache`; hard-refresh and check `frontend/dist` was rebuilt |

## Documentation
[Database design](docs/DATABASE_DESIGN.md) - [API](docs/API_DOCUMENTATION.md) - [Order lifecycle](docs/ORDER_LIFECYCLE.md) - [Subscription workflow](docs/SUBSCRIPTION_WORKFLOW.md) -
[Deployment guide](docs/DEPLOYMENT_GUIDE.md) - [Docker deployment](docs/DOCKER_DEPLOYMENT.md) - [Admin guide](docs/ADMIN_USER_GUIDE.md) - [Employee guide](docs/EMPLOYEE_USER_GUIDE.md)

## Known limitations
* Payments are **verified manually** by the admin - UPI provides no automatic confirmation to the app. Refunds are recorded, not executed.
* The deployment files and guide are written and the stack was run in production mode locally, but **no real EC2/Atlas deployment was performed** from this repository.
* Twilio SMS and WhatsApp deep links were not tested against live accounts.
* Rate limiting uses in-process memory (correct for one server); use Redis for several servers. Uploads live on local disk (move to S3 if you scale out).
* Browser testing was done in Chromium (Playwright) at desktop and phone widths; other browsers and a load test were not run.
* The UI is English only.

## License
Proprietary - see [LICENSE](LICENSE).
