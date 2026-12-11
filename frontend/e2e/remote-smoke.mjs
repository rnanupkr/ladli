// Usage: BASE=http://host:5173 ADMIN_ID=... ADMIN_PW=... node e2e/remote-smoke.mjs
import { chromium } from "playwright";
import { englishPage, staffLogin } from "./helpers.mjs";
const BASE = process.env.BASE, ID = process.env.ADMIN_ID, PW = process.env.ADMIN_PW;
const b = await chromium.launch(); const p = await englishPage(b);
const bad = []; p.on("pageerror", e => bad.push("pageerror " + e.message));
p.on("response", r => { if (r.status() >= 500) bad.push(r.status() + " " + r.url()); });
await p.goto(BASE + "/"); await p.waitForLoadState("networkidle");
console.log("home title:", await p.title());
await staffLogin(p, BASE, ID, PW);
console.log("admin landed on", p.url());
await p.reload(); await p.waitForLoadState("networkidle");
console.log("after reload (session refresh):", p.url());
await p.goto(BASE + "/order"); await p.waitForLoadState("networkidle");
console.log("order page ok:", (await p.locator("h1").first().textContent())?.trim());
await p.screenshot({ path: "/tmp/remote-smoke.png" });
console.log("--- problems ---", bad.length ? bad : "none");
await b.close();
