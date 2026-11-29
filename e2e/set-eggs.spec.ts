import { expect, test } from "@playwright/test";

import { ready, settled, watchErrors } from "./helpers";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test("set a breeder flock's day of eggs from its log: they leave the egg stock and hatch 21 days on", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const house = await (await page.request.post("/api/houses", { data: { name: `Set ${tag}`, capacity: 5000 } })).json();
  const flock = async (over: Record<string, unknown>) =>
    (
      await page.request.post("/api/batches", {
        data: {
          type: "layer",
          houseId: house.id,
          placedOn: daysAgo(200),
          breed: "Isa Brown",
          delivered: 1000,
          pricePerChickKobo: 70_000,
          pointOfLayAgeDays: 126,
          layWeeks: 52,
          confirm: true,
          ...over,
        },
      })
    ).json();
  const breeders = await flock({ breeder: true, cocks: 100 });
  const table = await flock({});
  for (const b of [breeders, table])
    expect(
      (
        await page.request.post("/api/logs", {
          data: { batchId: b.id, date: daysAgo(1), feedKg: 110, eggs: { collected: 930, cracked: 30 } },
        })
      ).ok(),
    ).toBe(true);
  const incubator = await (
    await page.request.post("/api/incubators", { data: { name: `Incubator ${tag}`, capacity: 5000 } })
  ).json();

  // One tap from the flock's daily log.
  await page.goto(`/batches/${breeders.id}?tab=logs`);
  const link = page.getByRole("main").getByRole("link", { name: "Set these eggs" });
  await ready(link);
  await link.click();
  const sheet = page.getByRole("dialog", { name: "Set eggs" });
  await settled(sheet);
  await expect(sheet.getByLabel("From breeder flock")).toHaveAttribute("data-value", breeders.id);
  await expect(sheet.getByText("900 of 900 good eggs left to set (30 trays).")).toBeVisible();
  await expect(sheet.getByLabel("Eggs to set")).toHaveValue("900");
  // Only breeder flocks' eggs can be set: the ordinary flock isn't offered.
  await sheet.getByLabel("From breeder flock").click();
  await expect(page.getByRole("option", { name: table.code })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await sheet.getByLabel("Eggs to set").fill("600");
  await sheet.getByLabel("In incubator").click();
  await page.getByRole("option", { name: incubator.name }).click();
  await sheet.getByRole("button", { name: "Set 600 eggs" }).click();
  const toast = page.getByText(new RegExp(`^S-\\d{4}-\\d{2}: 600 eggs set in ${incubator.name}, hatching `));
  await expect(toast).toBeVisible();
  const number = (await toast.textContent())!.split(":")[0];

  const row = page
    .getByRole("main")
    .getByRole("list", { name: "Eggs in the incubators" })
    .getByRole("listitem")
    .filter({ hasText: number });
  await expect(row).toContainText("Day 0 of 21");
  await expect(row).toContainText(`600 eggs from ${breeders.code} in ${incubator.name} · hatch `);

  // The egg stock shows the 20 trays leaving.
  const items = (await (await page.request.get("/api/inventory/items")).json()) as { id: string; category: string }[];
  await page.goto(`/inventory/${items.find((i) => i.category === "eggs")!.id}`);
  await expect(
    page.getByRole("main").getByRole("listitem").filter({ hasText: number }).filter({ hasText: "Set to hatch" }),
  ).toBeVisible();

  // The ordinary flock's log has no such link, and the server refuses its eggs.
  await page.goto(`/batches/${table.id}?tab=logs`);
  await expect(page.getByRole("main").getByText("930", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Set these eggs" })).toHaveCount(0);
  const refused = await page.request.post("/api/hatchery/settings", {
    data: { flockId: table.id, incubatorId: incubator.id, collectedOn: daysAgo(1), eggs: 30 },
  });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error.code).toBe("not_breeder");
  expect(errors).toEqual([]);
});
