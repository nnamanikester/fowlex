import { expect, test } from "@playwright/test";

import { lagosDaysAgo, watchErrors } from "./helpers";

const naira = (text: string) => {
  const m = text.match(/(-?)₦([\d,]+(?:\.\d\d)?)/);
  return m ? Math.round(Number(m[2].replace(/,/g, "")) * 100) * (m[1] ? -1 : 1) : 0;
};

test("expense analytics: a category's total is the list's total for the same period and filter", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const phone = info.project.name === "mobile";
  const name = `Diesel ${info.project.name} ${Date.now().toString(36)}`;
  // The farm's categories come back: find the new one.
  const categories = await (await page.request.post("/api/expense-categories", { data: { name } })).json();
  const key = categories.find((c: { name: string }) => c.name === name).key;
  // On a day of its own, long past (one for each browser): the only spending that day, so its
  // category leads the ranking however much the other tests spend this month.
  const day = lagosDaysAgo(phone ? 211 : 210);
  for (const amountKobo of [1_250_000, 2_000_000])
    await page.request.post("/api/expenses", {
      data: { category: key, amountKobo, description: `Generator ${name}`, method: "cash", date: day },
    });

  await page.goto(`/expenses?period=custom&from=${day}&to=${day}`);
  const main = page.getByRole("main");
  await expect(
    main.getByRole("navigation", { name: "Expenses sections" }).getByRole("link", { name: "Analytics" }),
  ).toHaveAttribute("aria-current", "page");
  for (const card of ["Spent", "Owed", "At this pace", "Awaiting approval"])
    await expect(main.getByRole("link", { name: new RegExp(`^${card}: `) })).toBeVisible();
  for (const panel of ["Spend by category", "Categories", "Batch and shared costs", "Largest expenses"])
    await expect(main.getByRole("heading", { name: panel, exact: true })).toBeVisible();
  // The category in the ranking: ₦32,500.
  const bar = main
    .getByRole("figure", { name: "Spending by category" })
    .getByRole("listitem")
    .filter({ hasText: name });
  await expect(bar).toContainText("₦32,500.00");
  const ranked = naira(await bar.innerText());

  // The list, that day, that category: the same total.
  await main.getByRole("navigation", { name: "Expenses sections" }).getByRole("link", { name: "Expenses" }).click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(new RegExp(`period=custom&from=${day}&to=${day}`));
  await main.getByRole("button", { name: "Category: Any" }).click();
  await page.getByRole("menuitem", { name }).click();
  const total = phone
    ? main.getByRole("list", { name: "Expenses" }).locator("li[data-total]")
    : main.getByRole("table", { name: "Expenses" }).locator("tfoot");
  await expect(total).toContainText("₦32,500.00");
  expect(naira(await total.innerText())).toBe(ranked);
  expect(errors).toEqual([]);
});
