import { expect, test } from "@playwright/test";

import { ready, watchErrors } from "./helpers";

test("the analytics kit on /design: change against last period, period and view in the address, a ranking and a projection, light and dark", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/design#analytics");
  const kit = page.locator("section#analytics");
  await expect(kit.getByRole("heading", { name: "Analytics" })).toBeVisible();

  // KPI cards: up 18.2% → "+18%", costs down (good), a flat month.
  await expect(kit.getByRole("link", { name: /^Revenue:/ })).toContainText("+18%");
  await expect(kit.getByRole("link", { name: /^Costs:/ })).toContainText("-7.7%");
  await expect(kit.getByRole("link", { name: /^Birds sold:/ })).toContainText("0%");

  // The ranking folds the tail into one bar and has its table.
  const ranking = kit.getByRole("figure", { name: "Top customers by revenue, last 6 months" });
  await expect(ranking.getByRole("listitem").filter({ hasText: "Everyone else (2)" })).toBeVisible();
  await ranking.getByText("View as table").click();
  await expect(ranking.getByRole("table")).toContainText("Chicken Republic, Lekki");

  // The projection: history, then three months by the trend, with its range and table.
  await expect(kit.getByRole("img", { name: "Revenue by month, and the next three" })).toBeVisible();
  await expect(kit.getByText("Likely range (80%)")).toBeVisible();

  // Period and view live in the address, each keeping the other.
  const period = kit.getByRole("radiogroup", { name: "Period" });
  await ready(period.getByRole("radio", { name: "12 months" }));
  await period.getByRole("radio", { name: "12 months" }).click();
  await expect(page).toHaveURL(/period=12m/);
  const views = kit.getByRole("navigation", { name: "Views" });
  await expect(views.getByRole("link", { name: "Analytics" })).toHaveAttribute("aria-current", "page");
  await expect(views.getByRole("link", { name: "Customers" })).toHaveAttribute("href", "/design?view=list");

  // Dark mode draws the same pieces.
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(kit.getByRole("img", { name: "Revenue by month, and the next three" })).toBeVisible();
  await expect(ranking.getByRole("listitem").filter({ hasText: "Everyone else (2)" })).toBeVisible();
  await page.getByRole("radio", { name: "Light" }).click();
  expect(errors).toEqual([]);
});
