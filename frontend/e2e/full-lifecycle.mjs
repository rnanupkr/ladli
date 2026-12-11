import { mkdirSync as __mk } from "fs"; __mk("/tmp/laadli-shots", { recursive: true });
import { chromium } from "playwright";
import fs from "fs";
import { englishPage, guestOrder, staffLogin } from "./helpers.mjs";
const BASE = "http://127.0.0.1:5173";
const shots = "/tmp/laadli-shots";
const NAME = "Kavita " + Date.now().toString().slice(-6);
const b = await chromium.launch();
const problems = [];
const watch = (p, t) => { p.on("pageerror", (e) => problems.push(`[${t}] ${e.message}`)); p.on("response", (r) => { if (r.status() >= 400 && r.status() !== 401) problems.push(`[${t}] ${r.status()} ${r.request().method()} ${r.url()}`); }); };
const step = (s) => console.log("•", s);

const g = await englishPage(b, { viewport: { width: 420, height: 900 } }); watch(g, "guest");
await guestOrder(g, BASE, { items: [[/quality 2/i, 1]], name: NAME, mobile: "9822233344", house: "22", street: "Mansarovar", floor: "1" });
step("guest order placed");
// payment: UPI number + photo (a tiny valid PNG)
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
fs.writeFileSync("/tmp/laadli-shots/shot.png", png);
await g.getByText(/other ways to tell us you paid/i).click();
await g.getByPlaceholder(/412345678901/).fill("UTR" + Date.now());
await g.getByRole("button", { name: /send upi number/i }).click();
await g.getByText(/we will check your payment soon/i).first().waitFor({ timeout: 6000 });
step("guest sent the UPI number");
if (await g.locator("input[type=file]").count()) {
  if (!(await g.locator("input[type=file]").isVisible())) await g.getByText(/other ways to tell us you paid/i).click();
  await g.setInputFiles("input[type=file]", "/tmp/laadli-shots/shot.png");
  await g.getByRole("button", { name: /^send photo$/i }).click();
  await g.getByText(/photo sent/i).first().waitFor({ timeout: 6000 });
  step("guest sent the payment photo");
}
const track = await g.locator('a[href*="/track/"]').first().getAttribute("href");

// tracking page in another tab
const t = await englishPage(b, { viewport: { width: 420, height: 900 } }); watch(t, "track");
await t.goto(BASE + track); await t.getByText(/LE-\d{4}-\d+/).first().waitFor();
await t.screenshot({ path: `${shots}/10-track.png`, fullPage: true });
step("tracking page ok");

const a = await englishPage(b, { viewport: { width: 1440, height: 900 } }); watch(a, "admin");
a.on("dialog", (d) => d.accept());
await staffLogin(a, BASE, "9000000001", "Laadli@Dev123");
await a.goto(BASE + "/admin/payments");
const card = a.locator(".card", { hasText: NAME }).first();
await card.getByRole("button", { name: /^money received$/i }).click();
await a.screenshot({ path: `${shots}/11-verify.png` });
await a.getByRole("button", { name: /yes, money received/i }).click();
await a.getByText(/marked: money received/i).first().waitFor({ timeout: 5000 });
step("payment checked");
await a.goto(BASE + "/admin/approvals");
await a.locator(".card", { hasText: NAME }).first().getByRole("button", { name: /^approve order$/i }).click();
await a.locator("[role=dialog] select").selectOption({ label: "Choose later" });   // the next steps give it by hand
await a.locator("[role=dialog]").getByRole("button", { name: /^yes, approve$/i }).click();
await a.getByText(/order approved/i).first().waitFor({ timeout: 5000 });
step("order approved");
await a.goto(BASE + "/admin/today");
const row = a.locator("tr", { hasText: NAME });
await row.getByRole("button", { name: /^give to$/i }).click();
const dlg = a.locator("[role=dialog]");
await dlg.locator("option", { hasText: "Ramesh Kumar" }).waitFor({ state: "attached" });
const emp001 = (await dlg.locator("option").allTextContents()).find((o) => o.includes("Ramesh Kumar"));
await dlg.locator("select").selectOption({ label: emp001 });
await dlg.getByRole("button", { name: /give to this person/i }).click();
await a.getByText(/delivery\(ies\) given/i).first().waitFor({ timeout: 5000 });
step("given to EMP001");

const e = await englishPage(b, { viewport: { width: 400, height: 860 } }); watch(e, "employee");
await staffLogin(e, BASE, "EMP001", "Laadli@Dev123");
await e.goto(BASE + "/employee/deliveries");
const mine = e.locator("article", { hasText: NAME }).first();
await mine.waitFor();
await e.screenshot({ path: `${shots}/12-emp-assigned.png`, fullPage: true });
// reject needs a reason
await mine.getByRole("button", { name: /^reject$/i }).click();
await e.getByRole("button", { name: /reject delivery/i }).click();
await e.getByText(/please give a reason/i).waitFor();
step("employee reject needs a reason");
await e.locator("[role=dialog]").getByRole("button", { name: /^cancel$/i }).click();
await mine.getByRole("button", { name: /^accept$/i }).click();
await mine.getByRole("button", { name: /mark delivered/i }).click();
await e.getByRole("button", { name: /yes, delivered/i }).click();
await e.getByText(/marked as delivered/i).first().waitFor({ timeout: 5000 });
step("employee completed delivery");
await e.goto(BASE + "/employee/completed"); await e.getByText(NAME).first().waitFor();
await e.screenshot({ path: `${shots}/13-emp-completed.png`, fullPage: true });
await a.goto(BASE + "/admin/today"); await a.locator("tr", { hasText: NAME }).getByText(/delivered/i).first().waitFor();
await a.screenshot({ path: `${shots}/14-admin-delivered.png`, fullPage: true });
step("admin sees delivered");
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await b.close();
