import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

test("sell trays of eggs on an order: delivered, they leave the egg stock", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  // Hens of this test's own, with a day's 60 trays logged, and a customer for them.
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Eggs ${tag}`, capacity: 3000 } })
  ).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: new Date(Date.now() - 150 * 86_400_000).toISOString().slice(0, 10),
        breed: "Isa Brown",
        delivered: 2000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        confirm: true,
      },
    })
  ).json();
  const logged = await page.request.post("/api/logs", {
    data: {
      batchId: batch.id,
      date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      feedKg: 200,
      eggs: { collected: 1800, cracked: 0 },
    },
  });
  expect(logged.ok()).toBe(true);
  const customer = await (
    await page.request.post("/api/customers", { data: { name: `Cafe ${tag}`, type: "restaurant" } })
  ).json();

  await page.goto(`/customers/${customer.id}`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "New order" }).click();
  const sheet = page.getByRole("dialog", { name: "New order" });
  // Only eggs: no batch to choose and no bird price to set.
  await sheet.getByRole("radio", { name: "Eggs", exact: true }).click();
  await expect(sheet.getByLabel("From batch")).toHaveCount(0);
  await expect(sheet.getByRole("heading", { name: "Price", exact: true })).toHaveCount(0);
  await sheet.getByLabel("Trays of 30").fill("50");
  await sheet.getByLabel("Price a tray").fill("3200");
  await sheet.getByRole("button", { name: "Book order" }).click();
  const booked = page.getByText(/^SO-\d{4}-\d{4} booked for Cafe /);
  await expect(booked).toBeVisible();
  const number = (await booked.textContent())!.split(" ")[0];

  const row = main.getByRole("listitem").filter({ hasText: number });
  await expect(row).toContainText("50 trays of eggs");
  await expect(row).toContainText("₦160,000.00");
  await row.getByRole("button").click();
  await page
    .getByRole("dialog", { name: new RegExp(`^${number}`) })
    .getByRole("button", { name: "Delivered" })
    .click();
  await page
    .getByRole("dialog", { name: /^Deliver SO-/ })
    .getByRole("button", { name: "Mark delivered" })
    .click();
  await expect(page.getByText(`${number} delivered: 50 trays of eggs off the farm.`)).toBeVisible();

  // The egg stock records the 50 trays sold on this order.
  const items = (await (await page.request.get("/api/inventory/items")).json()) as { id: string; category: string }[];
  const eggs = items.find((i) => i.category === "eggs")!;
  await page.goto(`/inventory/${eggs.id}`);
  await expect(main.getByText(number)).toBeVisible();
  await expect(main.getByRole("listitem").filter({ hasText: number })).toContainText("Sold");
  expect(errors).toEqual([]);
});
