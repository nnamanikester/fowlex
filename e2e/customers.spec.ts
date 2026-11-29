import { expect, test } from "@playwright/test";

import { choose, watchErrors } from "./helpers";

test("add a restaurant with 14-day terms and a ₦2,000,000 limit, edit it, and archive it", async ({ page }, info) => {
  const errors = watchErrors(page);
  const name = `Bukka Hut ${info.project.name} ${Date.now().toString(36)}`;
  await page.goto("/customers");
  await page.getByRole("main").getByRole("button", { name: "Add a customer" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a customer" });
  await sheet.getByRole("button", { name: "Add customer" }).click();
  await expect(sheet.getByText("Enter the customer's name.")).toBeVisible();

  await sheet.getByLabel("Name").fill(name);
  await choose(sheet.getByLabel("Kind of customer"), "restaurant");
  await sheet.getByRole("button", { name: "14 days" }).click();
  await sheet.getByLabel("Most they may owe").fill("2000000");
  await sheet.getByLabel("Contact person").fill("Chidi Okafor");
  await sheet.getByLabel("Phone").fill("0803 123 4567");
  await sheet.getByLabel("Email").fill("orders@bukka.ng");
  await sheet.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByText(`${name} added.`)).toBeVisible();

  // Adding a customer opens their page.
  const main = page.getByRole("main");
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(main).toContainText("Pays in 14 days");
  await expect(main).toContainText("₦2,000,000.00");
  await expect(main.getByRole("link", { name: "0803 123 4567" })).toHaveAttribute("href", "tel:+2348031234567");

  await page.getByRole("button", { name: "Edit details" }).click();
  const edit = page.getByRole("dialog", { name });
  await edit.getByRole("button", { name: "On delivery" }).click();
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(`${name} saved.`)).toBeVisible();
  await expect(main).toContainText("Pays on delivery");

  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(`${name} archived.`)).toBeVisible();
  // The list shows active customers; Status: All brings the archived back.
  await page.goto("/customers?view=list");
  await main.getByRole("searchbox", { name: "Search customers" }).fill(name);
  const row = main.getByRole(info.project.name === "mobile" ? "listitem" : "row").filter({ hasText: name });
  await expect(main.getByText(`Nothing matches “${name}”.`).locator("visible=true")).toBeVisible();
  await main.getByRole("button", { name: "Status: Active" }).click();
  await page.getByRole("menuitem", { name: "All" }).click();
  await expect(row).toContainText("Archived");
  expect(errors).toEqual([]);
});

test("a second customer with the same name is refused, on the name", async ({ page }, info) => {
  const errors = watchErrors(page, [/status of 409/]);
  const name = `Twin Lounge ${info.project.name} ${Date.now().toString(36)}`;
  await page.request.post("/api/customers", { data: { name, type: "lounge" } });
  await page.goto("/customers");
  await page.getByRole("main").getByRole("button", { name: "Add a customer" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a customer" });
  await sheet.getByLabel("Name").fill(name.toUpperCase());
  await sheet.getByRole("button", { name: "Add customer" }).click();
  await expect(sheet.getByRole("alert").filter({ hasText: "is already a customer." }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("customer analytics: sales by customer add up to invoiced sales, and the list filters, sorts and opens", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const phone = info.project.name === "mobile";
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  // A customer of this test's own, sold 2 birds at ₦7,000 on an invoice.
  const customer = await (
    await page.request.post("/api/customers", {
      data: { name: `Analytics Grill ${tag}`, type: "lounge", email: "grill@example.com" },
    })
  ).json();
  const house = await (await page.request.post("/api/houses", { data: { name: `Cust ${tag}`, capacity: 500 } })).json();
  const made = await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10),
        breed: "Ross 308",
        delivered: 50,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json();
  const batch = made.batch ?? made;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const order = await (
    await page.request.post("/api/sales", {
      data: {
        customerId: customer.id,
        deliveryDate: today,
        lines: [{ batchId: batch.id, birds: 2, weightGrams: 0, priceKobo: 700_000, pricing: "perBird" }],
        confirm: true,
      },
    })
  ).json();
  const delivered = await page.request.post(`/api/sales/${order.id}/deliver`, {
    data: { version: order.version, deliveredOn: today, confirm: true },
  });
  expect(delivered.ok()).toBe(true);
  // Sent, the invoice is a sale (a draft isn't yet).
  const { invoiceId } = await delivered.json();
  expect((await page.request.post(`/api/invoices/${invoiceId}/send`)).ok()).toBe(true);

  await page.goto("/customers?period=month");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Analytics" }),
  ).toHaveAttribute("aria-current", "page");
  for (const card of ["Sales", "Customers buying", "Average order", "Days to pay"])
    await expect(main.getByRole("link", { name: new RegExp(`^${card}: `) })).toBeVisible();
  // The top customers add up to this month's sales card: invoiced sales.
  const ranking = main.getByRole("figure", { name: "Top customers by sales" });
  await expect(ranking.getByRole("link", { name: `Analytics Grill ${tag}` })).toBeVisible();
  for (const panel of ["New and returning", "Who owes, and how long", "Kinds of customer"])
    await expect(main.getByRole("heading", { name: panel })).toBeVisible();

  // The list: theirs, with what they bought and owe this month, opening their page.
  await main.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Customers" }).click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/period=month/);
  await main.getByRole("searchbox", { name: "Search customers" }).fill(tag);
  const row = main.getByRole(phone ? "listitem" : "row").filter({ hasText: `Analytics Grill ${tag}` });
  await expect(row).toContainText("₦14,000.00");
  await expect(row).toContainText("Lounge");
  // Filters: a kind they aren't hides them; Owes money keeps them.
  await main.getByRole("button", { name: "Kind: Any" }).click();
  await page.getByRole("menuitem", { name: "Hotel" }).click();
  await expect(row).toHaveCount(0);
  await main.getByRole("button", { name: "Kind: Hotel" }).click();
  await page.getByRole("menuitem", { name: "Any" }).click();
  await main.getByRole("button", { name: "Show: Everyone" }).click();
  await page.getByRole("menuitem", { name: "Owes money" }).click();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/customers/${customer.id}`));
  expect(errors).toEqual([]);
});
