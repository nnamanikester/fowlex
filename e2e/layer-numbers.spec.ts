import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test("a laying flock shows hen-day %, feed per dozen and the eggs (and money) still to come", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  // Hens of this test's own: 1,000 placed 200 days ago, two days of 900 eggs on 110 kg of feed.
  const house = await (await page.request.post("/api/houses", { data: { name: `Lay ${tag}`, capacity: 3000 } })).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: daysAgo(200),
        breed: "Lohmann Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        confirm: true,
      },
    })
  ).json();
  for (const n of [2, 1])
    expect(
      (
        await page.request.post("/api/logs", {
          data: { batchId: batch.id, date: daysAgo(n), feedKg: 110, eggs: { collected: 900, cracked: 0 } },
        })
      ).ok(),
    ).toBe(true);
  // An egg sale gives the farm a tray price.
  const customer = await (
    await page.request.post("/api/customers", { data: { name: `Eggs buyer ${tag}`, type: "restaurant" } })
  ).json();
  const order = await (
    await page.request.post("/api/sales", {
      data: {
        customerId: customer.id,
        deliveryDate: daysAgo(0),
        lines: [],
        eggLines: [{ trays: 10, priceKobo: 300_000 }],
      },
    })
  ).json();
  expect((await page.request.post(`/api/sales/${order.id}/deliver`, { data: { version: order.version } })).ok()).toBe(
    true,
  );

  await page.goto(`/batches/${batch.id}`);
  const main = page.getByRole("main");
  const laying = main
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Egg production", exact: true }) });
  await expect(laying).toContainText("1,800 eggs logged so far (60 trays)");
  const kpi = (label: string) => laying.getByText(label, { exact: true }).locator("..");
  await expect(kpi("Hen-day")).toContainText("90%");
  await expect(kpi("Hen-day")).toContainText(/Standard \d+(\.\d)?%/);
  // 220 kg of feed for 150 dozen.
  await expect(kpi("Feed per dozen")).toContainText("1.47 kg");
  await expect(kpi("Eggs per hen housed")).toContainText("1.8");
  await expect(laying.getByText("Eggs to come")).toBeVisible();
  await expect(laying).toContainText(/[\d,]+ trays · about ₦[\d,]+\.\d\d/);
  await expect(laying).toContainText(/At ₦[\d,]+\.\d\d a tray, the farm's price over the last 90 days\./);
  expect(errors).toEqual([]);
});
