// Delivery staff: new fields, best-person dropdown on approval, employee sees only own work and money by day.
import { mkdirSync } from "fs";
import { chromium } from "playwright";
import { englishPage, guestOrder, staffLogin } from "./helpers.mjs";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
const shots = "/tmp/laadli-shots"; mkdirSync(shots, { recursive: true });
const b = await chromium.launch(); const problems = [];
const check = (ok, msg) => { if (!ok) throw new Error("FAILED: " + msg); console.log("ok -", msg); };
const watch = (p, who) => { p.on("pageerror", (e) => problems.push(`${who}: ${e.message}`)); p.on("response", (r) => { if (r.status() >= 400 && ![401, 404].includes(r.status())) problems.push(`${who}: ${r.status()} ${r.url()}`); }); };
const n = Date.now().toString().slice(-5);
const login = "Tst" + n, NAME = "Dispatch Test " + n;

const a = await englishPage(b, { viewport: { width: 1440, height: 900 } }); watch(a, "admin");
await staffLogin(a, BASE, "9000000001", "Laadli@Dev123");

// 1. add a person with all the new fields (capitals in the ID are turned into small letters)
await a.goto(BASE + "/admin/employees"); await a.getByRole("button", { name: /add person/i }).click();
const form = a.locator("[role=dialog]");
await form.getByLabel(/full name/i).fill("Tester " + n);
await form.getByLabel(/login id/i).fill(login);
await form.getByLabel(/^password/i).fill("7391");
await form.getByLabel(/vehicle/i).selectOption("Scooty");
await form.getByLabel(/can carry/i).fill("4");
await form.getByLabel(/duty starts/i).fill("00:00"); await form.getByLabel(/duty ends/i).fill("23:59");
await form.getByRole("button", { name: /add person/i }).click(); await a.getByText(/delivery person added/i).waitFor();
const row = a.locator("tr", { hasText: "Tester " + n });
await row.waitFor();
check((await row.innerText()).toLowerCase().includes(login.toLowerCase()) && /scooty/i.test(await row.innerText()), "new person is listed with login ID (small letters) and vehicle");
await a.screenshot({ path: `${shots}/emp-01-staff-list.png`, fullPage: true });

// 2. new order -> approve dialog suggests the scooty for a small order
await guestOrder((await englishPage(b, { viewport: { width: 400, height: 860 } })), BASE, { items: [[/quality 1/i, 1]], name: NAME, mobile: "9" + n.padStart(9, "7"), house: "7", street: "Test Street" });
await a.goto(BASE + "/admin/approvals");
await a.locator(".card", { hasText: NAME }).first().getByRole("button", { name: /^approve order$/i }).click();
const dlg = a.locator("[role=dialog]");
const sel = dlg.locator("select").last();
await sel.waitFor();
await a.waitForTimeout(500);
const opts = await sel.locator("option").allTextContents();
console.log(opts);
check(opts.some((o) => /best choice/i.test(o)), "a best choice is marked");
const chosen = await sel.locator("option:checked").textContent();
check(/best choice/i.test(chosen) && /scooty/i.test(chosen), "a scooty is pre-selected for a 1 can order: " + chosen);
await a.screenshot({ path: `${shots}/emp-02-approve-dialog.png` });
await sel.selectOption({ label: opts.find((o) => o.includes("Tester " + n)) });
await dlg.getByLabel(/reason/i).fill("Regular customer");
await dlg.getByRole("button", { name: /^yes, approve$/i }).click();
await a.getByText(/order approved/i).first().waitFor({ timeout: 6000 });
check(true, "order approved and given to the chosen person in one step");

// 3. the person sees it, delivers it, and sees the money
const e = await englishPage(b, { viewport: { width: 400, height: 860 } }); watch(e, "employee");
await staffLogin(e, BASE, login.toUpperCase(), "7391");
await e.goto(BASE + "/employee/deliveries");
const card = e.locator("article", { hasText: NAME }).first(); await card.waitFor();
await card.getByRole("button", { name: /^accept$/i }).click(); await e.getByText(/you took this delivery/i).waitFor();
await card.getByRole("button", { name: /mark delivered/i }).click();
await e.locator("[role=dialog]").getByRole("button", { name: /yes, delivered/i }).click(); await e.getByText(/marked as delivered/i).waitFor();
await e.goto(BASE + "/employee"); await e.waitForTimeout(800);
check(/order value delivered today/i.test(await e.locator("body").innerText()), "home shows today's delivered / pending money");
await e.screenshot({ path: `${shots}/emp-03-home.png`, fullPage: true });
await e.goto(BASE + "/employee/reports"); await e.getByText(/today's money/i).waitFor();
await e.getByText(/deliveries, .* cans/).first().waitFor();
let txt = await e.locator("body").innerText();
if (!txt.includes(NAME)) {  // late in the evening "5 hours from now" is already tomorrow
  const t = new Date(Date.now() + 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
  await e.locator("input[type=date]").first().fill(t); await e.waitForTimeout(800); txt = await e.locator("body").innerText();
}
check(/delivered/i.test(txt) && txt.includes(NAME), "money page lists today's order");
await e.screenshot({ path: `${shots}/emp-04-money.png`, fullPage: true });
await e.locator("input[type=date]").first().fill("2020-01-01");
await e.getByText(/no deliveries on this day/i).waitFor();
check(true, "another date shows its own (empty) list");
await e.goto(BASE + "/employee/profile"); await e.waitForTimeout(500);
const prof = await e.locator("body").innerText();
check(/scooty/i.test(prof) && /duty time/i.test(prof) && /contact number/i.test(prof), "profile shows vehicle, duty time, contact number");

// 4. delivery list dialog also suggests
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await b.close();
