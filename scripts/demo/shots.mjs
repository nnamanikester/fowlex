/**
 * Retakes the marketing site's product screens (public/marketing/app) from the demo farm that
 * `yarn demo` is running: desktop pages at 1440×900, 2x, saved 2400 wide; phone screens at 390×844,
 * 3x, saved 720 wide; WebP. Then check them by eye before committing.
 *
 *   yarn demo:shots
 */
import { chromium } from "playwright";
import sharp from "sharp";

const BASE = `http://localhost:${process.env.DEMO_PORT ?? "3108"}`;
const OUT = new URL("../../public/marketing/app/", import.meta.url).pathname;
const DESKTOP = {
  overview: "/",
  finance: "/finance",
  sales: "/sales",
  batches: "/batches",
  inventory: "/inventory",
  wallet: "/wallet",
  invoices: "/invoices",
  reports: "/reports",
  customers: "/customers",
};
const PHONE = { "phone-overview": "/", "phone-batches": "/batches", "phone-inventory": "/inventory" };

async function signIn(page) {
  await page.goto(`${BASE}/auth/login`, { waitUntil: "networkidle" });
  await page.fill("input[type=email]", "adaeze@sunrise.test");
  await page.fill("input[type=password]", "sunrise-demo-password");
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.startsWith("/auth"), { timeout: 60_000 });
  await page.waitForTimeout(2500);
  await notNow(page);
}

/** Two-step sign-in can wait: an owner's "Not now". */
async function notNow(page) {
  const button = page.getByRole("button", { name: "Not now" });
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    await page.waitForTimeout(1500);
  }
}

async function save(page, name, width) {
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((n) => n.remove()));
  await page.waitForTimeout(300);
  await sharp(await page.screenshot())
    .resize({ width })
    .webp({ quality: 82 })
    .toFile(`${OUT}${name}.webp`);
  console.log("saved", name);
}

async function visit(page, path) {
  await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 120_000 });
  await page.waitForTimeout(2500);
  await notNow(page);
}

const browser = await chromium.launch();
const desk = await (
  await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
).newPage();
await signIn(desk);
for (const [name, path] of Object.entries(DESKTOP)) {
  await visit(desk, path);
  await save(desk, name, 2400);
}

const phone = await (
  await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  })
).newPage();
await signIn(phone);
for (const [name, path] of Object.entries(PHONE)) {
  await visit(phone, path);
  await save(phone, name, 720);
}
// The simple log a farm hand uses.
await visit(phone, "/log");
const simple = phone.getByRole("button", { name: /simple log/i });
if (await simple.isVisible().catch(() => false)) await simple.click();
await phone.waitForTimeout(2000);
await save(phone, "phone-log", 720);
// Sell now, filled in: 20 birds at ₦8,000, cash.
await visit(phone, "/sales");
await phone.locator(":is(a,button)", { hasText: "Sell now" }).filter({ visible: true }).first().tap();
await phone.getByText("To anyone: no details needed").waitFor();
await phone.locator("button:visible", { hasText: /^20$/ }).first().tap();
const price = phone.getByRole("textbox", { name: /price a bird/i });
await price.tap();
await price.pressSequentially("8000", { delay: 40 });
await phone.keyboard.press("Tab");
await phone.waitForTimeout(800);
// Typing scrolled the sheet: back to its top, so the birds show.
await phone.evaluate(() => {
  const label = [...document.querySelectorAll("[role=dialog] *")].find((el) => el.textContent?.trim() === "Birds");
  label?.scrollIntoView({ block: "start" });
});
await phone.waitForTimeout(600);
await save(phone, "phone-sell", 720);

await browser.close();
