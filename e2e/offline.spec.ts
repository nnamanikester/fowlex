import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { choose, expenseRow, lagosDaysAgo, ready, settled, watchErrors } from "./helpers";

/**
 * Fowlex on a phone with little signal: it installs like an app, pages opened before still open
 * with none, and what's recorded offline waits on the phone and is sent when the signal is back.
 */

/** A batch of this test's own, `age` days old, in its own house. */
async function batch(page: Page, label: string, age: number) {
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Offline ${label} ${Date.now().toString(36)}`, capacity: 5000 },
    })
  ).json();
  return (await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagosDaysAgo(age),
        breed: "Ross 308",
        delivered: 200,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json()) as { id: string; code: string };
}

/** Signal gone: the browser drops every request and says it's offline. */
async function noSignal(context: BrowserContext, page: Page) {
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
}

/** The header says what's waiting; opening it lists each thing. */
async function waiting(page: Page, label: string) {
  const badge = page.getByRole("button", { name: "No signal: 1 waiting to send" });
  await expect(badge).toBeVisible();
  await badge.click();
  const list = page.getByRole("dialog", { name: "Saved on this phone" }).getByRole("list", { name: "Waiting to send" });
  await expect(list).toContainText(label);
  await page.keyboard.press("Escape");
}

test("the app installs on a phone: its manifest, icons and offline helper load before signing in", async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const request = context.request;
  const base = test.info().project.use.baseURL!;
  const manifest = await (await request.get(`${base}/manifest.webmanifest`)).json();
  expect(manifest).toMatchObject({ name: "Fowlex", display: "standalone", start_url: "/" });
  for (const icon of manifest.icons as { src: string }[])
    expect((await request.get(`${base}${icon.src}`)).headers()["content-type"]).toBe("image/png");
  const sw = await request.get(`${base}/sw.js`);
  expect(sw.status()).toBe(200);
  expect(await sw.text()).toContain("fowlex-pages");
  const offline = await request.get(`${base}/offline`, { maxRedirects: 0 });
  expect(offline.status()).toBe(200);
  await context.close();
});

test("money spent with no signal is kept on the phone and recorded when the signal is back", async ({
  page,
  context,
}, info) => {
  const errors = watchErrors(page);
  const what = `Offline fuel ${info.project.name} ${Date.now().toString(36)}`;
  await page.goto("/expenses");
  const open = page.getByRole("button", { name: "Spend money" }).last();
  await ready(open);
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Spend money" });
  await settled(sheet);
  await sheet.getByRole("radio", { name: "Other expense" }).click();
  await sheet.getByRole("radio", { name: "Transport" }).click();
  await sheet.getByLabel("Amount").fill("1200");
  await sheet.getByLabel("For", { exact: true }).fill(what);

  await noSignal(context, page);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("No signal: saved on this phone. It sends by itself when the signal is back."),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
  await waiting(page, `Spent ₦1,200.00 on ${what}`);

  await context.setOffline(false);
  await expect(page.getByText(`Sent: Spent ₦1,200.00 on ${what}.`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /waiting to send/ })).toHaveCount(0);
  await page.goto("/expenses?view=list");
  await page.getByLabel("Search expenses").fill(what);
  await expect(expenseRow(page, what)).toContainText("₦1,200.00");
  expect(errors).toEqual([]);
});

test("a cash sale, a health record and a stock count made offline all land once the signal is back", async ({
  page,
  context,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const flock = await batch(page, tag, 40);
  const item = await (
    await page.request.post("/api/inventory/items", {
      data: { name: `Offline feed ${tag}`, category: "feed", unit: "bag", unitKg: 25 },
    })
  ).json();
  await page.request.post("/api/inventory/movements", {
    data: { itemId: item.id, type: "opening", paidBy: "cash", quantity: 20, unitCostKobo: 1_800_000 },
  });

  // Sold for cash at the gate.
  await page.goto("/sales");
  const sellNow = page.getByRole("main").getByRole("button", { name: "Sell now" }).first();
  await ready(sellNow);
  await sellNow.click();
  const sale = page.getByRole("dialog", { name: "Sell now" });
  await settled(sale);
  await sale.getByRole("radio", { name: "Per bird" }).click();
  await sale.getByLabel("Price a bird").fill("7000");
  await sale.getByRole("radio", { name: /Cash now/ }).click();
  await noSignal(context, page);
  await sale.getByRole("button", { name: "Sold: ₦7,000 cash" }).click();
  await expect(
    page.getByText("No signal: the sale of 1 bird is saved on this phone. It sends by itself when the signal is back."),
  ).toBeVisible();
  await waiting(page, "Sold 1 bird, paid in cash");
  await context.setOffline(false);
  await expect(page.getByText("Sent: Sold 1 bird, paid in cash.")).toBeVisible({ timeout: 15_000 });

  // A treatment, on the batch's health tab.
  await page.goto(`/batches/${flock.id}?tab=health`);
  const add = page.getByRole("main").getByRole("button", { name: "Add" });
  await ready(add);
  await add.click();
  const health = page.getByRole("dialog", { name: "Record health" });
  await settled(health);
  await health.getByRole("radio", { name: "Medication" }).click();
  await health.getByLabel("Drug").fill("Amprolium");
  await choose(health.getByLabel("Method"), "Drinking water");
  await noSignal(context, page);
  await health.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByText("No signal: Amprolium is saved on this phone. It sends by itself when the signal is back."),
  ).toBeVisible();
  await waiting(page, `Amprolium for ${flock.code}`);
  await context.setOffline(false);
  await expect(page.getByText(`Sent: Amprolium for ${flock.code}.`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("main").getByText("Amprolium").first()).toBeVisible();

  // The feed store counted.
  await page.goto(`/inventory/${item.id}`);
  const countButton = page.getByRole("button", { name: "Count stock" });
  await ready(countButton);
  await countButton.click();
  const count = page.getByRole("dialog", { name: "Count stock" });
  await settled(count);
  await count.getByLabel("Counted (bags)").fill("17");
  await noSignal(context, page);
  await count.getByRole("button", { name: "Save count" }).click();
  await expect(page.getByText(/No signal: "Counted 17 bags of Offline feed/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(`Sent: Counted 17 bags of ${item.name}.`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("main").getByText("17 bags").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe("with the app's offline helper running", () => {
  test.use({ serviceWorkers: "allow" });

  test("a page opened before opens with no signal; one never opened says so plainly", async ({
    page,
    context,
    isMobile,
  }) => {
    test.skip(!process.env.CI, "Runs on the production build, where the helper is switched on");
    test.skip(isMobile, "The helper is the same on a phone; once is enough");
    await page.goto("/log");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // Opened again under the helper, so it keeps this page.
    await page.reload();
    await expect(page.getByRole("button", { name: /^Save log for/ })).toBeVisible();
    await page.waitForFunction(async () => {
      const cache = await caches.open("fowlex-pages-v1");
      return !!(await cache.match(new URL("/log", location.origin).toString()));
    });

    await context.setOffline(true);
    await page.goto("/log");
    await expect(page.getByRole("button", { name: /^Save log for/ })).toBeVisible();
    await page.goto(`/never-opened-${Date.now().toString(36)}`);
    await expect(page.getByRole("heading", { name: "No signal" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open the daily log" })).toBeVisible();
    await context.setOffline(false);
  });
});
