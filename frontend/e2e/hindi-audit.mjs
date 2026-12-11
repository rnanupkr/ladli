// Lists English words still visible when the app is in Hindi (phone size).
// Usage: BASE=http://127.0.0.1:5173 node e2e/hindi-audit.mjs [public|customer|admin|employee ...]
// Needs the local demo data (seed_dev): admin 9000000001 / employee EMP001, password Laadli@Dev123; customer 9000000099 / 1234 (password login).
import { chromium } from "playwright";
const BASE = process.env.BASE || "http://127.0.0.1:5173";
const areas = process.argv.slice(2).length ? process.argv.slice(2) : ["public", "customer", "admin", "employee"];
// Brand names, codes and data typed in by people (names, product names) are fine in English.
const OK = /^(WhatsApp|UPI|GPay|PhonePe|Paytm|LAADLI|ENTERPRISES|English|OTP|PIN|CSV|QR|LE-[\w-]+|SUB-[\w-]+|EMP\d+|Jaipur|Quality.*|Laadli.*|Rajasthan|AM|PM|Rs|INR|Email|email|ID|Ground|Excel|\(Excel\)|https?:.*)$/;
const b = await chromium.launch();
const ctx = async () => {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await c.addInitScript(() => localStorage.setItem("le_lang", "hi"));
  return c;
};
const report = {};
async function scan(p, name) {
  await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(500);
  const words = await p.evaluate((okSrc) => {
    const ok = new RegExp(okSrc);
    const out = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const el = n.parentElement;
      if (!el || el.closest("[data-raw], script, style, [lang=en]")) continue;
      const s = getComputedStyle(el); if (s.display === "none" || s.visibility === "hidden" || el.getClientRects().length === 0) continue;
      const text = n.textContent.trim();
      if (!/[A-Za-z]{3,}/.test(text)) continue;
      if (ok.test(text)) continue;
      // Hindi sentences may contain brand words such as UPI or WhatsApp.
      if (/[\u0900-\u097F]/.test(text) && (text.match(/[A-Za-z][A-Za-z.]+/g) || []).every((w) => ok.test(w) || w === "Language")) continue;
      out.add(text.slice(0, 80));
    }
    for (const el of document.querySelectorAll("[placeholder], [aria-label], [title]")) {
      for (const a of ["placeholder", "aria-label", "title"]) { const v = el.getAttribute(a); if (v && /[A-Za-z]{3,}/.test(v) && !/[\u0900-\u097F]/.test(v) && !ok.test(v) && !el.closest("[data-raw]")) out.add(`@${a}: ${v.slice(0, 60)}`); }
    }
    return [...out];
  }, OK.source);
  report[name] = words;
}
const visit = async (p, path) => { await p.goto(BASE + path); await scan(p, path); };
const staff = async (p, id) => { await p.goto(BASE + "/staff"); await p.locator("input[autocomplete=username]").fill(id); await p.locator("input[type=password]").fill("Laadli@Dev123"); await p.locator("form button").last().click(); await p.waitForURL(/\/(admin|employee)/); };

if (areas.includes("public")) {
  const p = await (await ctx()).newPage();
  for (const path of ["/", "/products", "/order", "/order?type=subscription", "/track", "/contact", "/help", "/login", "/register", "/staff", "/nope"]) await visit(p, path);
}
if (areas.includes("customer")) {
  const p = await (await ctx()).newPage();
  await p.goto(BASE + "/login");
  await p.locator("form input:not([type=radio])").first().waitFor();
  const pw = await p.locator("input[type=password]").count();
  if (pw) { await p.locator("input[autocomplete=username]").fill(process.env.CUST || "9000000099"); await p.locator("input[type=password]").fill(process.env.CUST_PW || "1234"); await p.locator("form button[type=submit], form button").last().click(); }
  await p.waitForURL(/\/account/, { timeout: 15000 }).catch(() => console.log("(customer login skipped)"));
  if (p.url().includes("/account")) for (const path of ["/account", "/account/orders", "/account/subscriptions", "/account/subscriptions/new", "/account/addresses", "/account/profile", "/account/help"]) await visit(p, path);
}
if (areas.includes("admin")) {
  const p = await (await ctx()).newPage(); await staff(p, "9000000001");
  for (const path of ["", "/today", "/dashboard", "/approvals", "/orders", "/future", "/assignment", "/subscriptions", "/payments", "/employees", "/customers", "/products", "/areas", "/instant-order", "/instant-customers", "/reports", "/settings", "/audit", "/help"]) await visit(p, "/admin" + path);
}
if (areas.includes("employee")) {
  const p = await (await ctx()).newPage(); await staff(p, "EMP001");
  for (const path of ["", "/deliveries", "/completed", "/rejected", "/reports", "/profile", "/help"]) await visit(p, "/employee" + path);
}
let total = 0;
for (const [page, words] of Object.entries(report)) { if (!words.length) continue; total += words.length; console.log(`\n${page}`); for (const w of words) console.log(`   ${w}`); }
console.log(`\n${total} English text(s) left on ${Object.keys(report).length} pages`);
await b.close();
