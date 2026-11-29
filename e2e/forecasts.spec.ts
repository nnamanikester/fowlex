import { expect, test } from "@playwright/test";

import { ready, watchErrors } from "./helpers";

const lagos = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(Date.now() + offset * 86_400_000));

test("the forecasts page: the trend by month, profit added up, costs by kind and each batch's sale", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Forecast ${tag}`, capacity: 2000 } })
  ).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagos(-30),
        breed: "Ross 308",
        delivered: 800,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();

  await page.goto("/forecasts");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Forecasts", level: 1 })).toBeVisible();
  for (const label of ["Income, next 3 months", "Profit, next 3 months", "Paid back", "Growing batches"])
    await expect(main.getByText(label, { exact: true })).toBeVisible();

  // Income by month: the forecast chart, or what it needs first.
  await expect(main.getByRole("heading", { name: "Income by month" })).toBeVisible();
  await expect(
    main.getByRole("img", { name: /^Income by month, and the next 6$/ }).or(main.getByText("Nothing to forecast yet")),
  ).toBeVisible();
  await expect(main.getByRole("img", { name: "Costs by kind, month by month" })).toBeVisible();

  // Profit, a year ahead: both in the address, so the view can be shared.
  const measure = main.getByRole("radiogroup", { name: "Measure" });
  await ready(measure.getByRole("radio", { name: "Profit" }));
  await measure.getByRole("radio", { name: "Profit" }).click();
  await expect(page).toHaveURL(/measure=profit/);
  await expect(main.getByRole("heading", { name: "Profit by month" })).toBeVisible();
  await main.getByRole("radiogroup", { name: "Look ahead" }).getByRole("radio", { name: "12 months" }).click();
  await expect(page).toHaveURL(/ahead=12/);
  await expect(main.getByRole("radio", { name: "12 months" })).toBeChecked();

  // The batch growing now, 12 days from its sale; a tap opens it.
  await main.getByPlaceholder("Search batches").fill(batch.code);
  // A table row on a computer, a card on a phone.
  const row = (
    info.project.name === "mobile"
      ? main.getByRole("list", { name: "Batches heading to sale" }).getByRole("listitem")
      : main.getByRole("table", { name: "Batches heading to sale" }).getByRole("row")
  ).filter({ hasText: batch.code });
  await expect(row).toContainText("In 12 days");
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/batches/${batch.id}`));
  await expect(page.getByRole("heading", { name: "Heading to sale" })).toBeVisible();
  expect(errors).toEqual([]);
});
