import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

test("sales analytics: a delivered order counts in this month's birds sold and is in the list", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  // An order of this test's own: 7 birds delivered today.
  const customer = await (
    await page.request.post("/api/customers", { data: { name: `Sales Grill ${tag}`, type: "lounge" } })
  ).json();
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Sales ${tag}`, capacity: 500 } })
  ).json();
  const made = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10),
        breed: "Ross 308",
        delivered: 50,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();
  const batch = made.batch ?? made;
  const order = await (
    await page.request.post("/api/sales", {
      data: {
        customerId: customer.id,
        deliveryDate: today,
        lines: [{ batchId: batch.id, birds: 7, weightGrams: 0, priceKobo: 700_000, pricing: "perBird" }],
        confirm: true,
      },
    })
  ).json();
  await page.request.post(`/api/sales/${order.id}/deliver`, {
    data: { version: order.version, deliveredOn: today, confirm: true },
  });

  await page.goto("/sales?period=month");
  const main = page.getByRole("main");
  for (const card of ["Sold", "Birds sold", "Price a bird", "To deliver"])
    await expect(main.getByRole("link", { name: new RegExp(`^${card}: `) })).toBeVisible();
  for (const panel of [
    "Sales by month",
    "Birds by month",
    "Prices",
    "How orders came in",
    "How they paid",
    "The next 30 days",
  ])
    await expect(main.getByRole("heading", { name: panel })).toBeVisible();
  const birdsCard = await main.getByRole("link", { name: /^Birds sold: / }).getAttribute("aria-label");
  const sold = Number(birdsCard!.match(/^Birds sold: ([\d,]+)/)![1].replace(/,/g, ""));
  expect(sold).toBeGreaterThanOrEqual(7);

  // The exact sum (birds sold = birds on the month's delivered orders) is the unit test's: on this
  // shared farm other tests sell birds between one read and the next. Here: this order counts.
  await main.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Orders" }).click();
  await expect(page).toHaveURL(/view=list/);
  await main.getByRole("button", { name: "Status: Any" }).click();
  await page.getByRole("menuitem", { name: "Delivered", exact: true }).click();
  // Theirs is there, delivered, opening its sheet.
  const row = main.getByLabel(new RegExp(`^Open ${order.number},`)).locator("visible=true");
  await expect(row).toContainText("7");
  await expect(row).toContainText("Delivered");
  await row.click();
  await expect(page.getByRole("dialog", { name: new RegExp(order.number) })).toBeVisible();
  expect(errors).toEqual([]);
});
