import { expect, test } from "@playwright/test";

import { signInAs, watchErrors } from "./helpers";
import { E2E_USERS } from "./users";

test("staff log a layer flock's eggs and its day's numbers in one form", async ({ page, browser, baseURL }, info) => {
  // The owner places layers of this test's own, already laying.
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Hens ${tag}`, capacity: 3000 } })
  ).json();
  const batch = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: new Date(Date.now() - 150 * 86_400_000).toISOString().slice(0, 10),
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        confirm: true,
      },
    })
  ).json();
  const code = batch.code as string;

  const staff = await browser.newPage({ ...info.project.use, baseURL, storageState: { cookies: [], origins: [] } });
  const errors = watchErrors(staff);
  await signInAs(staff, E2E_USERS.staff.email);
  await staff.goto(`/log?batch=${batch.id}`);
  await expect(staff.getByRole("radio", { name: new RegExp(code) })).toBeChecked();
  await staff.getByRole("button", { name: "One more death" }).click();
  await staff.getByLabel("Trays").fill("29");
  await staff.getByLabel("Loose eggs").fill("12");
  await staff.getByLabel("Cracked").fill("2");
  await expect(staff.getByText("882 eggs · 880 good")).toBeVisible();
  await staff.getByLabel("Feed used (kg)").fill("110");
  await staff.getByRole("button", { name: "Save log for today" }).click();
  await expect(staff.getByText(`Logged ${code} for today.`)).toBeVisible();
  // It opens again as it was saved.
  await expect(staff.getByLabel("Trays")).toHaveValue("29");
  await expect(staff.getByLabel("Deaths")).toHaveValue("1");
  expect(errors).toEqual([]);
  await staff.close();

  // The batch shows the day's eggs beside its deaths and feed.
  await page.goto(`/batches/${batch.id}?tab=logs`);
  await expect(page.getByText("882 eggs (29 trays and 12 eggs), 2 cracked")).toBeVisible();
});
