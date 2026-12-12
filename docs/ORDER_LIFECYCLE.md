# One-time order lifecycle

Three statuses move independently.

| Status | Values |
|---|---|
| **Order** | `PENDING_APPROVAL` -> `CONFIRMED` / `REJECTED` / `CANCELLED` |
| **Payment** | `PENDING` -> `PAYMENT_SUBMITTED` -> `VERIFIED` (or `FAILED`, later `REFUNDED`); `CREDIT_APPROVED` when the admin accepts the order without payment |
| **Delivery** | `PENDING` -> `ASSIGNED` -> `ACCEPTED` -> `DELIVERED`; `REJECTED` (by the employee, back to the admin), `CANCELLED` |

## Happy path
```
Customer/guest                Admin                                Employee
-------------                 -----                                --------
place order  --------------->  order PENDING_APPROVAL
(default slot = now + 4 h)     (notification: "New order")
pay UPI QR, submit UTR /  ---> payment PAYMENT_SUBMITTED
screenshot
                               verify payment (amount checked) --> payment VERIFIED
                               confirm order  ------------------> order CONFIRMED
                                                                   delivery record created (PENDING)
                               assign to employee ------------->  delivery ASSIGNED   (employee notified)
                                                                   accept            -> ACCEPTED
                                                                   complete          -> DELIVERED
```

### 1. Ordering (guest or registered)
* No account is needed. The browser sends only product ids and quantities; the **server** prices the order and
  snapshots unit prices, so later price changes never alter an existing order.
* Default delivery slot is **exactly now + lead time (240 minutes)**, computed by the server (`GET /api/public/scheduling`).
  The customer may pick a later slot up to `booking_horizon_days` (30) ahead. The server re-validates the slot on
  submit; an earlier time or a date beyond the horizon is rejected (`INVALID_DELIVERY_SLOT`).
* A tracking link (`/track/<token>`) is returned once. Only the SHA-256 hash is stored. Anyone holding the link can
  view the order, show the payment QR, submit payment details and request cancellation - nothing else.
* An `Idempotency-Key` header makes double-clicks and retries safe: the same key returns the same order.

### 2. Payment
* `GET .../qr.png` returns a **server generated** UPI QR (`upi://pay?pa=...&am=<exact amount>&tn=<order ref>`).
  The amount comes from the order, not from the client.
* The customer can share the screenshot over WhatsApp (click-to-chat with a prefilled message), optionally enter the
  UPI reference, and optionally upload the screenshot. Uploads are re-encoded by Pillow, size/type limited and stored
  outside the web root under random names; only admins can read them.
* **Nothing here proves payment.** Only an administrator can mark a payment `VERIFIED`, entering the amount actually
  received. A UTR already verified on another order is rejected as a duplicate. The admin may *reject* a submission
  (`FAILED`; the customer can resubmit).

### 3. Approval
| Situation | What the admin can do |
|---|---|
| Payment `VERIFIED` | **Confirm order** |
| Not paid yet | **Approve without payment**: choose `CREDIT` or `PAY_ON_DELIVERY` and give a reason (audited). Payment status becomes `CREDIT_APPROVED`; it is **never** shown as paid. |
| Anything | **Reject** (reason required), **modify schedule** (admin may override lead time / horizon) |

Confirming creates the delivery record (idempotently) with the order's items and price snapshot.

### 4. Assignment and delivery
* Admin assigns (singly or in bulk) from *Today's deliveries*, *Future deliveries* or *Delivery assignment*; reassignment is the same action and keeps full history in `assignments`.
* The employee sees **only** deliveries assigned to them (the API filters by their employee id and answers "not found" for anyone else's).
* **Accept** (`ASSIGNED` -> `ACCEPTED`). **Reject** (from `ASSIGNED` or `ACCEPTED`) needs a reason; the delivery returns to the admin queue as `REJECTED` with the reason visible, ready to be reassigned. **Complete** (`ACCEPTED` -> `DELIVERED`) is recorded with a timestamp.
* An employee cannot complete a delivery they have not accepted, and cannot touch cancelled or already delivered ones.

### 5. Cash / credit after delivery
A delivered order whose payment is still unsettled appears under **Outstanding** (dashboard, customer page, report).
The admin records the payment later with **Record payment** (cash/UPI/bank; the amount must equal the payable amount) which marks it `VERIFIED` with an audit entry.

## Cancellation and refunds
| Who | When | Result |
|---|---|---|
| Customer / guest | Order still `PENDING_APPROVAL` (if enabled in settings) | Cancelled immediately |
| Customer / guest | Confirmed, delivery more than `customer_cancel_cutoff_minutes` (120) away | A **cancellation request** that an admin approves or rejects |
| Customer / guest | Inside the cut-off, or already delivered | Not possible |
| Admin | Any time before delivery | Cancels directly with a reason; the delivery is cancelled too |

If a verified payment exists when an order is cancelled, the order is flagged **Refund due**. The system records
refunds (`Mark refunded`) but **does not move money** - the admin returns it through UPI/bank/cash.

## Concurrency and failure behaviour
* Confirm/reject/assign/accept/complete all use compare-and-set updates; a second concurrent attempt receives `409 INVALID_STATE`.
* Bulk assignment reports per-delivery success/failure instead of all-or-nothing.
* Duplicate payment submission re-uses the open submission record; duplicate order submission is absorbed by the idempotency key.
