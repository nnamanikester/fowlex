import { expect, test } from "@playwright/test";

import { choose, ready, settled, watchErrors } from "./helpers";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test("candle 600 eggs with 48 clears: 92% fertile; then move them to the hatcher on day 18", async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Candle ${tag}`, capacity: 5000 } })
  ).json();
  const flock = await (
    await page.request.post("/api/batches", {
      data: {
        type: "layer",
        houseId: house.id,
        placedOn: daysAgo(220),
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
  for (const d of [9, 19])
    expect(
      (
        await page.request.post("/api/logs", {
          data: { batchId: flock.id, date: daysAgo(d), feedKg: 110, eggs: { collected: 900, cracked: 0 } },
        })
      ).ok(),
    ).toBe(true);
  const setter = await (
    await page.request.post("/api/incubators", { data: { name: `Setter ${tag}`, capacity: 5000, role: "setter" } })
  ).json();
  const hatcher = await (
    await page.request.post("/api/incubators", { data: { name: `Hatcher ${tag}`, capacity: 5000, role: "hatcher" } })
  ).json();
  const set = async (collected: number, on: number) =>
    (
      await page.request.post("/api/hatchery/settings", {
        data: {
          flockId: flock.id,
          incubatorId: setter.id,
          collectedOn: daysAgo(collected),
          setOn: daysAgo(on),
          eggs: 600,
        },
      })
    ).json();
  const week = await set(9, 8);
  const older = await set(19, 18);

  await page.goto("/hatchery");
  const main = page.getByRole("main");
  const candle = main.getByRole("button", { name: `Candle ${week.number}` });
  await ready(candle);
  await candle.click();
  const sheet = page.getByRole("dialog", { name: `Candle ${week.number}` });
  await settled(sheet);
  await sheet.getByLabel("Clear eggs").fill("48");
  await sheet.getByLabel("Early dead").fill("0");
  await expect(sheet.getByText("92%", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("radio", { name: "Back to stock to sell" })).toBeChecked();
  await sheet.getByRole("button", { name: "Save candling" }).click();
  await expect(page.getByText(`${week.number} candled: 92% fertile, 552 eggs still in.`)).toBeVisible();
  const row = main
    .getByRole("list", { name: "Eggs in the incubators" })
    .getByRole("listitem")
    .filter({ hasText: week.number });
  await expect(row).toContainText("92% fertile");
  await expect(row).toContainText("552 still in");
  // Not yet day 16: no move for this one.
  await expect(main.getByRole("button", { name: `Move to hatcher ${week.number}` })).toHaveCount(0);

  // Day 18: the older setting moves to the hatcher with its late dead out.
  await main.getByRole("button", { name: `Move to hatcher ${older.number}` }).click();
  const move = page.getByRole("dialog", { name: `Move ${older.number} to hatch` });
  await settled(move);
  await choose(move.getByLabel("Into"), { label: hatcher.name });
  await move.getByLabel("Late dead").fill("12");
  await move.getByRole("button", { name: "Save the move" }).click();
  await expect(page.getByText(`${older.number}: 588 eggs in ${hatcher.name}.`)).toBeVisible();
  await expect(
    main.getByRole("list", { name: "Eggs in the incubators" }).getByRole("listitem").filter({ hasText: older.number }),
  ).toContainText(`in ${hatcher.name} · hatch`);
  expect(errors).toEqual([]);
});
