# API reference

Base path `/api`. JSON in, JSON out. In development Vite proxies `/api` to Flask (`127.0.0.1:5000`); in production
Nginx proxies it to Gunicorn (`127.0.0.1:8000`).

## Conventions
**Success**
```json
{ "success": true, "data": { }, "meta": { "page": 1, "per_page": 25, "total": 80, "pages": 4 } }
```
**Error**
```json
{ "success": false, "error": { "code": "INVALID_STATE", "message": "Human readable text", "details": [ { "field": "delivery_time", "message": "..." } ] } }
```
* `id` fields are 24-char hex strings; timestamps are ISO-8601 UTC (`2026-12-11T06:07:18Z`); `delivery_date` is `YYYY-MM-DD`, `delivery_time` is `HH:MM` (IST).
* Lists accept `page`, `per_page` (max 100, deliveries 500), `sort`, `order=asc|desc` where noted.
* Common error codes: `VALIDATION_ERROR` 422, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `INVALID_STATE` 409 (someone else already changed it), `INVALID_DELIVERY_SLOT` 422, `DUPLICATE_REFERENCE` 409, `RATE_LIMITED` 429, `PAYLOAD_TOO_LARGE` 413.

## Authentication
* Staff: `POST /auth/staff/login {identifier, password}` - identifier is mobile, **username**, email or employee code (all use the same password).
* Customers without an SMS service (`OTP_PROVIDER=none`, `customer_login: "password"` in `GET /settings`): `POST /auth/customer/register {name, mobile, password, username?, email?}` and `POST /auth/customer/login {identifier, password}` - identifier is the mobile number or the username. Accounts created this way are `mobile_verified: false` and cannot link guest orders.
* Customers with an SMS service: `POST /auth/customer/otp/request {mobile, purpose: login|register}` then `POST /auth/customer/otp/verify {mobile, otp, purpose, name?, email?}`.
  With `OTP_PROVIDER=dev` the request response contains `dev_otp` (never in production).
* Both return `{access_token, user}` and set an **HttpOnly `le_refresh` cookie** (path `/api/auth`, `SameSite=Strict`, `Secure` in production).
* Send `Authorization: Bearer <access_token>` (15 min). `POST /auth/refresh` (header `X-Requested-With: XMLHttpRequest`) rotates the refresh token and returns a new access token. Reusing an old refresh token signs out the whole session, except within 30 seconds of its rotation while the new token is still live (two tabs refreshing at once).
* `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password {current_password, new_password}` (all roles): signs out every other session and returns a fresh `{access_token, user}` (and cookie) for this device; a wrong current password is `400 INVALID_CREDENTIALS`.
* Access tokens live only in browser memory (not localStorage). Roles are checked on **every** request on the server.

## Public (no login) - `/public`
| Method & path | Purpose |
|---|---|
| `GET /public/config`, `GET /settings`, `GET /products`, `GET /public/products` | Business info, products, scheduling rules |
| `GET /public/scheduling` | `{default_date, default_time, min_date, max_date, lead_time_minutes, booking_horizon_days}` - default is now + lead time |
| `POST /public/orders` | Place an order. Body `{customer:{name,mobile,email?}, address:{house_no,floor,colony,building?,landmark?,pincode?}, items:[{product_id,quantity}], delivery_date, delivery_time, instructions?}`. Optional `Idempotency-Key` header. Returns the order plus `tracking_token`/`tracking_url` (shown once). Rate limited (5/min, 20/h per client). |
| `GET /public/track/<token>` | Order status for the holder of the link |
| `GET /public/track/<token>/qr.png` | UPI QR PNG for the exact payable amount |
| `POST /public/track/<token>/payment {transaction_ref}` | Report a payment |
| `POST /public/track/<token>/payment/screenshot` | multipart: `screenshot` (JPEG/PNG/WEBP <= 5 MB), optional `transaction_ref` |
| `POST /public/track/<token>/cancel {reason}` | Cancel (pending) or request cancellation (confirmed) |
| `GET /public/files/<id>` | Public images only (product images, logo) |

## Customer - `/customer` (role `customer`)
`GET|PUT /profile`, `GET /dashboard`, `GET|POST /addresses`, `PUT|DELETE /addresses/<id>`, `GET /orders`, `GET /orders/<id>`,
`GET /orders/<id>/qr.png`, `POST /orders/<id>/payment`, `POST /orders/<id>/payment/screenshot`, `POST /orders/<id>/cancel`,
`POST /link-guest-orders` (attach earlier guest orders placed with the verified mobile number),
`GET|POST /subscriptions`, `GET /subscriptions/<id>`, `POST /subscriptions/<id>/cancel`, `POST /deliveries/<id>/cancel` (skip one day).
A customer only ever receives their own records.

## Employee - `/employee` (role `employee`)
| | |
|---|---|
| `GET /dashboard` | Counts for today |
| `GET /deliveries?date=&status=` | Open (ASSIGNED/ACCEPTED) deliveries assigned to me |
| `GET /deliveries/<id>` | Detail (404 if it is not mine) |
| `POST /deliveries/<id>/accept` | ASSIGNED -> ACCEPTED |
| `POST /deliveries/<id>/reject {reason}` | ASSIGNED or ACCEPTED -> REJECTED. Reason mandatory; returns the delivery to the admin |
| `POST /deliveries/<id>/complete` | ACCEPTED -> DELIVERED |
| `GET /completed`, `GET /history`, `GET /rejected` | History with filters and an *order value* summary |
| `GET /profile` | My profile |

## Administrator - `/admin` (role `admin`)
**Queue & assignment**: `GET /dashboard`, `GET /deliveries` (filters: `date`, `date_from`, `date_to`, `customer`, `mobile`, `employee_id`, `colony`, `product_id`, `assigned=yes|no`, `status`, `type`, `payment_status`, `q`; returns `{deliveries, summary:{total_cans, by_product, by_employee}}`), `GET /deliveries/<id>`, `POST /deliveries/assign {delivery_ids[], employee_id}` (assign and reassign), `POST /deliveries/<id>/cancel {reason}`, `POST /deliveries/<id>/cancellation {approve, note?}`, `GET /employee-summary`.

**Orders**: `GET /orders`, `GET /orders/<id>`, `POST /orders/<id>/confirm {authorization?: CREDIT|PAY_ON_DELIVERY, reason?}`, `POST /orders/<id>/reject {reason}`, `PUT /orders/<id>/schedule {delivery_date, delivery_time}`, `POST /orders/<id>/cancel {reason}`, `POST /orders/<id>/cancellation {approve, note?}`, `GET /cancellation-requests`.

**Payments**: `GET /payments`, `POST /payments/<id>/verify {verified_amount, transaction_ref?, note?}`, `POST /payments/<id>/reject {reason}`, `POST /payments/<id>/refund {reason}`, `POST /payments/record {ref_type: ORDER|DELIVERY, ref_id, amount, method, transaction_ref?, note?}`, `GET /files/<id>` (private screenshots).

**Subscriptions**: `GET /subscriptions`, `GET /subscriptions/<id>`, `POST .../approve|reject|pause|resume|cancel|cancellation`, `PUT /subscriptions/<id>`, `POST /scheduler/run`.

**People & catalogue**: `GET|POST /employees`, `GET|PUT /employees/<id>`, `POST /employees/<id>/activate|deactivate|reset-password`, `GET /customers` (`type=guest` for guests), `GET /customers/<id>`, `GET /customers/guest/<mobile>`, `POST /customers/<id>/activate|deactivate`, `GET|POST /products`, `PUT /products/<id>`, `POST /uploads` (multipart `file`, `purpose=product_image|logo`).

**Staff attendance & salary** (admin only; salary never appears in the employee list, detail, `brief=1` or suggestion responses): `GET|POST /attendance/day` (`GET ?day=`; `POST {day, entries[{employee_id, status: PRESENT|HALF_DAY|ABSENT, arrival_time?}], confirm_past_1, confirm_past_2}` - past days need both confirmations, future days are refused), `GET /attendance/employee?employee_id&month[&day]`, `GET /attendance/sheet?month[&format=csv]`, `GET|POST /leaves` (`when=now|upcoming|past`; `POST {employee_id, from_date, to_date?, reason, confirm_past_1?, confirm_past_2?}` (a leave that starts in the past needs both confirmations)), `POST /leaves/<id>/cancel`, `GET|PUT /hr/settings` (weekly off days, grace minutes, salary start month), `POST /holidays {holiday_date, name}`, `DELETE /holidays/<id>`, `GET /salary?month[&format=csv]`, `GET /salary/due`, `POST /salary/pay {employee_id, month, mode: CASH|UPI|BANK|OTHER, amount, reference?, note?}` (409 `ALREADY_PAID` if the month was paid), `POST /salary/payments/<id>/remove {reason, confirm_past_1, confirm_past_2}`, `GET /hr/employees/<id>` (private card), `POST /employees/<id>/photo` (multipart `file`).

**Configuration**: `GET|PUT /settings`, `GET /audit-logs` (`action`, `entity_type`, `actor`).

## Shared
* `GET /reports` - list of the 14 admin report keys. `GET /reports/admin/<key>?start_date&end_date&customer&employee_id&product_id&type&payment_status&delivery_status[&format=csv]`
  (`daily_orders`, `monthly_orders`, `daily_deliveries`, `monthly_deliveries`, `product_sales`, `quality_distribution`, `customer_orders`, `employee_deliveries`, `employee_rejections`, `revenue`, `pending_payments`, `subscriptions`, `cancelled_orders`, `outstanding_payments`).
  Reports return `{title, columns, rows, totals, filters}`; CSV has formula-injection protection.
* `GET /reports/employee/my-deliveries`, `GET /reports/customer/my-orders` - own data only.
* `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read-all`, `POST /notifications/<id>/read` (admin and employee, own scope).
* `GET /health` - liveness.

## Rate limits (per client IP, Flask-Limiter; Nginx adds its own)
Staff login 10/min; OTP request 5/min and 20/h; OTP verify 10/min; order placement 5/min and 20/h; payment submission 20/h; screenshot upload 10/h; change password 10/h.
