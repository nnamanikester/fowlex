import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

const lagos = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(Date.now() + offset * 86_400_000));

test("inventory analytics: days of feed left, feed used a day, and what to reorder", async ({ page }, info) => {
  const errors = watchErrors(page);
  const name = `Finisher ${info.project.name} ${Date.now().toString(36)}`;
  // A feed of this test's own: 30 bags of 25 kg in, 1 bag a day used for the last week.
  const item = await (
    await page.request.post("/api/inventory/items", {
      data: { name, category: "feed", unit: "bag", unitKg: 25, reorderLevel: 40 },
    })
  ).json();
  await page.request.post("/api/inventory/movements", {
    data: { itemId: item.id, type: "opening", paidBy: "cash", quantity: 30, unitCostKobo: 1_800_000, date: lagos(-10) },
  });
  for (let d = -6; d <= 0; d++)
    await page.request.post("/api/inventory/movements", {
      data: { itemId: item.id, type: "usage", quantity: 1, date: lagos(d) },
    });

  await page.goto("/inventory");
  const main = page.getByRole("main");
  for (const card of ["Feed left", "Feed in stock", "Stock value", "To reorder"])
    await expect(main.getByRole("link", { name: new RegExp(`^${card}: `) })).toBeVisible();
  await expect(main.getByRole("img", { name: "Feed used a day, last 30 days" })).toBeVisible();
  // 23 bags (575 kg) at 25 kg a day: 23 days, as its own line says.
  const lasts = main.locator("section", { has: page.getByRole("heading", { name: "How long each feed lasts" }) });
  const line = lasts.getByRole("link", { name: new RegExp(name) });
  await expect(line).toContainText("23 bags, 575 kg");
  await expect(line).toContainText("25 kg a day");
  await expect(line).toContainText("23 days");
  // Under its reorder level of 40.
  const reorder = main.locator("section", { has: page.getByRole("heading", { name: "To reorder", exact: true }) });
  await expect(reorder.getByRole("link", { name: new RegExp(name) })).toContainText("23 left");
  // The stock is a tab away, as cards.
  await main.getByRole("navigation", { name: "Inventory sections" }).getByRole("link", { name: "Stock" }).click();
  await expect(page).toHaveURL(/view=stock/);
  await expect(main.getByRole("link", { name: new RegExp(name) })).toContainText("23 bags");
  expect(errors).toEqual([]);
});
