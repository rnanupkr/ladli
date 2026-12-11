import { mkdirSync } from "fs"; mkdirSync("/tmp/laadli-shots/m", { recursive: true });
// Phone-size audit: horizontal overflow, small tap targets, <16px inputs (iOS zoom), clipped elements.
// Usage: BASE=http://127.0.0.1:5173 node e2e/mobile-audit.mjs [width]
import { chromium } from "playwright";
import { staffLogin } from "./helpers.mjs";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
const W = Number(process.argv[2] || 390), H = 844;
const b = await chromium.launch();
const ctx = async () => { const c = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" }); await c.addInitScript((l) => localStorage.setItem("le_lang", l), process.env.LANG_UI || "hi"); return c; };
const results = [];

async function audit(p, name) {
  await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(400);
  const r = await p.evaluate(() => {
    const vw = window.innerWidth, out = { vw, scrollW: document.documentElement.scrollWidth, overflowing: [], small: [], bigInput: [], tinyText: 0, tables: [...document.querySelectorAll("table")].filter((t) => getComputedStyle(t).display === "table" && t.getBoundingClientRect().width > 0).length };
    const vis = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0; };
    const desc = (e) => (e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " " + (e.getAttribute("aria-label") || e.textContent || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 28));
    for (const e of document.querySelectorAll("body *")) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.right > vw + 1 && !e.closest("table, .overflow-x-auto, .snap-row, [data-scroll], [aria-hidden=true]")) out.overflowing.push(desc(e) + ` (right=${Math.round(r.right)})`);
    }
    for (const e of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [role=button], summary")) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect();
      const isInline = e.tagName === "A" && getComputedStyle(e).display === "inline" && e.closest("p, li");
      if ((r.height < 40 || r.width < 40) && !isInline && !(e.type === "checkbox" || e.type === "radio")) out.small.push(desc(e) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && parseFloat(getComputedStyle(e).fontSize) < 16) out.bigInput.push(desc(e));
    }
    for (const e of document.querySelectorAll("p, span, td, th, label, a, button, li")) { if (e.children.length === 0 && vis(e) && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 11.5) { out.tinyText++; (out.tinyList ||= []).push(desc(e) + " " + getComputedStyle(e).fontSize); } }
    return out;
  });
  await p.screenshot({ path: `/tmp/laadli-shots/m/${name.replace(/[^a-z0-9]+/gi, "_")}.png`, fullPage: true });
  results.push({ name, ...r });
}
const login = (p, id, pw) => staffLogin(p, BASE, id, pw);
const visit = async (p, path) => { await p.goto(BASE + path); await audit(p, path); };

// public
let p = await (await ctx()).newPage();
for (const path of ["/", "/products", "/order", "/track", "/contact", "/help", "/login", "/register", "/staff", "/nope"]) await visit(p, path);
// customer (dev OTP)
if (!process.env.SKIP_CUST) {
const cust = await (await ctx()).newPage();
await cust.goto(BASE + "/login"); await cust.locator("input[autocomplete=username]").fill(process.env.CUST || "9000000099"); await cust.locator("input[type=password]").fill(process.env.CUST_PW || "1234");
await cust.locator("form button").last().click(); await cust.waitForURL(/\/account/);
for (const path of ["/account", "/account/orders", "/account/subscriptions", "/account/subscriptions/new", "/account/addresses", "/account/profile", "/account/help"]) await visit(cust, path);
}
// admin
const adm = await (await ctx()).newPage(); await login(adm, "9000000001", "Laadli@Dev123");
for (const path of ["", "today", "dashboard", "approvals", "orders", "future", "assignment", "subscriptions", "payments", "employees", "customers", "products", "areas", "instant-order", "instant-customers", "reports", "settings", "audit", "help"]) await visit(adm, "/admin/" + path);
// employee
const emp = await (await ctx()).newPage(); await login(emp, "EMP001", "Laadli@Dev123");
for (const path of ["", "/deliveries", "/completed", "/rejected", "/reports", "/profile", "/help"]) await visit(emp, "/employee" + path);

let bad = 0;
for (const r of results) {
  const issues = [];
  if (r.scrollW > r.vw) issues.push(`HORIZONTAL SCROLL (${r.scrollW}>${r.vw})`);
  if (r.overflowing.length) issues.push(`overflow: ${[...new Set(r.overflowing)].slice(0, 4).join(" | ")}`);
  if (r.small.length) issues.push(`small taps(${r.small.length}): ${[...new Set(r.small)].slice(0, 5).join(" | ")}`);
  if (r.bigInput.length) issues.push(`inputs<16px(${r.bigInput.length})`);
  if (r.tinyText) issues.push(`tiny text(${r.tinyText})`);
  if (r.tables) issues.push(`unstacked tables(${r.tables})`);
  if (issues.length) bad++;
  console.log(`${issues.length ? "✗" : "✓"} ${r.name}${issues.length ? "\n    " + issues.join("\n    ") : ""}`);
}
console.log(`\n${results.length - bad}/${results.length} pages clean at ${W}px`);
await b.close();
