import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

const lagos = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(Date.now() + offset * 86_400_000));

test("a growing batch shows where it's heading: its sale day, birds left, weight and profit", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Projection ${info.project.name} ${Date.now().toString(36)}`, capacity: 2000 },
    })
  ).json();
  // 28 days old, to sell at 42 days: 14 days to go.
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagos(-28),
        breed: "Ross 308",
        delivered: 1000,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();
  const log = (data: Record<string, unknown>) =>
    page.request.post("/api/logs", { data: { batchId: batch.id, ...data } });
  // 1 kg at day 21, where its curve says 760 g; and 28 dead in 28 days, 0.1% a day.
  expect((await log({ date: lagos(-7), avgWeightGrams: 1000 })).status()).toBe(201);
  expect((await log({ date: lagos(-1), deaths: 28 })).status()).toBe(201);

  // Priced: a running contract to sell at and feed bought to price the feed still needed.
  const customer = await (
    await page.request.post("/api/customers", {
      data: {
        name: `Projection buyer ${info.project.name} ${Date.now().toString(36)}`,
        type: "restaurant",
        termsDays: 7,
      },
    })
  ).json();
  const contract = await page.request.post("/api/contracts", {
    data: {
      customerId: customer.id,
      pricing: "perKg",
      priceKobo: 320_000,
      deliveryEvery: "weekly",
      termsDays: 7,
      startDate: lagos(-30),
      endDate: lagos(300),
      activate: true,
    },
  });
  expect(contract.status()).toBe(201);
  const feed = await (
    await page.request.post("/api/inventory/items", {
      data: {
        name: `Finisher ${info.project.name} ${Date.now().toString(36)}`,
        category: "feed",
        unit: "bag",
        unitKg: 25,
      },
    })
  ).json();
  const bought = await page.request.post("/api/inventory/movements", {
    data: { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 10, unitCostKobo: 1_800_000, date: lagos(-1) },
  });
  expect(bought.status()).toBe(201);

  await page.goto(`/batches/${batch.id}`);
  const panel = page
    .getByRole("main")
    .locator("section", { has: page.getByRole("heading", { name: "Heading to sale" }) });
  await expect(panel).toBeVisible();
  const kpi = (label: string) =>
    panel.locator("dl > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) });
  await expect(kpi("Sells around")).toContainText("In 14 days");
  // 0.999¹⁴ of the 972 left.
  await expect(kpi("Birds at sale")).toContainText("958");
  await expect(kpi("Birds at sale")).toContainText("98.6% of the 972 now");
  await expect(kpi("Weight at sale")).toContainText("2.90 kg");
  await expect(kpi("Weight at sale")).toContainText("32% ahead of its target");
  await expect(kpi("Sales to come")).toContainText(/At ₦[\d,]+ a kg, contract price/);
  await expect(kpi("Profit at sale")).toContainText(/₦[\d,]+\.\d\d in, ₦[\d,]+\.\d\d out/);
  await expect(panel.getByText(/^(Profit|Loss)$/)).toBeVisible();
  await expect(panel.getByText(/No price to sell at yet|No feed bought yet/)).toHaveCount(0);
  await expect(panel.getByText(/FCR 1\.7, a typical broiler's/)).toBeVisible();

  // Not on the logs tab, where it isn't needed.
  await page.goto(`/batches/${batch.id}?tab=logs`);
  await expect(page.getByRole("heading", { name: "Heading to sale" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
