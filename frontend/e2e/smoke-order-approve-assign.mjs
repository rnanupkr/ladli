import { mkdirSync as __mk } from "fs"; __mk("/tmp/laadli-shots", { recursive: true });
import { chromium } from "playwright";
const NAME = "Meera " + Date.now().toString().slice(-6);
const BASE = "http://127.0.0.1:5173";
const shots = "/tmp/laadli-shots";
const browser = await chromium.launch();
const problems = [];
function watch(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") problems.push(`[${tag}] console: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`[${tag}] pageerror: ${e.message}`));
  page.on("response", (r) => { if (r.status() >= 500) problems.push(`[${tag}] ${r.status()} ${r.url()}`); });
}
const step = (s) => console.log("•", s);

// ---------- Guest places an order ----------
const guest = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
watch(guest, "guest");
await guest.goto(BASE + "/order");
await guest.getByRole("button", { name: /increase quality 1/i }).click();
await guest.getByRole("button", { name: /increase quality 1/i }).click();
await guest.getByLabel(/full name/i).fill(NAME);
await guest.getByLabel(/mobile number/i).fill("9811122233");
await guest.getByLabel(/house/i).fill("B-14");
await guest.getByLabel(/street/i).fill("Jagatpura");
await guest.getByLabel(/floor/i).first().fill("3");
await guest.screenshot({ path: `${shots}/01-order-form.png`, fullPage: true });
await guest.getByRole("button", { name: /review order/i }).click();
await guest.getByRole("button", { name: /confirm and place order/i }).click();
await guest.getByText(/order placed|thank you|received/i).first().waitFor({ timeout: 8000 });
step("guest order placed");
await guest.waitForTimeout(800);
await guest.screenshot({ path: `${shots}/02-order-placed.png`, fullPage: true });
const trackLink = await guest.locator('a[href*="/track/"], input[value*="/track/"]').first().evaluate((e) => e.href || e.value).catch(() => null);
step("track link: " + trackLink);

// ---------- Admin ----------
const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
watch(admin, "admin");
await admin.goto(BASE + "/staff");
await admin.getByLabel(/mobile, email or employee code/i).fill("9000000001");
await admin.getByLabel(/^password/i).fill("Laadli@Dev123");
await admin.getByRole("button", { name: /sign in/i }).click();
await admin.waitForURL(/\/admin\/today/, { timeout: 8000 });
step("admin landed on " + admin.url());
await admin.waitForTimeout(800);
await admin.screenshot({ path: `${shots}/03-admin-today.png`, fullPage: true });
for (const [path, label] of [["dashboard","Dashboard"],["approvals","Pending approvals"],["orders","Order management"],["future","Future deliveries"],["assignment","Delivery assignment"],["subscriptions","Subscriptions"],["payments","Payments"],["employees","Employees"],["customers","Customers"],["products","Products & pricing"],["reports","Reports"],["settings","Settings"],["audit","Audit log"]]) {
  await admin.goto(`${BASE}/admin/${path}`);
  await admin.getByRole("heading", { name: label, exact: false }).first().waitFor({ timeout: 8000 }).catch(() => problems.push(`admin/${path}: heading "${label}" missing`));
  await admin.waitForTimeout(400);
  await admin.screenshot({ path: `${shots}/admin-${path}.png`, fullPage: true });
}
step("admin pages visited");

// Approve the new order
await admin.goto(BASE + "/admin/approvals");
await admin.getByText(NAME).first().click();
await admin.getByRole("button", { name: /approve without payment/i }).click();
await admin.getByLabel(/reason/i).fill("Regular customer, pay on delivery");
await admin.getByRole("button", { name: /^approve order$/i }).click();
await admin.waitForTimeout(1000);
await admin.screenshot({ path: `${shots}/04-order-approved.png`, fullPage: true });
step("order approved");

// Assign: it is due ~4h from now, so use future/assignment
await admin.goto(BASE + "/admin/assignment");
await admin.waitForTimeout(800);
await admin.screenshot({ path: `${shots}/05-assignment.png`, fullPage: true });
const row = admin.locator("tr", { hasText: NAME });
await row.getByRole("button", { name: /assign/i }).click();
await admin.screenshot({ path: `${shots}/06-assign-dialog.png` });
console.log(await admin.locator('[role=dialog] select option').allTextContents());
await admin.locator('[role=dialog] select').selectOption({ index: 1 });
await admin.locator('[role=dialog]').getByRole("button", { name: /^assign/i }).click();
await admin.waitForTimeout(1000);
step("assigned");

// ---------- Employee ----------
const emp = await (await browser.newContext({ viewport: { width: 400, height: 860 } })).newPage();
watch(emp, "employee");
await emp.goto(BASE + "/staff");
await emp.getByLabel(/mobile, email or employee code/i).fill("EMP001");
await emp.getByLabel(/^password/i).fill("Laadli@Dev123");
await emp.getByRole("button", { name: /sign in/i }).click();
await emp.waitForURL(/\/employee/, { timeout: 8000 });
await emp.screenshot({ path: `${shots}/07-employee-home.png`, fullPage: true });
await emp.goto(BASE + "/employee/deliveries");
await emp.waitForTimeout(800);
await emp.screenshot({ path: `${shots}/08-employee-deliveries.png`, fullPage: true });
for (const p of ["completed", "rejected", "reports", "profile"]) { await emp.goto(`${BASE}/employee/${p}`); await emp.waitForTimeout(500); await emp.screenshot({ path: `${shots}/emp-${p}.png`, fullPage: true }); }
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await browser.close();
