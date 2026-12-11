# Monthly subscription workflow

A subscription is a **master record** plus **one independent delivery record per day**.

```
Customer requests --> PENDING_APPROVAL --admin approves--> ACTIVE <--resume-- PAUSED
                                  |                          |  \--pause--^
                          admin rejects                  cancel (immediate / next day)
                                  v                          v
                              CANCELLED                  CANCELLED
```

## Request (registered customers only)
Subscriptions need an account (OTP login) because they are long-lived and billed per delivery. The customer chooses
the daily quantity per quality, address, start date and daily time. The start must respect the same lead time as a
one-time order (default: the earliest valid day, tomorrow when 7 AM has already passed today). Prices shown are
*indicative*; the actual price is fixed per day.

## Approval
The admin approves (optionally changing the start date) or rejects with a reason. Approval immediately generates deliveries.

## Daily delivery generation
* A separate process, `python -m app.scheduler.runner` (systemd unit `laadli-scheduler`), runs a cycle at start-up and
  every `SCHEDULER_INTERVAL_SECONDS` (900).
* Each cycle, for every `ACTIVE` subscription it creates every missing day from `start_date` through
  **today + 7 days** (`SUBSCRIPTION_LOOKAHEAD_DAYS`), never before the start date and never after the end date.
* **Idempotent.** A unique index on `(subscription_id, delivery_date, order_id)` makes a second creation attempt a no-op, so
  restarts, overlapping runs and manual runs cannot create duplicates.
* **Catch-up.** After downtime the next cycle creates all missed days (it starts from `start_date`/last generated day, not from "today").
* **Single runner.** A lease lock in the `locks` collection stops two scheduler instances working at once; a crashed lease expires by TTL.
* Each day's delivery snapshots the **current** product prices when it is generated, so a price change affects only days generated afterwards.
* Admin can press **Generate deliveries now** (also idempotent) and the dashboard shows when the scheduler last ran.
* A one-time-order repair step re-creates a missing delivery for any confirmed order (defence in depth).

## What an independent day allows
Each day has its own delivery status, employee, payment status and cancellation. Examples:
* Employee rejects Tuesday -> only Tuesday returns to the admin queue.
* Customer skips Thursday: *Skip day* sends a request; the admin approves (that one delivery is cancelled) or rejects.
* Payment is tracked per day; unpaid delivered days feed the *Outstanding* figures.

## Pause, resume, edit
* **Pause**: open deliveries from tomorrow onward are cancelled (today's delivery is unaffected) and generation stops. **Resume** re-opens the deliveries that the pause cancelled (from today on) and generates any that are missing.
* **Edit** (admin): quantities, time, end date. Applies to open deliveries from **tomorrow** onward; today's and completed days keep their original quantity, time and price.

## Cancelling a subscription
Policy comes from the setting *Subscription cancellation takes effect* (`NEXT_DAY` default, or `IMMEDIATE`), and the
admin can choose per case.
* **Next day**: today's delivery still happens; every delivery from tomorrow is cancelled and generation stops.
* **Immediate**: all open deliveries are cancelled now.
* Completed deliveries are never altered. Customers' requests to cancel an active subscription go to the admin for approval; `PENDING_APPROVAL` ones cancel immediately.

## Operations checklist
* `systemctl status laadli-scheduler` should be `active (running)`; the admin dashboard shows "Delivery scheduler last ran ...".
* If the scheduler was down, just start it - missed days are generated automatically.
* `python -m app.scheduler.runner --once` runs one cycle from cron or a shell.
