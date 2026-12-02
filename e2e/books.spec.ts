import { expect, test } from "@playwright/test";

import { choose, expenseRow, lagosDaysAgo, ready, settled, watchErrors } from "./helpers";

/**
 * Nothing on the farm appears from nowhere: stock already on hand and equipment already owned are
 * recorded as the purchases they were, so spending adds up.
 */

test("opening stock goes into spending as a purchase, paid or owed", async ({ page }, info) => {
  const errors = watchErrors(page);
  const name = `Opening wormer ${info.project.name} ${Date.now().toString(36)}`;
  const item = await (
    await page.request.post("/api/inventory/items", { data: { name, category: "medication", unit: "litre" } })
  ).json();

  await page.goto(`/inventory/${item.id}`);
  const open = page.getByRole("button", { name: "Opening stock" });
  await ready(open);
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Opening stock" });
  await settled(sheet);
  await sheet.getByLabel("On hand (litres)").fill("4");
  await sheet.getByLabel("Cost per litre").fill("1500");
  await sheet.getByLabel("Bought on").fill(lagosDaysAgo(3));
  await sheet.getByRole("radio", { name: "Still owed" }).click();
  await expect(sheet).toContainText("₦6,000.00 goes into spending, so the books add up.");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`4 litres of ${name} added, and recorded in spending as owed.`)).toBeVisible();
  await expect(page.getByRole("main").getByText("Bought").first()).toBeVisible();

  await page.goto("/expenses?view=list");
  await page.getByLabel("Search expenses").fill(name);
  const row = expenseRow(page, name);
  await expect(row).toContainText("₦6,000.00");
  expect(errors).toEqual([]);
});

test("equipment already on the farm goes into spending as the purchase it was", async ({ page }, info) => {
  const errors = watchErrors(page);
  const name = `Old drinker set ${info.project.name} ${Date.now().toString(36)}`;
  await page.goto("/inventory/equipment");
  const add = page.getByRole("button", { name: "Add what you already have" }).first();
  await ready(add);
  await add.click();
  const sheet = page.getByRole("dialog", { name: "Add equipment" });
  await settled(sheet);
  await sheet.getByLabel("Name").fill(name);
  await choose(sheet.getByLabel("What it is"), "drinkers");
  await sheet.getByLabel("Cost").fill("9000");
  await sheet.getByLabel("Bought on").fill(lagosDaysAgo(20));
  await sheet.getByRole("radio", { name: "Cash" }).click();
  await sheet.getByRole("button", { name: "Add equipment" }).click();
  await expect(page.getByText(`${name} added, and its ₦9,000.00 recorded in spending.`)).toBeVisible();

  await page.goto("/expenses?view=list");
  await page.getByLabel("Search expenses").fill(name);
  await expect(expenseRow(page, name)).toContainText("₦9,000.00");
  expect(errors).toEqual([]);
});
