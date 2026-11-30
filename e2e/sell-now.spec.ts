import { expect, test, type Page } from "@playwright/test";

import { lagosDaysAgo, openRow, ready, showOnly, watchErrors } from "./helpers";

/** Birds to sell: a batch of this test's own, 40 days old. */
async function birds(page: Page, label: string) {
  const tag = `${label} ${Date.now().toString(36)}`;
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Counter ${tag}`, capacity: 5000 } })
  ).json();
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
  });
}

async function openSellNow(page: Page) {
  await page.goto("/sales");
  const sheet = page.getByRole("dialog", { name: "Sell now" });
  const button = page.getByRole("main").getByRole("button", { name: "Sell now" }).first();
  await ready(button);
  await button.click();
  await expect(sheet).toBeVisible();
  return sheet;
}

test("sell two birds to someone with no details, for cash, in one step", async ({ page }, info) => {
  const errors = watchErrors(page);
  await birds(page, info.project.name);
  const sheet = await openSellNow(page);
  await sheet.getByRole("button", { name: "One more bird" }).click();
  await sheet.getByRole("radio", { name: "Per bird" }).click();
  // A price per bird must be typed the first time.
  await sheet.getByLabel("Price a bird").fill("7000");
  await sheet.getByRole("radio", { name: /Cash now/ }).click();
  await expect(sheet).toContainText("₦14,000");
  await sheet.getByRole("button", { name: "Sold: ₦14,000 cash" }).click();
  await expect(page.getByText("Sold 2 birds for ₦14,000, paid in cash.")).toBeVisible();

  await page.goto("/invoices?view=list");
  await showOnly(page, "Paid");
  await expect(openRow(page, /^Open INV-\d{4}-\d{4}, Walk-in customers$/).first()).toContainText("Paid");
  expect(errors).toEqual([]);
});

test("a buyer pays by transfer to an account made for the sale, and it turns paid by itself", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  await birds(page, `transfer ${info.project.name}`);
  const sheet = await openSellNow(page);
  await sheet.getByRole("radio", { name: "Per kg" }).click();
  await sheet.getByLabel("They weigh (kg)").fill("2.2");
  await sheet.getByLabel("Price a kg").fill("3200");
  await sheet.getByRole("radio", { name: /Transfer now/ }).click();
  await sheet.getByRole("button", { name: "Get an account to pay into" }).click();

  const pay = page.getByRole("dialog", { name: "Pay by transfer" });
  await expect(pay).toContainText("Transfer exactly");
  // The ₦7,040 sale, with Paystack's charge on top so the farm gets all of it.
  await expect(pay).toContainText("₦7,248.73");
  await expect(pay).toContainText(/₦7,040 for INV-\d{4}-\d{4}, plus ₦208\.73 Paystack charge/);
  await expect(pay).toContainText("Paystack-Titan");
  await expect(pay.getByRole("button", { name: "Copy the account number" })).toBeVisible();
  await expect(pay.getByText(/Waiting for the money/)).toBeVisible();
  await pay.getByRole("button", { name: "They've paid (test money)" }).click();
  await expect(pay.getByText(/came in for INV-/)).toBeVisible({ timeout: 15_000 });
  // The sheet closes by itself a moment later, while the page refreshes.
  await expect(page.getByText(/^Paid by transfer: ₦7,040 for INV-/)).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test("a pay-later sale is paid by transfer from its invoice", async ({ page }, info) => {
  const errors = watchErrors(page);
  await birds(page, `later ${info.project.name}`);
  const sheet = await openSellNow(page);
  await sheet.getByRole("radio", { name: "Per bird" }).click();
  await sheet.getByLabel("Price a bird").fill("6500");
  await sheet.getByRole("radio", { name: /Pay later/ }).click();
  await sheet.getByRole("button", { name: "Add their name or phone (optional)" }).click();
  await sheet.getByLabel("Their name").fill("Mama Nkechi");
  await sheet.getByRole("button", { name: "Sold: they'll pay later" }).click();
  const toast = page.getByText(/^Sold 1 bird for ₦6,500: INV-\d{4}-\d{4} is waiting to be paid\.$/);
  await expect(toast).toBeVisible();
  const number = /INV-\d{4}-\d{4}/.exec((await toast.textContent())!)![0];

  await page.goto("/invoices?view=list");
  await openRow(page, `${number},`).click();
  const invoice = page.getByRole("dialog", { name: number });
  await invoice.getByRole("button", { name: "Pay by transfer" }).click();
  const pay = page.getByRole("dialog", { name: "Pay by transfer" });
  await expect(pay).toContainText("₦6,500");
  await pay.getByRole("button", { name: "They've paid (test money)" }).click();
  await expect(page.getByText(`Paid by transfer: ₦6,500.00 for ${number}.`)).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test("sell trays of eggs on their own, then eggs with a bird, over the counter", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  await birds(page, `eggs ${info.project.name}`);
  // Hens of this test's own, with 30 trays logged yesterday.
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Hens ${tag}`, capacity: 3000 } })
  ).json();
  const hens = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: lagosDaysAgo(150),
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        confirm: true,
      },
    })
  ).json();
  const logged = await page.request.post("/api/logs", {
    data: {
      batchId: hens.id,
      date: lagosDaysAgo(1),
      feedKg: 110,
      eggs: { collected: 900, cracked: 0 },
    },
  });
  expect(logged.ok()).toBe(true);

  let sheet = await openSellNow(page);
  await sheet.getByRole("radio", { name: "Eggs", exact: true }).click();
  // Eggs alone: nothing about birds.
  await expect(sheet.getByLabel("Price a bird")).toHaveCount(0);
  await expect(sheet.getByRole("radio", { name: "Per kg" })).toHaveCount(0);
  await expect(sheet.getByText(/[\d,]+ trays? in stock, 30 eggs each/)).toBeVisible();
  await sheet.getByLabel("Price a tray").fill("3000");
  await sheet.getByRole("radio", { name: /Cash now/ }).click();
  await sheet.getByRole("button", { name: "Sold: ₦3,000 cash" }).click();
  await expect(page.getByText("Sold 1 tray of eggs for ₦3,000, paid in cash.")).toBeVisible();

  sheet = await openSellNow(page);
  await sheet.getByRole("radio", { name: "Birds and eggs" }).click();
  await sheet.getByRole("radio", { name: "Per bird" }).click();
  await sheet.getByLabel("Price a bird").fill("7000");
  await sheet.getByRole("button", { name: "One more tray" }).click();
  await sheet.getByLabel("Price a tray").fill("3000");
  await sheet.getByRole("radio", { name: /Cash now/ }).click();
  await expect(sheet).toContainText("1 × ₦7,000 + 2 trays × ₦3,000");
  await sheet.getByRole("button", { name: "Sold: ₦13,000 cash" }).click();
  await expect(page.getByText("Sold 1 bird and 2 trays of eggs for ₦13,000, paid in cash.")).toBeVisible();
  expect(errors).toEqual([]);
});
