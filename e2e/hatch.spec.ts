import { expect, type Page, test } from "@playwright/test";

import { choose, ready, settled, watchErrors } from "./helpers";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/** 600 eggs of this test's own set 21 days ago and candled on day 8 with 48 clears (552 fertile). */
async function dueToHatch(page: Page, tag: string) {
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Breeders ${tag}`, capacity: 5000 } })
  ).json();
  const flock = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: daysAgo(230),
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        breeder: true,
        cocks: 100,
        confirm: true,
      },
    })
  ).json();
  expect(
    (
      await page.request.post("/api/logs", {
        data: { batchId: flock.id, date: daysAgo(22), feedKg: 110, eggs: { collected: 900, cracked: 0 } },
      })
    ).ok(),
  ).toBe(true);
  const incubator = await (
    await page.request.post("/api/incubators", { data: { name: `Incubator ${tag}`, capacity: 5000 } })
  ).json();
  const setting = await (
    await page.request.post("/api/hatchery/settings", {
      data: { flockId: flock.id, incubatorId: incubator.id, collectedOn: daysAgo(22), setOn: daysAgo(21), eggs: 600 },
    })
  ).json();
  const candled = await page.request.post(`/api/hatchery/settings/${setting.id}/candling`, {
    data: { on: daysAgo(13), clear: 48, earlyDead: 0, clearsTo: "discarded", version: setting.version },
  });
  expect(candled.ok()).toBe(true);
  return (await candled.json()) as { id: string; number: string; version: number };
}

test("hatch 497 of 600 eggs: 82.8% of set, 90% of fertile, placed as a new batch", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const setting = await dueToHatch(page, tag);
  const brooder = await (
    await page.request.post("/api/houses", { data: { name: `Brooder ${tag}`, capacity: 5000 } })
  ).json();

  await page.goto("/hatchery");
  const main = page.getByRole("main");
  const hatch = main.getByRole("button", { name: `Hatch ${setting.number}` });
  await ready(hatch);
  await hatch.click();
  const sheet = page.getByRole("dialog", { name: `Hatch ${setting.number}` });
  await settled(sheet);
  await sheet.getByLabel("Hatched").fill("497");
  await sheet.getByLabel("Culled").fill("0");
  await sheet.getByLabel("Dead in shell").fill("55");
  await expect(sheet.getByText("82.8%", { exact: true })).toBeVisible();
  await expect(sheet.getByText("90%", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("radio", { name: "Into a new batch" })).toBeChecked();
  await choose(sheet.getByLabel("Into house"), { text: new RegExp(`^Brooder ${tag}`) });
  await sheet.getByRole("button", { name: "Place 497 chicks" }).click();
  const toast = page.getByText(
    new RegExp(`^${setting.number} hatched: 497 chicks in B-\\d{4}-\\d{2}, 82\\.8% of the eggs set\\.$`),
  );
  await expect(toast).toBeVisible();
  const code = (await toast.textContent())!.match(/B-\d{4}-\d{2}/)![0];

  const row = main
    .getByRole("list", { name: "Hatched settings" })
    .getByRole("listitem")
    .filter({ hasText: setting.number });
  await expect(row).toContainText("82.8% of set");
  await expect(row).toContainText("90% of fertile");
  await row.getByRole("link", { name: code }).click();
  await expect(page).toHaveURL(/\/batches\/[a-f\d]{24}/);
  await expect(page.getByRole("main").getByText("Own hatchery").first()).toBeVisible();
  await expect(page.getByRole("main").getByText("497").first()).toBeVisible();
  expect(brooder.id).toBeTruthy();
  expect(errors).toEqual([]);
});

test("hatch into stock, then sell day-old chicks by the chick on an order", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const setting = await dueToHatch(page, tag);
  const hatched = await page.request.post(`/api/hatchery/settings/${setting.id}/hatch`, {
    data: { hatched: 497, culls: 7, deadInShell: 55, to: "stock", version: setting.version },
  });
  expect(hatched.ok()).toBe(true);
  const customer = await (
    await page.request.post("/api/customers", { data: { name: `Agro ${tag}`, type: "other" } })
  ).json();

  await page.goto(`/customers/${customer.id}`);
  const main = page.getByRole("main");
  const add = main.getByRole("button", { name: "New order" });
  await ready(add);
  await add.click();
  const sheet = page.getByRole("dialog", { name: "New order" });
  await settled(sheet);
  await sheet.getByRole("radio", { name: "Chicks", exact: true }).click();
  await expect(sheet.getByLabel("From batch")).toHaveCount(0);
  await sheet.getByLabel("Chicks", { exact: true }).fill("100");
  await sheet.getByLabel("Price a chick").fill("500");
  await expect(sheet.getByText("₦50,000.00").first()).toBeVisible();
  await sheet.getByRole("button", { name: "Book order" }).click();
  const booked = page.getByText(/^SO-\d{4}-\d{4} booked for Agro /);
  await expect(booked).toBeVisible();
  const number = (await booked.textContent())!.split(" ")[0];
  const row = main.getByRole("listitem").filter({ hasText: number });
  await expect(row).toContainText("100 day-old chicks");
  await row.getByRole("button").click();
  await page
    .getByRole("dialog", { name: new RegExp(`^${number}`) })
    .getByRole("button", { name: "Delivered" })
    .click();
  await page
    .getByRole("dialog", { name: /^Deliver SO-/ })
    .getByRole("button", { name: "Mark delivered" })
    .click();
  await expect(page.getByText(`${number} delivered: 100 day-old chicks off the farm.`)).toBeVisible();
  expect(errors).toEqual([]);
});
