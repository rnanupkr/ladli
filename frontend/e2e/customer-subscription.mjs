import { mkdirSync as __mk } from "fs"; __mk("/tmp/laadli-shots", { recursive: true });
// Registered-customer journey: registration -> daily water request -> admin approval -> daily deliveries.
import { chromium } from "playwright";
import { englishPage, staffLogin } from "./helpers.mjs";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
const shots = "/tmp/laadli-shots";
const MOBILE = "98" + Date.now().toString().slice(-8);
const b = await chromium.launch(); const problems = [];
const watch = (p, t) => { p.on("pageerror", (e) => problems.push(`[${t}] ${e.message}`)); p.on("response", (r) => { if (r.status() >= 400 && r.status() !== 401) problems.push(`[${t}] ${r.status()} ${r.request().method()} ${r.url()}`); }); };
const step = (s) => console.log("•", s);

const c = await englishPage(b, { viewport: { width: 1280, height: 900 } }); watch(c, "customer");
await c.goto(BASE + "/register");
await c.getByLabel(/your name/i).fill("Sunita Rao");
await c.getByLabel(/mobile number/i).fill(MOBILE);
if (await c.locator("input[type=password]").count()) {
  await c.getByLabel(/^password/i).fill("1234");
  await c.getByLabel(/confirm password/i).fill("1234");
  await c.getByRole("button", { name: /^create account$/i }).click();
} else {
  await c.getByRole("button", { name: /send otp/i }).click();
  await c.getByText("DEVELOPMENT MODE", { exact: true }).waitFor();
  await c.getByRole("button", { name: /^fill$/i }).click();
  await c.getByRole("button", { name: /^create account$/i }).click();
}
await c.waitForURL(/\/account/); step("registered, landed " + c.url());
await c.goto(BASE + "/account/subscriptions/new");
await c.getByRole("button", { name: /increase quality 1/i }).waitFor();
const areaGroup = c.getByRole("radiogroup", { name: /your area/i });
if (await areaGroup.count()) await areaGroup.locator("label").first().click();
await c.getByRole("button", { name: /increase quality 1/i }).click();
await c.getByLabel(/house number/i).fill("7"); await c.getByLabel(/street/i).fill("Vaishali Nagar"); await c.locator('label:has(input[value="Ground"])').click();
await c.getByRole("button", { name: /start daily water/i }).click();
await c.waitForURL(/subscriptions\/[0-9a-f]{24}/, { timeout: 8000 }).catch(async () => { await c.screenshot({ path: `${shots}/sub-fail.png`, fullPage: true }); throw new Error("subscription not created; see sub-fail.png"); });
await c.screenshot({ path: `${shots}/20-sub-pending.png`, fullPage: true }); step("daily water requested");

const a = await englishPage(b, { viewport: { width: 1440, height: 900 } }); watch(a, "admin");
await staffLogin(a, BASE, "9000000001", "Laadli@Dev123");
await a.goto(BASE + "/admin/subscriptions");
await a.locator("tr", { hasText: "Sunita Rao" }).first().click();
await a.getByRole("button", { name: /^approve daily water$/i }).click();
await a.getByRole("dialog", { name: /approve daily water/i }).getByRole("button", { name: /^yes, approve$/i }).click();
await a.getByText(/daily water approved/i).first().waitFor({ timeout: 6000 }); step("daily water approved");
await a.waitForTimeout(800); await a.screenshot({ path: `${shots}/21-sub-active-admin.png`, fullPage: true });
await c.reload(); await c.getByText(/daily deliveries/i).waitFor();
const rows = await c.locator("tbody tr").count(); step(`customer sees ${rows} generated daily deliveries`);
if (rows < 5) problems.push("expected >=5 daily deliveries (7-day lookahead)");
await c.screenshot({ path: `${shots}/22-sub-active-customer.png`, fullPage: true });
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await b.close();
