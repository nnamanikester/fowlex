import { expect, test } from "@playwright/test";

import { openRow, showOnly, watchErrors } from "./helpers";

const naira = (text: string) => {
  const m = text.match(/(-?)₦([\d,]+(?:\.\d\d)?)/);
  return m ? Math.round(Number(m[2].replace(/,/g, "")) * 100) * (m[1] ? -1 : 1) : 0;
};

test("invoice analytics: billed and collected, overdue and transfers; a payment counts in this month's collected", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  // A bird sold to pay later, then ₦7,000 recorded against its invoice in cash.
  const house = await (await page.request.post("/api/houses", { data: { name: `Inv ${tag}`, capacity: 500 } })).json();
  await page.request.post("/api/batches", {
    data: {
      houseId: house.id,
      placedOn: new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10),
      breed: "Ross 308",
      delivered: 20,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
      confirm: true,
    },
  });
  const { invoice } = await (
    await page.request.post("/api/sales/quick", {
      data: { birds: 1, pricing: "perBird", priceKobo: 700_000, paidBy: "later" },
    })
  ).json();
  const paid = await page.request.post(`/api/invoices/${invoice.id}/payments`, {
    data: { amountKobo: 700_000, method: "cash" },
  });
  expect(paid.ok()).toBe(true);

  await page.goto("/invoices?period=month");
  const main = page.getByRole("main");
  for (const card of ["Billed", "Collected", "Collection rate", "Days to pay"])
    await expect(main.getByRole("link", { name: new RegExp(`^${card}: `) })).toBeVisible();
  for (const panel of ["Billed and collected", "Overdue", "Transfer accounts"])
    await expect(main.getByRole("heading", { name: panel, exact: true })).toBeVisible();
  // At least this payment came in this month (others' payments add to it on this shared farm; the
  // exact sum is the unit test's).
  const collected = await main.getByRole("link", { name: /^Collected: / }).getAttribute("aria-label");
  expect(naira(collected!)).toBeGreaterThanOrEqual(700_000);

  // The list: the paid invoice is there under Paid, and opens.
  await main.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Invoices" }).click();
  await expect(page).toHaveURL(/view=list/);
  await showOnly(page, "Paid");
  const row = openRow(page, `${invoice.number},`);
  await expect(row).toContainText("Paid");
  await row.click();
  await expect(page.getByRole("dialog", { name: new RegExp(invoice.number) })).toBeVisible();
  expect(errors).toEqual([]);
});
