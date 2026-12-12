// Areas with their own prices, and the help pages for each kind of user.  Local dev data only.
import { mkdirSync } from "fs";
import { chromium } from "playwright";
import { englishPage, guestOrder, staffLogin } from "./helpers.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:5173";
const shots = "/tmp/laadli-shots";
mkdirSync(shots, { recursive: true });
const b = await chromium.launch();
const problems = [];
const watch = (p) => {
  p.on("pageerror", (e) => problems.push(e.message));
  p.on("response", (r) => { if (r.status() >= 400 && r.status() !== 401) problems.push(`${r.status()} ${r.url()}`); });
};
const check = (ok, msg) => { if (!ok) throw new Error("FAILED: " + msg); console.log("ok -", msg); };
/** Waits up to 3 s for an input to show the expected value. */
async function hasValue(loc, want) {
  for (let i = 0; i < 30; i++) { if (await loc.inputValue() === want) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
}
const n = Date.now().toString().slice(-4);
const town = `Shastri Nagar ${n}`, village = `Gaon Rampura ${n}`;

// ---- admin: add two areas, one with a different price
const a = await englishPage(b, { viewport: { width: 1280, height: 900 } });
watch(a);
await staffLogin(a, BASE, "9000000001", "Laadli@Dev123");
const products = await (await a.request.get(BASE + "/api/public/products")).json();
const first = products.data[0];
await a.goto(BASE + "/admin/areas");
await a.getByRole("heading", { name: /areas and their prices/i }).waitFor();

async function addArea(name, firstPrice) {
  await a.getByRole("button", { name: /add area/i }).first().click();
  const d = a.locator("[role=dialog]");
  await d.getByLabel(/area name/i).fill(name);
  const box = d.getByLabel(`Price in ${first.name}`);
  check(await box.inputValue() === String(first.price), `new area is prefilled with the normal price ${first.price}`);
  if (firstPrice) await box.fill(String(firstPrice));
  await d.getByRole("button", { name: /^save/i }).click();
  await a.getByText(/area added/i).first().waitFor();
}
await addArea(town, first.price + 5);
await addArea(village);
await a.screenshot({ path: `${shots}/30-areas.png`, fullPage: true });

// Duplicate names are refused with a clear message.
await a.getByRole("button", { name: /add area/i }).first().click();
await a.locator("[role=dialog]").getByLabel(/area name/i).fill(town.toLowerCase());
await a.locator("[role=dialog]").getByRole("button", { name: /^save/i }).click();
await a.getByText(/an area with this name already exists/i).waitFor();
check(true, "duplicate area name is refused");
await a.locator("[role=dialog]").getByRole("button", { name: /cancel/i }).click();

// ---- product form: every area box is prefilled; untouched boxes follow the normal price
await a.goto(BASE + "/admin/products");
await a.getByRole("button", { name: /edit/i }).first().click();
let d = a.locator("[role=dialog]");
check(await d.getByLabel(`Price in ${town}`).inputValue() === String(first.price + 5), "product form shows the area price");
check(await d.getByLabel(`Price in ${village}`).inputValue() === String(first.price), "product form shows the normal price for an area without its own price");
await a.screenshot({ path: `${shots}/31-product-area-prices.png` });
await d.getByRole("button", { name: /cancel/i }).click();
await a.getByRole("button", { name: /add water type/i }).click();
d = a.locator("[role=dialog]");
await d.getByLabel(/price per can/i).fill("55");
check(await hasValue(d.getByLabel(`Price in ${village}`), "55"), "new water type: area boxes follow the normal price");
await d.getByLabel(`Price in ${village}`).fill("60");
await d.getByLabel(/price per can/i).fill("50");
check(await hasValue(d.getByLabel(`Price in ${village}`), "60"), "a changed area box is kept when the normal price changes");
check(await hasValue(d.getByLabel(`Price in ${town}`), "50"), "other area boxes follow the new normal price");
await d.getByRole("button", { name: /cancel/i }).click();

// ---- guest order in the area with the different price
const g = await englishPage(b, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
watch(g);
await guestOrder(g, BASE, {
  items: [[/quality 1/i, 2]], area: town, name: "Area Tester", mobile: "98765" + n.padStart(5, "0"), house: "7", street: "Main road",
  beforeConfirm: async () => {
    await g.getByText(town).first().waitFor();
    await g.screenshot({ path: `${shots}/32-order-review-area.png`, fullPage: true });
  },
});
const cost = 2 * (first.price + 5);
const total = `₹${Number.isInteger(cost) ? cost : cost.toFixed(2)}`; // whole rupees have no ".00"
check(await g.getByText(total).count() > 0, `order uses the area price (total ${total})`);

// ---- turn the test areas off again; they disappear for customers
await a.goto(BASE + "/admin/areas");
for (const name of [town, village]) {
  await a.locator(".card", { hasText: name }).getByRole("button", { name: /change name or prices/i }).click();
  await a.locator("[role=dialog]").getByLabel(/we deliver to this area now/i).uncheck();
  await a.locator("[role=dialog]").getByRole("button", { name: /^save/i }).click();
  await a.getByText(/area saved/i).first().waitFor();
  await a.locator("[role=dialog]").waitFor({ state: "detached" });
}
const pub = await (await a.request.get(BASE + "/api/areas")).json();
check(!pub.data.some((x) => x.name === town || x.name === village), "areas turned off are hidden from customers");

// ---- help pages
await g.goto(BASE + "/help");
await g.getByRole("heading", { name: /^help$/i }).waitFor();
check(await g.getByText(/order water/i).count() > 0, "public help (no login) shows the customer topics");
await a.goto(BASE + "/admin/help");
await a.getByRole("heading", { name: /help for the owner/i }).waitFor();
check(true, "admin sees the owner help");
await a.goto(BASE + "/help");
await a.getByRole("link", { name: /open help for the owner/i }).waitFor({ timeout: 5000 });
check(true, "public help offers the owner help to a logged-in admin");

const e = await englishPage(b, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
watch(e);
await staffLogin(e, BASE, "EMP001", "Laadli@Dev123");
await e.goto(BASE + "/employee/help");
await e.getByRole("heading", { name: /help for delivery staff/i }).waitFor();
check(true, "delivery staff see their help");
await e.getByText(/your deliveries/i).first().click();
await e.screenshot({ path: `${shots}/33-employee-help.png`, fullPage: true });

const c = await englishPage(b, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
watch(c);
await c.goto(BASE + "/login");
await c.locator("form input[autocomplete=username], form input[type=tel]").first().fill("9000000099");
await c.locator("form input[type=password]").fill("1234");
await c.locator("form button:not([type=button])").last().click();
await c.waitForURL(/\/account/, { timeout: 10000 });
await c.goto(BASE + "/account/help");
await c.getByRole("heading", { name: /^help$/i }).waitFor();
check(true, "logged-in customer sees the customer help");

// ---- Hindi help on a phone
const h = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await h.addInitScript(() => localStorage.setItem("le_lang", "hi"));
await h.goto(BASE + "/help");
await h.getByRole("heading", { name: "मदद" }).waitFor();
await h.locator("details summary").first().click();
await h.screenshot({ path: `${shots}/34-help-hindi.png`, fullPage: true });
check(true, "help page is in Hindi");

console.log("--- problems ---\n" + (problems.filter((p) => !/\/api\/admin\/areas$/.test(p) || !/409/.test(p)).join("\n") || "none"));
await b.close();
