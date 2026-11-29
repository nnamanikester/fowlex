import { expect, test } from "@playwright/test";

import { ready, watchErrors } from "./helpers";

const naira = (text: string) => {
  const m = text.match(/(-?)₦([\d,]+(?:\.\d\d)?)/);
  return m ? Math.round(Number(m[2].replace(/,/g, "")) * 100) * (m[1] ? -1 : 1) : 0;
};

test("the Finance page: money against the period before, where it goes, who owes whom, and a Paystack book that adds up", async ({
  page,
  browser,
}, info) => {
  const errors = watchErrors(page);
  // Money through Paystack this month: a ₦7,000 bird paid by card on a pay link (Paystack keeps a fee).
  const tag = `Finance ${info.project.name} ${Date.now().toString(36)}`;
  const house = await (await page.request.post("/api/houses", { data: { name: tag, capacity: 500 } })).json();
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
  const { url } = await (await page.request.post(`/api/invoices/${invoice.id}/pay-link`)).json();
  const buyer = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const pay = await buyer.newPage();
  await pay.goto(url);
  await pay.getByRole("button", { name: "Pay ₦7,000" }).click();
  await pay.getByRole("button", { name: "Pay with test card" }).click();
  await expect(pay.getByRole("heading", { name: "Paid. Thank you" })).toBeVisible();
  await buyer.close();
  // The book takes Paystack's ledger in on a sync, as opening the balance page does.
  expect((await page.request.post("/api/balance/sync")).ok()).toBe(true);

  await page.goto("/finance");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Finance", level: 1 })).toBeVisible();
  // The payment is money in.
  const moneyIn = await main.getByRole("link", { name: /^Money in: / }).getAttribute("aria-label");
  expect(naira(moneyIn!)).toBeGreaterThanOrEqual(700_000);
  for (const card of ["Income", "Costs", "Net profit", "Money in", "Money out", "Margin"])
    await expect(main.getByRole("link", { name: new RegExp(`^${card}: `) })).toBeVisible();
  for (const panel of [
    "Profit and loss",
    "Money in and out",
    "Where the money goes",
    "Cash ahead",
    "Who owes the farm",
    "What the farm owes",
  ])
    await expect(main.getByRole("heading", { name: panel, exact: true })).toBeVisible();

  // The plan's check: each month, what came in less what went out is the change in the balance.
  const book = main.getByRole("table", { name: "Paystack balance by month" });
  await expect(book).toBeAttached();
  const rows = await book.locator("tbody tr").all();
  // This month has the payment in it.
  expect(naira((await rows.at(-1)!.locator("td").allInnerTexts())[0])).toBeGreaterThanOrEqual(700_000);
  let before: number | null = null;
  for (const row of rows) {
    const [, inText, outText, changeText, balanceText] = await row.locator("th, td").allInnerTexts();
    const change = naira(changeText);
    expect(naira(inText) - naira(outText)).toBe(change);
    if (before !== null) expect(naira(balanceText) - before).toBe(change);
    before = naira(balanceText);
  }

  // A year at a time: in the address.
  const period = main.getByRole("radiogroup", { name: "Period" });
  await ready(period.getByRole("radio", { name: "12 months" }));
  await period.getByRole("radio", { name: "12 months" }).click();
  await expect(page).toHaveURL(/period=12m/);
  await expect(book.locator("tbody tr")).toHaveCount(12);
  expect(errors).toEqual([]);
});
