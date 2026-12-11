// Mobile fields take digits only; "See my order" finds orders by any part of the order number.
import { mkdirSync } from "fs";
import { chromium } from "playwright";
import { englishPage } from "./helpers.mjs";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
mkdirSync("/tmp/laadli-shots", { recursive: true });
const b = await chromium.launch(); const problems = [];
const check = (ok, msg) => { if (!ok) throw new Error("FAILED: " + msg); console.log("ok -", msg); };
const p = await englishPage(b, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
p.on("pageerror", (e) => problems.push(e.message));
p.on("response", (r) => { if (r.status() >= 400 && r.status() !== 401) problems.push(`${r.status()} ${r.url()}`); });

// phone boxes
await p.goto(BASE + "/order");
await p.getByRole("button", { name: /^next/i }).waitFor();
const areas = p.getByRole("radiogroup", { name: /your area/i });
if (await areas.count()) { await areas.locator("label").first().click(); await p.getByRole("button", { name: /^next/i }).click(); }
await p.getByRole("button", { name: /increase quality 1/i }).click();
await p.getByRole("button", { name: /^next/i }).click();
const mob = p.getByLabel(/mobile number/i);
await mob.pressSequentially("98ab76-x54 3210999");
check(await mob.inputValue() === "9876543210", "order form: letters and extra digits are not accepted");
await mob.fill("+91 98765 43210");
check(await mob.inputValue() === "9876543210", "order form: +91 and spaces are removed");
await p.goto(BASE + "/login");
const lm = p.locator("form input[type=tel]").first();
if (await lm.count()) { await lm.pressSequentially("abc12x34"); check(await lm.inputValue() === "1234", "login/register: digits only"); }

// find an order by part of its number
const found = await (await p.request.get(BASE + "/api/public/orders/search?q=000")).json();
const one = found.data[0].order_ref;
const tail = one.replace(/\D/g, "").slice(-6);
await p.goto(BASE + "/track");
const box = p.getByLabel(/order number or link/i);
await box.fill(one.slice(-4)); // very common ending: possibly several
await p.getByRole("button", { name: /see order/i }).click();
await p.waitForTimeout(1200);
const listed = await p.getByRole("link", { name: /^LE-/ }).count();
console.log("matches for last 4 characters:", listed || "(opened directly)");
if (listed > 1) { await p.screenshot({ path: "/tmp/laadli-shots/50-track-list.png", fullPage: true }); await p.getByRole("link", { name: /^LE-/ }).first().click(); }
await p.getByRole("heading", { name: /^Order LE-/ }).waitFor({ timeout: 8000 });
await p.screenshot({ path: "/tmp/laadli-shots/51-track-status.png", fullPage: true });
check(await p.getByText(/only to see the order/i).count() === 1, "status page opened from the number is view-only");
check(await p.getByRole("button", { name: /cancel/i }).count() === 0, "no cancel button there");
// several matches: all are listed and each can be opened
await p.goto(BASE + "/track");
await p.getByLabel(/order number or link/i).fill("000");
await p.getByRole("button", { name: /see order/i }).click();
await p.getByText(/orders found/i).waitFor();
const n = await p.getByRole("link", { name: /^LE-/ }).count();
check(n > 1, `several matches are listed (${n})`);
await p.screenshot({ path: "/tmp/laadli-shots/50-track-list.png", fullPage: true });
await p.getByRole("link", { name: /^LE-/ }).nth(1).click();
await p.getByRole("heading", { name: /^Order LE-/ }).waitFor();
check(true, "clicking a listed order opens its status page");
// a full number opens straight away
await p.goto(BASE + "/track");
await p.getByLabel(/order number or link/i).fill(one.toLowerCase());
await p.getByRole("button", { name: /see order/i }).click();
await p.getByRole("heading", { name: new RegExp("^Order " + one) }).waitFor({ timeout: 8000 });
check(true, "full order number opens the status page");
// not found
await p.goto(BASE + "/track");
await p.getByLabel(/order number or link/i).fill("ZZZ999");
await p.getByRole("button", { name: /see order/i }).click();
await p.getByText(/no order found/i).waitFor();
check(true, "unknown number says no order found");
console.log("--- problems ---\n" + (problems.join("\n") || "none"));
await b.close();
