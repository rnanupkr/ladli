# Administrator guide

Sign in at `https://<your-domain>/staff` with your mobile number, username or email - the same password works for all of them. (Set a username when creating the admin, or later with `docker compose run --rm api python -m scripts.set_username admin <mobile> <username>`.) You land on **Today's deliveries**.

## A normal day
1. **Today's deliveries** - everything due today, with counters (unassigned / assigned / completed / total cans) and totals by quality and by employee.
   * Filter by date, customer, mobile, colony, employee, quality, assigned/unassigned, status, one-time/subscription and payment status.
   * Switch between **table** and **card** view (cards are friendlier on a phone).
   * Tick one or many rows and press **Assign to employee** (or use **Assign / Reassign** on a row). Reassigning keeps the history.
   * **Details** shows the assignment history (including who rejected it and why), lets you cancel the delivery or record a payment.
2. **Pending approvals** - new one-time orders. Open an order to see items, address, schedule and payments.
   * **Payment submitted?** Check your bank/UPI app for a credit of the exact amount, press **Verify**, confirm the amount, then **Confirm order**.
   * **Not paid yet but you trust the customer?** **Approve without payment** -> choose *Credit* or *Pay on delivery* and type a reason. The order is confirmed but stays **unpaid** in all reports.
   * **Reject** needs a reason. **Modify schedule** lets you override the 4-hour rule and the booking horizon.
3. **Delivery assignment** - the same queue pre-filtered to *unassigned*, including deliveries an employee rejected (their reason is shown).
4. **Future deliveries** - upcoming days; assign ahead of time.

## Payments
Payments with status *Submitted* wait for you. Screenshots are only a hint - **verify against your bank statement**. A reference
number already used on another verified order is refused. *Reject* sends the customer back to pay again. After delivery, unpaid
orders can be settled with **Record payment** (cash/UPI/bank). *Mark refunded* records a refund you have paid out yourself.

## Cancellations
Customers can request cancellation of confirmed orders, subscriptions or single subscription days. They appear on the dashboard,
in Orders (filter *Cancellation requested*) and in Subscriptions. Approve or reject (with a note).

## Subscriptions
Approve a request (optionally changing the start date); daily deliveries are created automatically for the next 7 days and extended daily.
You can **edit** quantity/time/end date, **pause**/**resume**, or **cancel** ("from tomorrow" keeps today's delivery; "immediately" cancels all open ones).
If the dashboard says the scheduler never ran, ask your technical contact to start the `laadli-scheduler` service; press *Generate deliveries now* meanwhile.

## Staff attendance and salary (admin only)
Open **Staff attendance** (also reachable from the Employees page). Salary and other private details are shown **only here**; delivery assignment screens never show them.
* **Mark today**: one page lists everyone, all set to *Present* (anyone with a leave is set to *Absent*). Tap *Present / Half day / Absent*, or *Came at* to type the arrival time (it starts at the current time). The page says how many minutes late the person is and suggests *Full day* (up to 60 minutes late, configurable) or *Half day*; you choose. Press **Save attendance**.
* **Change a past day**: pick the date, change, save. You are asked **twice** to confirm. Future days cannot be marked.
* **Leaves**: write a leave in a few taps (person, from, to, reason). The reason appears on that day's attendance and in reports. Works for future leaves, past leaves and today's absentees. Leaves are unpaid.
* **Days off**: choose weekly off days (default none: all 7 days work) and add holidays. Holidays and weekly offs are **paid** and are not counted as working days.
* **Who came** shows who was present/half day/absent/on leave; and **One person** shows one person's month (days worked, leaves with reasons) or one particular day.
* **Staff salary**: monthly salary / working days in the month = one day's pay; each absent day is deducted and each half day counts half. Days that nobody marked in a finished month are treated as worked, and the screen warns you. Salary can be paid only after the month has ended. Press **Mark paid**, choose *Cash / UPI / Bank / Other*, add a reference and confirm. A month cannot be paid twice (the system refuses a second payment). A wrong entry can be removed with a reason and two confirmations. Download CSV for records.
* **Employee profile**: monthly salary, duty time, joining and last working day, days with the company, photo.

## Setup screens
* **Employees**: add (mobile, employee code, initial password), edit, set *On leave/Inactive*, deactivate (blocks login at once), reset password. Open a name for workload, completed and rejected history.
* **Customers**: registered and guest customers; see their orders, subscriptions, payments and outstanding balance; deactivate an account if needed.
* **Products & pricing**: names, descriptions, image, price, availability and display order. New prices affect **new orders only**; existing orders keep their price.
* **Settings**: business details, UPI ID/payee (needed for the payment QR), WhatsApp number, 4-hour lead time (240 minutes), 30-day horizon, cancellation cut-off.
* **Reports**: 14 reports with period and filters, downloadable as CSV.
* **Audit log**: who verified/changed/cancelled what and when.

## Good habits
Use a long unique password; never share the admin login; verify every payment against the bank; review *Audit log* after staff changes.
