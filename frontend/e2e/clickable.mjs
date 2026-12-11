// Number cards and list cards open the thing they talk about.
import { chromium } from "playwright";
import { englishPage, staffLogin } from "./helpers.mjs";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
const b = await chromium.launch(); const problems = [];
const check = (ok, msg) => { if (!ok) throw new Error("FAILED: " + msg); console.log("ok -", msg); };
const watch = (p, who) => { p.on("pageerror", (e) => problems.push(`${who}: ${e.message}`)); p.on("response", (r) => { if (r.status() >= 400 && ![401, 404].includes(r.status())) problems.push(`${who}: ${r.status()} ${r.url()}`); }); };

const a = await englishPage(b, { viewport: { width: 1440, height: 900 } }); watch(a, "admin");
await staffLogin(a, BASE, "9000000001", "Laadli@Dev123");

// summary cards link to the right list
await a.goto(BASE + "/admin/dashboard");
await a.locator("a", { hasText: "Delivered" }).first().click();
await a.waitForURL(/\/admin\/today\?status=DELIVERED/);
check(await a.locator("select").filter({ hasText: "Delivered" }).first().inputValue().then((v) => v === "DELIVERED").catch(() => false), "Delivered card opens today's list filtered to delivered");
await a.goto(BASE + "/admin/dashboard");
await a.locator("a", { hasText: "Money due" }).first().click();
await a.waitForURL(/payment_status=UNPAID/);
check(true, "Money due card opens the unpaid deliveries");

// today's list: cards on the page filter, rows open details
await a.goto(BASE + "/admin/today"); await a.waitForTimeout(800);
await a.getByRole("button", { name: /^Not given yet/ }).first().click(); await a.waitForTimeout(700);
check(await a.locator("select").filter({ hasText: "Not given yet" }).first().inputValue() === "no", "'Not given yet' number card filters the list");
await a.getByRole("button", { name: /^Deliveries today/ }).first().click(); await a.waitForTimeout(700);
const row = a.locator("tbody tr").first(); await row.waitFor();
await row.locator("td").nth(1).click();
await a.locator("[role=dialog]").first().waitFor();
check(true, "clicking a row opens the delivery details");
await a.keyboard.press("Escape"); await a.waitForTimeout(300);

// delivery staff: 'in hand' opens the person, and the list inside opens each delivery
await a.goto(BASE + "/admin/employees"); await a.waitForTimeout(800);
const busy = a.locator("tbody tr").filter({ has: a.locator("button.bg-amber-100") }).first();
check(await busy.count() === 1, "someone has deliveries in hand");
await busy.locator("button.bg-amber-100").click();
const dlg = a.locator("[role=dialog]").first(); await dlg.getByText(/deliveries in hand/i).first().waitFor();
await dlg.locator("#emp-hand li").first().click();
await a.locator("[role=dialog]").nth(1).waitFor();
check(true, "an in-hand delivery opens its details");
await a.screenshot({ path: "/tmp/laadli-shots/click-01-inhand.png" });
await a.keyboard.press("Escape"); await a.keyboard.press("Escape");

// payments card opens the order
await a.goto(BASE + "/admin/payments?status="); await a.waitForTimeout(900);
const pc = a.locator(".card.cursor-pointer").first();
if (await pc.count()) { await pc.locator("p").first().click(); await a.locator("[role=dialog]").first().waitFor(); check(true, "a payment card opens the order"); await a.keyboard.press("Escape"); }

// employee: cards on the home screen and the delivery card
const e = await englishPage(b, { viewport: { width: 400, height: 860 } }); watch(e, "employee");
await staffLogin(e, BASE, "EMP001", "Laadli@Dev123");
await e.getByText("Still to deliver").first().click();
await e.waitForURL(/\/employee\/deliveries/); check(true, "employee 'Still to deliver' card opens the list");
const card = e.locator("article").first();
if (await card.count()) { await card.locator("p.text-xl").click(); await e.waitForURL(/\/employee\/deliveries\/[0-9a-f]{24}/); check(true, "employee delivery card opens its details"); }
await e.goto(BASE + "/employee"); await e.getByText("Delivered today").first().click();
await e.waitForURL(/\/employee\/completed\?on=/); check(true, "'Delivered today' opens finished deliveries of today");

// customer
const c = await englishPage(b, { viewport: { width: 400, height: 860 } }); watch(c, "customer");
await c.goto(BASE + "/login");
await c.locator("input[autocomplete=username]").fill("9000000099"); await c.locator("input[type=password]").fill("1234");
await c.locator("form button").last().click(); await c.waitForURL(/\/account/);
await c.getByText("Waiting for approval").first().click();
await c.waitForURL(/\/account\/orders\?status=PENDING_APPROVAL/); check(true, "customer card opens the matching orders");
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await b.close();
