# Database design

MongoDB (Atlas in production). Database name comes from `MONGO_DB_NAME` (default `laadli_enterprises`).
All timestamps are stored in **UTC** (naive datetimes in UTC). Business dates (`delivery_date`) are stored as
`YYYY-MM-DD` strings in **Asia/Kolkata** local time and times as `HH:MM` strings, because "the delivery is on
11 Dec at 3:30 PM" is a local-calendar concept. `delivery_at` holds the same instant in UTC for ordering and
lead-time checks. Indexes are defined in one place, `backend/app/db.py` (`INDEXES`), and created idempotently by
`python -m scripts.init_db`.

## Collections

| Collection | Purpose | Key fields |
|---|---|---|
| `users` | Login identities for **admin, employee, customer** | `role`, `name`, `mobile`, `email`, `employee_code`, `password_hash` (staff only, scrypt), `active`, `customer_id` |
| `customers` | Registered customer profile | `name`, `mobile` (unique), `email`, `user_id`, `active` |
| `addresses` | Customer saved addresses | `customer_id`, `label`, `house_no`, `building`, `floor`, `colony`, `landmark`, `pincode`, `is_default` |
| `employees` | Delivery staff profile | `user_id` (unique), `employee_code` (unique), `full_name`, `mobile`, `address`, `joining_date`, `employment_status` (`ACTIVE`/`ON_LEAVE`/`INACTIVE`), `active` |
| `products` | Water qualities | `name`, `description`, `price`, `unit`, `available`, `display_order`, `image_file_id` |
| `orders` | One-time orders (guest or registered) | see below |
| `subscriptions` | Master subscription record | see below |
| `deliveries` | **One document per physical delivery** - a confirmed one-time order, or one subscription day | see below |
| `assignments` | History of every (re)assignment of a delivery | `delivery_id`, `employee_id`, `employee_name`, `assigned_by`, `assigned_at`, `status` (`ASSIGNED`/`ACCEPTED`/`REJECTED`/`COMPLETED`/`REASSIGNED`/`CANCELLED`), `rejection_reason`, `rejected_at` |
| `payments` | Payment attempts and records | `order_id`/`delivery_id`, `ref_type`, `expected_amount`, `status`, `method`, `utr`, `screenshot_file_id`, `verified_amount`, `verified_by`, `verified_at`, `failed_reason` |
| `uploaded_files` | Metadata of stored uploads | `purpose` (`payment_screenshot`/`product_image`/`logo`), `stored_name`, `mime`, `size`, `owner`, `created_at` |
| `notifications` | In-app notifications | `recipient_role`, `recipient_id`, `title`, `message`, `kind`, `read`, `created_at` |
| `audit_logs` | Who did what | `actor_id`, `actor_role`, `actor_name`, `action`, `entity_type`, `entity_id`, `details`, `ip`, `created_at` |
| `settings` | Single document `_id: "business"` | business info, UPI, scheduling and cancellation rules |
| `counters` | Atomic sequences for readable references | `_id` like `order:2026` |
| `refresh_tokens` | Rotating refresh tokens (hashed) | `token_hash` (unique), `user_id`, `expires_at` (TTL) |
| `otps`, `otp_requests` | Customer OTP codes (HMAC-hashed) and rate-limit ledger | TTL indexes |
| `idempotency_keys` | Prevents duplicate order creation on retry | TTL 24 h |
| `locks` | Lease lock so only one scheduler cycle runs at a time | TTL on `expires_at` |

### `orders`
```
order_ref            "LE-2026-000042"            (unique)
type                 "ONE_TIME"
source               "GUEST" | "CUSTOMER"
status               PENDING_APPROVAL | CONFIRMED | REJECTED | CANCELLED
payment_status       PENDING | PAYMENT_SUBMITTED | VERIFIED | FAILED | REFUNDED | CREDIT_APPROVED
delivery_status      PENDING | ASSIGNED | ACCEPTED | REJECTED | DELIVERED | CANCELLED
customer_id          null for guests
customer             { name, mobile, email }     snapshot at order time
address              { house_no, building, floor, colony, landmark, city, pincode }
items[]              { product_id, name, quantity, unit_price, line_total, display_order }   price SNAPSHOT
total_cans, total_amount                                    computed by the SERVER
delivery_at (UTC), delivery_date, delivery_time (IST)
tracking_token_hash  SHA-256 of the guest tracking token (the token itself is never stored)
payment_authorization { type: CREDIT|PAY_ON_DELIVERY, reason, by, at }   when approved without payment
cancellation         { status: REQUESTED|APPROVED|REJECTED, reason, requested_at, ... }
```
### `subscriptions`
```
sub_ref, status (PENDING_APPROVAL | ACTIVE | PAUSED | CANCELLED), customer_id, customer, address,
items[] { product_id, name, quantity, unit_price }   indicative prices only - each day is priced when generated
daily_cans, indicative_daily_amount, start_date, end_date, preferred_time,
generated_through (last date for which deliveries exist), cancellation, history[] (event log)
```
### `deliveries`
```
type ONE_TIME | SUBSCRIPTION; order_id | subscription_id; display_ref ("LE-2026-000042" or "SUB-2026-000007/2026-12-12")
customer {name, mobile}; address; delivery_date/time/at; items[] (price snapshot); total_cans, total_amount
payment_status (mirrors the order for one-time; independent per day for subscriptions)
delivery_status PENDING | ASSIGNED | ACCEPTED | REJECTED | DELIVERED | CANCELLED
employee_id, employee_name, assignment_id, last_rejection {employee_id, reason, at}, delivered_at
```

## Staff attendance and salary
### `attendance`
```
employee_id, date (YYYY-MM-DD), status PRESENT | HALF_DAY | ABSENT, arrival_time ("HH:MM"|null), late_minutes
marked_by, marked_at, changed (true when edited after the day); unique (employee_id, date)
```
Days without a record are *derived*: a past working day without a record is paid as worked and flagged "not marked".
### `leaves`
`employee_id, from_date, to_date, reason, created_by, cancelled` - unpaid; shown against each day in reports.
### `holidays`
`date, name` - unique `date`. Paid, not counted as working days. Weekly off days live in `hr_settings`.
### `hr_settings` (one document)
`weekly_off_days [0-6], grace_minutes (60), salary_start_month`.
### `salary_payments`
```
employee_id, month (YYYY-MM), amount, mode CASH | UPI | BANK | OTHER, reference, note, paid_by, paid_at
snapshot {working_days, present, half_days, absent, deduction, base, ...}; unique (employee_id, month)
```
The unique index makes a second payment of the same month impossible even with two admins clicking together.
### `employees` (added fields, admin-only)
`monthly_salary`, `leaving_date`, `photo_file_id` (private upload, served only to admin). These are stripped from every list/detail response used outside employee management.

Formula: `per_day = monthly_salary / working_days_in_month`; `payable = monthly_salary - per_day x (absent + 0.5 x half_days)`; days before joining / after leaving are not counted.

## Why deliveries are separate from orders and subscriptions
A subscription is a *contract*; a delivery is an *event*. Giving every day its own document means each day can be
assigned, rejected, delivered, paid or skipped independently - exactly what the business needs - while the
admin's queue, the employee's list and every report read one uniform collection.

## Integrity rules enforced by the database
* `deliveries` unique index on `(subscription_id, delivery_date, order_id)` - the scheduler can run twice, crash
  half-way or catch up after downtime and **can never create a duplicate day**; a one-time order gets exactly one delivery.
* Unique: `orders.order_ref`, `orders.tracking_token_hash`, `subscriptions.sub_ref`, `customers.mobile`,
  `employees.employee_code`, `employees.user_id`, `users(role, mobile)`, `refresh_tokens.token_hash`.
* TTL indexes remove expired OTPs, refresh tokens, idempotency keys and scheduler locks automatically.

## Integrity rules enforced in code
* Every state change is an atomic `find_one_and_update` whose filter contains the **expected current state** -
  two admins (or an admin and an employee) acting at once cannot both win.
* Prices and totals are never taken from the client; they are looked up and snapshotted server-side.
* Order, payment and delivery statuses are independent fields and are never merged into one.

## Retention
Operational data is kept indefinitely (it is the business record). Backups: see `DEPLOYMENT_GUIDE.md`.
