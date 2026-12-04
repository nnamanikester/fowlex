import { expect, test } from "@playwright/test";

import { lagosDaysAgo, ready, watchErrors } from "./helpers";

/** A house's page: what it is, how full, the batches in it and what they need, and its history. */
test("open a house from the batches page: its details, how full it is and the batches in it", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const name = `Pen ${info.project.name} ${Date.now().toString(36)}`;
  const house = await (
    await page.request.post("/api/houses", { data: { name, capacity: 1000, floorAreaSqm: 100 } })
  ).json();
  // 500 birds on day 7: half full, 5 a square metre, and its first Newcastle dose due.
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagosDaysAgo(7),
        breed: "Ross 308",
        delivered: 500,
        pricePerChickKobo: 0,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();

  await page.goto("/batches");
  const houses = page.getByRole("main").getByRole("link", { name: "Houses" });
  await ready(houses);
  await houses.click();
  await expect(page).toHaveURL("/batches/houses");
  await page
    .getByRole("list", { name: "Houses" })
    .getByRole("link", { name: new RegExp(name) })
    .click();
  await expect(page).toHaveURL(`/batches/houses/${house.id}`);

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(main.getByRole("meter", { name: "How full" })).toHaveAttribute("aria-valuenow", "50");
  await expect(main.getByText("50%")).toBeVisible();
  await expect(main.getByText("Room for 1,000")).toBeVisible();
  await expect(
    main
      .getByRole("region", { name: "Batches that need attention" })
      .getByRole("listitem")
      .filter({ hasText: batch.code }),
  ).toContainText("Newcastle (Lasota or B1) is due (day 7).");
  await expect(main.getByText("No batch has left this house yet.")).toBeVisible();
  // The batch in it opens; its page names the house, which comes back here.
  await main
    .getByRole("region", { name: "In it now" })
    .getByRole("link", { name: new RegExp(batch.code) })
    .click();
  await expect(page).toHaveURL(`/batches/${batch.id}`);
  await page.getByRole("main").getByRole("link", { name, exact: true }).first().click();
  await expect(page).toHaveURL(`/batches/houses/${house.id}`);

  // From the farm's settings too.
  await page.goto("/settings/houses");
  await page.getByRole("link", { name: `See what's in ${name}` }).click();
  await expect(page).toHaveURL(`/batches/houses/${house.id}`);
  expect(errors).toEqual([]);
});
