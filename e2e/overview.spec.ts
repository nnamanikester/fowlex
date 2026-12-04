import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

const naira = (text: string) => {
  const m = text.match(/(-?)₦([\d,]+(?:\.\d\d)?)/);
  return m ? Math.round(Number(m[2].replace(/,/g, "")) * 100) * (m[1] ? -1 : 1) : 0;
};

/** A card's exact amount: from its title when the card shows it rounded. */
const exact = (main: import("@playwright/test").Locator, label: string) =>
  main
    .getByText(label)
    .first()
    .locator("xpath=ancestor::*[contains(., '₦')][1]")
    .evaluate((el) => el.querySelector("[title]")?.getAttribute("title") ?? el.textContent ?? "");

test("the Overview shows the same numbers as the reports, the farm's batches and its charts", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();

  // This month's income is this month's row on Reports; this year's is the year's card there.
  const thisMonth = naira(await exact(main, "Income this month"));
  const card = await main
    .getByText("Income this month")
    .first()
    .locator("xpath=ancestor::*[contains(., '₦')][1]")
    .innerText();
  const thisYear = naira(card.match(/-?₦[\d,]+\.\d\d this year/)![0]);
  await expect(main.getByRole("img", { name: "Income and costs by month" })).toBeVisible();
  await expect(
    main
      .getByRole("img", { name: /Income by month, and the next three/ })
      .or(main.getByText("Nothing to carry on yet")),
  ).toBeVisible();
  // The forecast carries on the trend (a line under six months of history), with its likely range.
  await expect(
    main.getByText(/carrying on the trend so far|on the line so far|Once a whole month is behind you/),
  ).toBeVisible();
  // Each card against the same point last month, and the money owed both ways.
  await expect(main.getByRole("link", { name: /^Income this month: ₦[\d,]+\.\d\d\. Open reports$/ })).toBeVisible();
  await expect(main.getByText("We owe suppliers")).toBeVisible();
  const profit = naira(await exact(main, "Net profit"));
  // The batches on their way to sale, each opening its page.
  const heading = main.locator("section", { has: page.getByRole("heading", { name: "Heading to sale" }) });
  await expect(heading.getByRole("link", { name: /^B-\d{4}-\d{2,}/ }).first()).toBeVisible();
  // Every card's trend line stays inside its card, a loss included.
  for (const label of ["Income this month", "Net profit"]) {
    const card = main.getByRole("link", { name: new RegExp(`^${label}:`) });
    const [box, line] = [await card.boundingBox(), await card.locator("svg polyline").boundingBox()];
    expect(line!.y).toBeGreaterThanOrEqual(box!.y);
    expect(line!.y + line!.height).toBeLessThanOrEqual(box!.y + box!.height);
  }

  await page.goto("/reports");
  const rows = main.getByRole("table", { name: /Profit and loss by month/ }).locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  const last = await rows.last().locator("td").nth(1).innerText();
  expect(naira(last)).toBe(thisMonth);
  // Profit: the month row's profit column.
  const cells = await rows.last().locator("td").allInnerTexts();
  expect(cells.map(naira)).toContain(profit);
  expect(naira(await exact(main, "Income"))).toBe(thisYear);
  expect(errors).toEqual([]);
});
