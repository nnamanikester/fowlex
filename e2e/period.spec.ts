import { expect, test } from "@playwright/test";

import { choose, lagosDaysAgo, ready, settled, watchErrors } from "./helpers";

/**
 * Every analytics page takes its period from one list (this or last month, the last 30 days, the
 * last 3, 6 or 12 months, this or last year) or any two days chosen beside it, kept in the address.
 */
const PAGES = [
  "/",
  "/sales",
  "/customers",
  "/invoices",
  "/expenses",
  "/suppliers",
  "/contracts",
  "/inventory",
  "/hatchery",
  "/finance",
  "/reports",
];

test("every analytics page shows the days chosen, from the address", async ({ page }) => {
  const errors = watchErrors(page);
  const from = lagosDaysAgo(20);
  const to = lagosDaysAgo(10);
  for (const path of PAGES) {
    await page.goto(`${path}?period=custom&from=${from}&to=${to}`);
    const main = page.getByRole("main");
    await expect(main.getByLabel("Period", { exact: true }), path).toContainText("Custom dates");
    await expect(main.getByRole("button", { name: /^Days: / }), path).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("choose a period from the list, or any two days beside it", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/sales");
  const main = page.getByRole("main");
  const period = main.getByLabel("Period", { exact: true });
  await ready(period);
  await choose(period, { label: "Last 30 days" });
  await expect(page).toHaveURL(/period=last-30/);
  await expect(period).toContainText("Last 30 days");

  // Any two days: the calendar beside the list.
  const days = main.getByRole("button", { name: /^Days: / });
  await days.click();
  const pick = page.getByRole("dialog", { name: "Choose the days" });
  await settled(pick);
  // The wrong way round says so, and stays put.
  await pick.getByLabel("From").fill(lagosDaysAgo(5));
  await pick.getByLabel("To").fill(lagosDaysAgo(9));
  await pick.getByRole("button", { name: "Show these days" }).click();
  await expect(pick.getByRole("alert")).toHaveText("The first day comes after the last.");
  await pick.getByLabel("From").fill(lagosDaysAgo(14));
  await pick.getByRole("button", { name: "Show these days" }).click();
  await expect(page).toHaveURL(new RegExp(`period=custom&from=${lagosDaysAgo(14)}&to=${lagosDaysAgo(9)}`));
  await expect(period).toContainText("Custom dates");
  await expect(pick).toBeHidden();

  // Kept on a refresh, and a preset clears the days.
  await page.reload();
  await expect(main.getByLabel("Period", { exact: true })).toContainText("Custom dates");
  await choose(main.getByLabel("Period", { exact: true }), { label: "Last month" });
  await expect(page).toHaveURL(/period=last-month$/);
  expect(errors).toEqual([]);
});

test("the overview's money follows the period; money in part months is counted in whole months", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/?period=last-month");
  const main = page.getByRole("main");
  await expect(main.getByText("Income last month")).toBeVisible();

  await page.goto(`/finance?period=custom&from=${lagosDaysAgo(40)}&to=${lagosDaysAgo(35)}`);
  await expect(page.getByRole("main").getByText(/^Money is counted in whole months, so this is /)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a report covers the days chosen, and its downloads do too", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/reports?report=cashflow");
  const main = page.getByRole("main");
  const period = main.getByLabel("Period", { exact: true });
  await ready(period);
  // Reports cover this year, unless another period is chosen.
  await expect(period).toContainText("This year");
  await choose(period, { label: "Last month" });
  await expect(page).toHaveURL(/report=cashflow/);
  await expect(page).toHaveURL(/period=last-month/);
  await expect(main.getByRole("link", { name: "Download CSV" })).toHaveAttribute("href", /period=last-month/);

  await page.goto(`/reports?report=expenses&period=custom&from=${lagosDaysAgo(30)}&to=${lagosDaysAgo(2)}`);
  await expect(main.getByRole("link", { name: "Download PDF" })).toHaveAttribute(
    "href",
    new RegExp(`period=custom&from=${lagosDaysAgo(30)}&to=${lagosDaysAgo(2)}`),
  );
  const csv = await page.request.get((await main.getByRole("link", { name: "Download CSV" }).getAttribute("href"))!);
  expect(csv.headers()["content-disposition"]).toContain(`${lagosDaysAgo(30)}-to-${lagosDaysAgo(2)}`);
  expect(errors).toEqual([]);
});

test("a forecast looks ahead as far as chosen, up to any month", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/forecasts");
  const main = page.getByRole("main");
  const upTo = main.getByRole("button", { name: /^Up to / });
  await ready(upTo);
  await upTo.click();
  const pick = page.getByRole("dialog", { name: "Forecast up to" });
  await settled(pick);
  // Eight months after this one: nine months of forecast.
  const [y, m] = lagosDaysAgo(0).split("-").map(Number);
  const later = new Date(Date.UTC(y, m - 1 + 8, 1)).toISOString().slice(0, 7);
  await pick.getByLabel("Up to").fill(later);
  await pick.getByRole("button", { name: "Show the forecast" }).click();
  await expect(page).toHaveURL(/ahead=9/);
  await expect(main.getByLabel("Look ahead")).toContainText("Up to a month");
  expect(errors).toEqual([]);
});
