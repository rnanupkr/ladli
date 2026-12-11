// Shared steps for the browser scripts.  They drive the English screens, so every page starts in English.

export async function englishPage(browser, options = {}) {
  const ctx = await browser.newContext(options);
  await ctx.addInitScript(() => localStorage.setItem("le_lang", "en"));
  return ctx.newPage();
}

export async function staffLogin(page, base, id, password) {
  await page.goto(base + "/staff");
  await page.getByLabel(/mobile number or staff code/i).fill(id);
  await page.getByLabel(/^password/i).fill(password);
  await page.getByRole("button", { name: /^log in$/i }).click();
  await page.waitForURL(/\/(admin|employee)/, { timeout: 10000 });
}

/** Walks the step-by-step order screen.  items: [[/quality 1/i, 2], ...]; floor: "Ground" | "1" ... "5+". */
export async function guestOrder(page, base, { items, name, mobile, house, street, floor = "1", beforeConfirm }) {
  const next = () => page.getByRole("button", { name: /^next/i }).click();
  await page.goto(base + "/order");
  for (const [product, n] of items) for (let i = 0; i < n; i++) await page.getByRole("button", { name: new RegExp(`increase ${product.source}`, "i") }).click();
  await next();
  await page.getByLabel(/your name/i).fill(name);
  await page.getByLabel(/mobile number/i).fill(mobile);
  await next();
  await page.getByLabel(/house number/i).fill(house);
  await page.locator(`label:has(input[value="${floor}"])`).first().click();
  await page.getByLabel(/street/i).fill(street);
  await next();
  await next();
  await page.getByText(/check and confirm/i).waitFor();
  if (beforeConfirm) await beforeConfirm();
  await page.getByRole("button", { name: /confirm order/i }).click();
  await page.getByText(/your order has reached us/i).waitFor({ timeout: 10000 });
}
