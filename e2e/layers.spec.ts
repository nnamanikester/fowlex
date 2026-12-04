import { expect, test } from "@playwright/test";

import { choose, watchErrors } from "./helpers";

test("place a layer batch: it shows when it starts laying, and no sale-weight numbers", async ({ page }, info) => {
  const errors = watchErrors(page, [/status of 409/]);
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Layer house ${info.project.name} ${Date.now().toString(36)}`, capacity: 2000 },
    })
  ).json();
  await page.goto("/batches");
  await page.getByRole("button", { name: "Chicks already here" }).filter({ visible: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "New batch" });
  await sheet.getByRole("radio", { name: "Layers: eggs" }).click();
  // The sale targets give way to point of lay and the laying period.
  await expect(sheet.getByLabel("Sell at (days)")).toHaveCount(0);
  await expect(sheet.getByLabel("Start laying at (weeks old)")).toHaveValue("18");
  await expect(sheet.getByLabel("Laying for (weeks)")).toHaveValue("52");
  await choose(sheet.getByLabel("House"), { text: new RegExp(`^${house.name} —`) });
  await sheet.getByLabel("Breed").fill("Isa Brown");
  await sheet.getByLabel("Chicks delivered").fill("500");
  await sheet.getByLabel("Price per chick").fill("700");
  await sheet.getByLabel("Start laying at (weeks old)").fill("19");
  await expect(sheet.getByText(/^Point of lay \d+ \w+ \d{4}$/)).toBeVisible();
  await sheet.getByRole("button", { name: "Place batch" }).click();

  const toast = page.getByText(/^B-\d{4}-\d{2,} placed: 500 birds in /);
  await expect(toast).toBeVisible();
  const code = (await toast.textContent())!.split(" ")[0];
  const card = page.getByRole("link", { name: new RegExp(code) });
  await expect(card).toContainText("Rearing");
  await expect(card).toContainText("19 weeks to point of lay");

  await card.click();
  const main = page.getByRole("main");
  await expect(main.getByText("19 weeks to point of lay").first()).toBeVisible();
  await expect(main.getByRole("heading", { name: "Laying", exact: true })).toBeVisible();
  await expect(main.getByText("19 weeks old")).toBeVisible();
  // No broiler numbers: no sale weight, no heading-to-sale projection, no FCR.
  for (const broiler of ["To target", "Heading to sale", "Weight at sale", "Target weight"])
    await expect(main.getByText(broiler, { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
