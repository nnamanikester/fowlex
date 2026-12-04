import { expect, test } from "@playwright/test";

import { choose, lagosDaysAgo, ready, settled, watchErrors } from "./helpers";

const daysAgo = lagosDaysAgo;

test("a breeder flock keeps cocks with its hens, shows hens to a cock and warns past 1 to 12", async ({
  page,
}, info) => {
  const errors = watchErrors(page, [/status of 409/]);
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Breeders ${info.project.name} ${Date.now().toString(36)}`, capacity: 3000 },
    })
  ).json();
  await page.goto("/batches");
  const open = page.getByRole("button", { name: "Chicks already here" }).filter({ visible: true }).first();
  await ready(open);
  await open.click();
  const sheet = page.getByRole("dialog", { name: "New batch" });
  await settled(sheet);
  await sheet.getByRole("radio", { name: "Layers: eggs" }).click();
  await choose(sheet.getByLabel("House"), { text: new RegExp(`^${house.name} —`) });
  await sheet.getByLabel("Placed on").fill(daysAgo(150));
  await sheet.getByLabel("Breed").fill("Isa Brown");
  await sheet.getByLabel("Chicks delivered").fill("1000");
  await sheet.getByLabel("Price per chick").fill("700");
  await sheet.getByRole("switch", { name: "Kept with cocks for hatching" }).click();
  await sheet.getByLabel("Cocks with the hens").fill("100");
  await expect(sheet.getByText("1 cock to 10 hens. About 1 to 10 is right.")).toBeVisible();
  // The cocks were bought with the hens: their price goes into the same chicks expense.
  await sheet.getByLabel("Price per cock").fill("1500");
  await sheet.getByRole("button", { name: "Place batch" }).click();
  // Placed 150 days back: asked to confirm, as for any earlier batch.
  await sheet
    .getByRole("alert")
    .filter({ hasText: "That's 150 days ago." })
    .getByRole("button", { name: "Place anyway" })
    .click();
  const toast = page.getByText(/^B-\d{4}-\d{2,} placed: 1,000 birds in /);
  await expect(toast).toBeVisible();
  const code = (await toast.textContent())!.split(" ")[0];

  await page.getByRole("link", { name: new RegExp(code) }).click();
  const main = page.getByRole("main");
  await expect(main.getByText("100 of 100 cocks")).toBeVisible();
  // 1,000 hens at ₦700 and 100 cocks at ₦1,500.
  await expect(main.getByText("₦850,000.00").first()).toBeVisible();
  await expect(main.getByText("1 to 10", { exact: true })).toBeVisible();
  await expect(main.getByRole("alert").filter({ hasText: "hens to each cock" })).toHaveCount(0);

  // Twenty cocks die: 1,000 hens to 80 cocks is 1 to 12.5, too few for fertile eggs.
  const batchId = page.url().split("/").pop()!;
  const logged = await page.request.post("/api/logs", {
    data: { batchId, date: daysAgo(1), feedKg: 110, cockDeaths: 20 },
  });
  expect(logged.ok()).toBe(true);
  await page.reload();
  await expect(main.getByText("80 of 100 cocks")).toBeVisible();
  await expect(main.getByText("1 to 12.5", { exact: true })).toBeVisible();
  await expect(main.getByRole("alert").filter({ hasText: "More than 12 hens to each cock" })).toBeVisible();

  // The daily log asks for cocks that died, for this flock only.
  await page.goto(`/log?batch=${batchId}`);
  await expect(page.getByText("80 cocks with the hens. Deaths above are hens.")).toBeVisible();
  await expect(page.getByRole("button", { name: "One more cock death" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("an ordinary layer flock has no cocks to count", async ({ page }, info) => {
  const errors = watchErrors(page);
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Table eggs ${info.project.name} ${Date.now().toString(36)}`, capacity: 3000 },
    })
  ).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: daysAgo(150),
        breed: "Isa Brown",
        delivered: 500,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        confirm: true,
      },
    })
  ).json();
  await page.goto(`/batches/${batch.id}`);
  await expect(page.getByRole("main").getByRole("heading", { name: "Laying", exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText("Hens to a cock")).toHaveCount(0);
  await page.goto(`/log?batch=${batch.id}`);
  await expect(page.getByLabel("Feed used (kg)")).toBeVisible();
  await expect(page.getByRole("button", { name: "One more cock death" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
