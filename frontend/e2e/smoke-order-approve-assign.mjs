import { mkdirSync as __mk } from "fs"; __mk("/tmp/laadli-shots", { recursive: true });
import { chromium } from "playwright";
import { englishPage, guestOrder, staffLogin } from "./helpers.mjs";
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
const guest = await englishPage(browser, { viewport: { width: 420, height: 900 } });
watch(guest, "guest");
await guestOrder(guest, BASE, {
  items: [[/quality 1/i, 2]], name: NAME, mobile: "9811122233", house: "B-14", street: "Jagatpura", floor: "3",
  beforeConfirm: () => guest.screenshot({ path: `${shots}/01-order-form.png`, fullPage: true }),
});
step("guest order placed");
await guest.waitForTimeout(800);
await guest.screenshot({ path: `${shots}/02-order-placed.png`, fullPage: true });
const trackLink = await guest.locator('a[href*="/track/"]').first().evaluate((e) => e.href).catch(() => null);
step("track link: " + trackLink);

// ---------- Admin ----------
const admin = await englishPage(browser, { viewport: { width: 1440, height: 900 } });
watch(admin, "admin");
await staffLogin(admin, BASE, "9000000001", "Laadli@Dev123");
step("admin landed on " + admin.url());
await admin.waitForTimeout(800);
await admin.screenshot({ path: `${shots}/03-admin-home.png`, fullPage: true });
for (const [path, label] of [["today","Today's deliveries"],["dashboard","Full summary"],["approvals","New orders to approve"],["orders","All orders"],["future","Upcoming deliveries"],["assignment","Give deliveries to staff"],["subscriptions","Daily water customers"],["payments","Check payments"],["employees","Delivery staff"],["customers","Customers"],["products","Water and prices"],["reports","Accounts"],["settings","Settings"],["audit","Change history"]]) {
  await admin.goto(`${BASE}/admin/${path}`);
  await admin.getByRole("heading", { name: label, exact: false }).first().waitFor({ timeout: 8000 }).catch(() => problems.push(`admin/${path}: heading "${label}" missing`));
  await admin.waitForTimeout(400);
  await admin.screenshot({ path: `${shots}/admin-${path}.png`, fullPage: true });
}
step("admin pages visited");

// Approve the new order without payment (pay later)
await admin.goto(BASE + "/admin/approvals");
await admin.locator(".card", { hasText: NAME }).first().getByRole("button", { name: /^approve order$/i }).click();
await admin.getByLabel(/reason/i).fill("Regular customer, pay on delivery");
await admin.locator("[role=dialog] option", { hasText: "Choose later" }).waitFor({ state: "attached" });
await admin.locator("[role=dialog] select").last().selectOption({ label: "Choose later" });
await admin.getByRole("button", { name: /^yes, approve$/i }).click();
await admin.getByText(/order approved/i).first().waitFor({ timeout: 5000 });
await admin.screenshot({ path: `${shots}/04-order-approved.png`, fullPage: true });
step("order approved");

// Give it to a delivery person (it is due ~4h from now, so it is on the assignment page)
await admin.goto(BASE + "/admin/assignment");
await admin.waitForTimeout(800);
await admin.screenshot({ path: `${shots}/05-assignment.png`, fullPage: true });
const row = admin.locator("tr", { hasText: NAME });
await row.getByRole("button", { name: /^give to$/i }).click();
await admin.screenshot({ path: `${shots}/06-assign-dialog.png` });
await admin.locator('[role=dialog] select option').nth(1).waitFor({ state: 'attached' });
console.log(await admin.locator('[role=dialog] select option').allTextContents());
await admin.locator('[role=dialog] select').selectOption({ index: 1 });
await admin.locator('[role=dialog]').getByRole("button", { name: /give to this person/i }).click();
await admin.getByText(/delivery\(ies\) given/i).first().waitFor({ timeout: 5000 });
step("given to a delivery person");

// ---------- Employee ----------
const emp = await englishPage(browser, { viewport: { width: 400, height: 860 } });
watch(emp, "employee");
await staffLogin(emp, BASE, "EMP001", "Laadli@Dev123");
await emp.screenshot({ path: `${shots}/07-employee-home.png`, fullPage: true });
await emp.goto(BASE + "/employee/deliveries");
await emp.waitForTimeout(800);
await emp.screenshot({ path: `${shots}/08-employee-deliveries.png`, fullPage: true });
for (const p of ["completed", "rejected", "reports", "profile"]) { await emp.goto(`${BASE}/employee/${p}`); await emp.waitForTimeout(500); await emp.screenshot({ path: `${shots}/emp-${p}.png`, fullPage: true }); }
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await browser.close();
