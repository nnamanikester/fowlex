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

test("a count that finds more than recorded asks where it came from, and records what was bought", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const name = `Counted grit ${info.project.name} ${Date.now().toString(36)}`;
  const item = await (
    await page.request.post("/api/inventory/items", { data: { name, category: "other", unit: "bag" } })
  ).json();
  await page.request.post("/api/inventory/movements", {
    data: { itemId: item.id, type: "opening", paidBy: "cash", quantity: 2, unitCostKobo: 200_000 },
  });

  await page.goto(`/inventory/${item.id}`);
  // Using more than the store has: it says so before anything is saved.
  const use = page.getByRole("button", { name: "Record usage" });
  await ready(use);
  await use.click();
  const usage = page.getByRole("dialog", { name: "Record usage" });
  await settled(usage);
  await usage.getByLabel("Used (bags)").fill("3");
  await expect(usage.getByRole("status")).toHaveText(
    "Only 2 bags in store. If more was bought, record it in Spend money first, so what it cost counts.",
  );
  await page.keyboard.press("Escape");
  await expect(usage).toBeHidden();

  await page.getByRole("button", { name: "Count stock" }).click();
  const sheet = page.getByRole("dialog", { name: "Count stock" });
  await settled(sheet);
  await sheet.getByLabel("Counted (bags)").fill("5");
  await expect(sheet).toContainText("There are 3 bags more than recorded.");
  await expect(sheet.getByRole("radio", { name: "Bought, not recorded" })).toBeChecked();
  await sheet.getByLabel("Cost per bag").fill("2500");
  await sheet.getByRole("radio", { name: "Transfer" }).click();
  await expect(sheet).toContainText("₦7,500.00 goes into spending as the purchase it was.");
  await sheet.getByRole("button", { name: "Save count" }).click();
  await expect(page.getByText("Stock set to 5 bags, and the 3 bags bought recorded in spending.")).toBeVisible();

  await page.goto("/expenses?view=list");
  await page.getByLabel("Search expenses").fill(name);
  await expect(expenseRow(page, name).filter({ hasText: "₦7,500.00" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the daily log says when it takes more feed than the store has", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const name = `Last bag ${tag}`;
  const feed = await (
    await page.request.post("/api/inventory/items", {
      data: { name, category: "feed", unit: "bag", unitKg: 25 },
    })
  ).json();
  await page.request.post("/api/inventory/movements", {
    data: { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 1, unitCostKobo: 1_800_000 },
  });
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Feed check ${tag}`, capacity: 1000 } })
  ).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagosDaysAgo(10),
        breed: "Ross 308",
        delivered: 100,
        pricePerChickKobo: 0,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();

  await page.goto(`/log?batch=${batch.id}`);
  await ready(page.getByLabel("Date"));
  await choose(page.getByLabel("Feed", { exact: true }), { label: name });
  await page.getByLabel("Feed used (kg)").fill("30");
  await expect(
    page.getByText("More than the 1 bag in store. Record the feed bought in Spend money, so what it cost counts."),
  ).toBeVisible();
  await page.getByLabel("Feed used (kg)").fill("20");
  await expect(page.getByText(/More than the 1 bag in store/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
