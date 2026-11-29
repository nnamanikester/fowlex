import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

type Mail = { to: string; subject: string; text: string; html?: string };

test("a payment sends the customer a branded receipt, as HTML and plain text", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name.replace(/\W/g, "")}-${Date.now().toString(36)}`;
  const house = await (await page.request.post("/api/houses", { data: { name: `Mail ${tag}`, capacity: 500 } })).json();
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
      data: { birds: 1, pricing: "perBird", priceKobo: 700_000, paidBy: "later", email: "buyer@grill-lounge.test" },
    })
  ).json();
  expect(
    (
      await page.request.post(`/api/invoices/${invoice.id}/payments`, { data: { amountKobo: 700_000, method: "cash" } })
    ).ok(),
  ).toBe(true);

  const mails = (await (await page.request.get("/api/dev/outbox")).json()) as Mail[];
  // Sold to the portal customer (found by their email); the receipt goes to them.
  const receipt = mails.findLast((m) => m.to === invoice.customerEmail && m.subject.endsWith(` for ${invoice.number}`));
  expect(receipt?.subject).toBe(`Payment received: ₦7,000.00 for ${invoice.number}`);
  expect(receipt?.text).toContain("Left to pay: Nothing: paid in full");
  // The email itself, shown as a mail app would, on this screen's width.
  await page.setContent(receipt!.html!);
  await expect(page.getByRole("heading", { name: "Thank you for your payment" })).toBeVisible();
  await expect(page.getByText("₦7,000.00", { exact: true })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(errors).toEqual([]);
});

test("payment reminders can be turned off in Settings", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/settings");
  const toggle = page.getByRole("switch", { name: "Email customers when an invoice is overdue" });
  await expect(toggle).toBeChecked();
  await expect(page.getByText(/^Customers get an email the day after an invoice is due/)).toBeVisible();
  await toggle.click();
  await expect(page.getByText("No reminders sent")).toBeVisible();
  const save = page.getByRole("button", { name: "Save changes" });
  await save.click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  // Back on, for the other runs.
  await toggle.click();
  await save.click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  expect(errors).toEqual([]);
});
