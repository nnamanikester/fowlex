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
