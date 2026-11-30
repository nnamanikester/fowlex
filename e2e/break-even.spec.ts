import { expect, test, type Page } from "@playwright/test";

import { choose, lagosDaysAgo, ready, settled, watchErrors } from "./helpers";

/** Birds of this test's own: 200 chicks at ₦850, 40 days old, in their own house. */
async function flock(page: Page, label: string) {
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Break-even ${label} ${Date.now().toString(36)}`, capacity: 5000 },
    })
  ).json();
  return (await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagosDaysAgo(40),
        breed: "Ross 308",
        delivered: 200,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json()) as { id: string; code: string };
}

test("a batch shows the least to sell its birds at, after what they've already sold for", async ({ page }, info) => {
  const errors = watchErrors(page);
  const batch = await flock(page, info.project.name);
  // Ten birds already gone at ₦7,000 each.
  const sold = await page.request.post("/api/sales/quick", {
    data: { birds: 10, batchId: batch.id, pricing: "perBird", priceKobo: 700_000, paidBy: "cash" },
  });
  expect(sold.status()).toBe(201);

  await page.goto(`/batches/${batch.id}`);
  const panel = page.getByRole("region", { name: "Break-even price" });
  await expect(panel.getByRole("definition").first()).toHaveText(/^₦[\d,]+$/);
  await expect(panel).toContainText("Weigh a few birds to see it");
  await expect(panel).toContainText(
    /₦[\d,]+ spent so far, less ₦70,000 its birds have already sold for: ₦[\d,]+ to make/,
  );
  await expect(panel).toContainText("from the 190 birds left");

  await panel.getByRole("link", { name: "See the costs" }).click();
  await expect(page).toHaveURL(/tab=costs/);
  await expect(page.getByRole("region", { name: "Break-even price" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Sell now says the batch's break-even, and warns when the price is below it", async ({ page }, info) => {
  const errors = watchErrors(page);
  const batch = await flock(page, `sell ${info.project.name}`);
  await page.goto("/sales");
  const open = page.getByRole("main").getByRole("button", { name: "Sell now" }).first();
  await ready(open);
  await open.click();
  const sheet = page.getByRole("dialog", { name: "Sell now" });
  await settled(sheet);
  await sheet.getByRole("button", { name: "Choose batch" }).click();
  await choose(sheet.getByLabel("From batch"), { value: batch.id });
  await sheet.getByRole("radio", { name: "Per bird" }).click();

  await sheet.getByLabel("Price a bird").fill("100000");
  const note = sheet.getByRole("status").filter({ hasText: "break-even" });
  await expect(note).toHaveText(
    new RegExp(`^Break-even: ${batch.code} needs ₦[\\d,]+ a bird to make back what it has cost\\.$`),
  );
  await sheet.getByLabel("Price a bird").fill("1");
  await expect(note).toHaveText(new RegExp(`^Below break-even: ${batch.code} needs ₦[\\d,]+ a bird`));
  expect(errors).toEqual([]);
});
