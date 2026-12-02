import { expect, test } from "@playwright/test";

import { expenseRow, lagosDaysAgo, ready, settled, watchErrors } from "./helpers";

/**
 * The money check finds what cost money with no expense behind it, and puts each right: here, a
 * count that found more (recorded once as a miscount, later known to be bought) and feed logged
 * as not from the store.
 */
test("the money check puts extra stock found right as a purchase, and lets feed given be marked fine", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const name = `Check grit ${tag}`;
  const item = await (
    await page.request.post("/api/inventory/items", { data: { name, category: "other", unit: "bag" } })
  ).json();
  await page.request.post("/api/inventory/movements", {
    data: { itemId: item.id, type: "opening", paidBy: "cash", quantity: 2, unitCostKobo: 100_000 },
  });
  await page.request.post("/api/inventory/movements", {
    data: { itemId: item.id, type: "count", counted: 5, extra: "miscounted" },
  });
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Check ${tag}`, capacity: 1000 } })
  ).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagosDaysAgo(12),
        breed: "Ross 308",
        delivered: 100,
        pricePerChickKobo: 0,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();
  const logged = await page.request.post("/api/logs", {
    data: { batchId: batch.id, date: lagosDaysAgo(1), feedKg: 37.5 },
  });
  expect(logged.ok()).toBe(true);

  await page.goto("/expenses");
  await page.getByRole("link", { name: "Money check" }).click();
  await expect(page.getByRole("heading", { name: "Money check", level: 1 })).toBeVisible();

  // The extra 3 bags were bought after all: recorded as a purchase at ₦1,200 each.
  const found = page.getByRole("list", { name: "Counts that found more stock" });
  const fix = found.getByRole("button", { name: `Put 3 bags more ${name} found right` });
  await ready(fix);
  await fix.click();
  const sheet = page.getByRole("dialog", { name: "Put it right" });
  await settled(sheet);
  await sheet.getByLabel("Cost per bag").fill("1200");
  await sheet.getByRole("radio", { name: "Still owed" }).click();
  await expect(sheet).toContainText("₦3,600.00");
  await sheet.getByRole("button", { name: "Record in spending" }).click();
  await expect(page.getByText(`3 bags more ${name} found: recorded in spending.`)).toBeVisible();
  await expect(found.getByText(name)).toHaveCount(0);

  // The feed came from the integrator: fine as it is.
  const feed = page.getByRole("list", { name: "Feed logged as not from stock" });
  const fine = feed.getByRole("button", { name: `Mark 37.5 kg of feed for ${batch.code} checked` });
  await fine.click();
  await expect(page.getByText(`37.5 kg of feed for ${batch.code}: marked checked.`)).toBeVisible();
  await expect(feed.getByText(batch.code)).toHaveCount(0);

  await page.goto("/expenses?view=list");
  await page.getByLabel("Search expenses").fill(name);
  await expect(expenseRow(page, name).filter({ hasText: "₦3,600.00" })).toBeVisible();
  expect(errors).toEqual([]);
});
