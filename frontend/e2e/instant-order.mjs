// The owner takes orders himself: search a saved customer, edit the price, pick a day, choose how it is paid.
import { chromium } from "playwright";
import { englishPage, staffLogin } from "./helpers.mjs";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
const b = await chromium.launch(); const problems = [];
const check = (ok, msg) => { if (!ok) throw new Error("FAILED: " + msg); console.log("ok -", msg); };
const watch = (p, who) => { p.on("pageerror", (e) => problems.push(`${who}: ${e.message}`)); p.on("response", (r) => { if (r.status() >= 400 && ![401, 404].includes(r.status())) problems.push(`${who}: ${r.status()} ${r.url()}`); }); };
const ist = (add = 0) => new Date(Date.now() + add * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const a = await englishPage(b, { viewport: { width: 1440, height: 900 } }); watch(a, "admin");
await staffLogin(a, BASE, "9000000001", "Laadli@Dev123");
await a.goto(BASE + "/admin/instant-order");

// 1. type a name, the matching list appears
const search = a.getByLabel("Search customer");
await search.fill("hari");
const opts = a.getByRole("option");
await opts.first().waitFor();
await a.waitForFunction(() => document.querySelectorAll("[role=option]").length === 3);
check((await opts.count()) === 3, "typing 'hari' lists the 3 Hari Radha Apartment customers");
await search.fill("zzzz"); await a.getByText("No customer found with this name.").waitFor();
check(true, "an unknown name says so");
await search.fill("shubham"); await a.waitForFunction(() => document.querySelectorAll("[role=option]").length === 3);
await opts.filter({ hasText: "2nd floor" }).or(opts.filter({ hasText: "Floor 2" })).first().click();
await a.getByText("2. Which water, how many?").waitFor();
check(await a.getByText("Boring Road").first().isVisible(), "the chosen customer shows the Boring Road region");

// 2. region price is filled; edit the price of the first water; quantity
const price = a.getByLabel(/^Price of /).first();
const regionPrice = await price.inputValue();
check(Number(regionPrice) > 0, `region price ${regionPrice} is filled in`);
await price.fill("33");
await a.getByLabel(/^Cans of /).first().fill("3");
check((await a.locator("p", { hasText: /3 cans/ }).first().innerText()).includes("99"), "total follows the edited price (3 x 33 = 99)");

// 3. day is today by default but can be moved to the future
const day = a.locator("input[type=date]");
check((await day.inputValue()) === ist(), "day is today by default");
await day.fill(ist(2));
check((await day.inputValue()) === ist(2), "day can be changed to a future date");
await day.fill(ist());

// 4. paid on delivery by default
check((await a.getByRole("radio", { name: /Cash on delivery/ }).getAttribute("aria-checked")) === "true", "cash on delivery is the default");
await a.getByRole("radio", { name: /UPI on delivery/ }).click();
await a.getByRole("combobox").last().waitFor();
const who = a.locator("select").filter({ hasText: "Choose later" }).first(); await who.waitFor();
await who.selectOption({ label: "Choose later" });
await a.getByRole("button", { name: /Take order - / }).click();
await a.getByText("Order taken").waitFor({ timeout: 10000 });
const ref = (await a.locator("b[data-raw]").first().innerText()).trim();
check(/^LE-\d{4}-\d{6}$/.test(ref), `order ${ref} created`);
check(await a.getByText("UPI on delivery").first().isVisible(), "the result says UPI on delivery");
await a.getByRole("button", { name: "See this order" }).click();
const dlg = a.locator("[role=dialog]").first(); await dlg.getByText(ref).first().waitFor();
check((await dlg.innerText()).includes("99"), "the order opens and shows 99");
await a.keyboard.press("Escape");

// 5. an already-paid order for a future day
await a.getByRole("button", { name: "Take another order" }).click();
await a.getByLabel("Search customer").fill("library"); await a.getByRole("option").first().click();
await a.getByLabel(/^Cans of /).nth(1).fill("2");
await a.locator("input[type=date]").fill(ist(1));
await a.getByRole("radio", { name: /Already paid/ }).click();
await a.getByLabel("Paid by").selectOption("UPI");
await a.getByRole("button", { name: /Take order - / }).click();
await a.getByText("Order taken").waitFor({ timeout: 10000 });
check(await a.getByText("Already paid").first().isVisible(), "already paid order is settled");

// 6. a new customer from the same page, with region
await a.getByRole("button", { name: "Take another order" }).click();
await a.getByRole("button", { name: "Add new customer" }).click();
const m = a.locator("[role=dialog]").first();
const uniq = "Test Shop " + Date.now().toString().slice(-5);
await m.getByLabel("Customer name").fill(uniq);
await m.getByLabel("Mobile").fill("9898989898");
await m.getByLabel("Address: house, shop or building").fill("Gate 4");
const region = m.getByLabel(/^Region/);
check((await region.locator("option").count()) >= 2, "the form has a region to choose");
await region.selectOption({ label: "Boring Road" });
await m.getByRole("button", { name: "Save" }).click();
await a.getByText("2. Which water, how many?").waitFor();
check(await a.getByText(uniq).first().isVisible(), "new customer is selected right after saving");

// 7. the saved-customers page lists and filters them, and an order shows in the delivery list
await a.goto(BASE + "/admin/instant-customers"); await a.getByText("Library, Nala Par").first().waitFor();
await a.getByPlaceholder("Name, address or mobile").fill("mandir"); await a.waitForTimeout(700);
check((await a.locator("tbody tr").count()) === 1, "customer list search works");
await a.goto(BASE + "/admin/assignment"); await a.waitForTimeout(1000);
check(await a.getByText(ref).count() > 0 || await a.getByText("Hari Radha Apartment").count() > 0, "the instant order is in the list to give to staff");

// 8. phone-size screen: nothing sticks out sideways
const mob = await englishPage(b, { viewport: { width: 375, height: 740 }, isMobile: true }); watch(mob, "mobile");
await staffLogin(mob, BASE, "9000000001", "Laadli@Dev123");
await mob.goto(BASE + "/admin/instant-order"); await mob.getByLabel("Search customer").fill("hari"); await mob.getByRole("option").first().click();
await mob.getByText("5. Who will deliver?").waitFor();
check(await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scrolling on a phone");
await mob.goto(BASE + "/admin/instant-customers"); await mob.getByText("Library, Nala Par").first().waitFor();
check(await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "customer list fits a phone");

await b.close();
if (problems.length) { console.log("PROBLEMS:", [...new Set(problems)]); process.exit(1); }
console.log("INSTANT ORDER OK");
