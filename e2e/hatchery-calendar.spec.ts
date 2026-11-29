import { expect, test } from "@playwright/test";

import { ready, watchErrors } from "./helpers";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const shortDay = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  );

test("with three settings running, the calendar shows each hatch day, and the log warns of tomorrow's", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  const tag = `${info.project.name} ${Date.now().toString(36)}`;
  const house = await (
    await page.request.post("/api/houses", { data: { name: `Calendar ${tag}`, capacity: 5000 } })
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
  const incubator = await (
    await page.request.post("/api/incubators", { data: { name: `Incubator ${tag}`, capacity: 5000 } })
  ).json();
  // Set 20, 10 and 2 days ago: hatching tomorrow, in 11 days and in 19.
  const settings: { number: string; hatchOn: string }[] = [];
  for (const ago of [20, 10, 2]) {
    expect(
      (
        await page.request.post("/api/logs", {
          data: { batchId: flock.id, date: daysAgo(ago + 1), feedKg: 110, eggs: { collected: 300, cracked: 0 } },
        })
      ).ok(),
    ).toBe(true);
    const made = await page.request.post("/api/hatchery/settings", {
      data: {
        flockId: flock.id,
        incubatorId: incubator.id,
        collectedOn: daysAgo(ago + 1),
        setOn: daysAgo(ago),
        eggs: 300,
      },
    });
    expect(made.ok()).toBe(true);
    settings.push(await made.json());
  }

  await page.goto("/hatchery");
  const main = page.getByRole("main");
  await ready(main.getByRole("link", { name: "Settings" }).first());
  const calendar = main.locator("section").filter({ has: page.getByRole("heading", { name: "Hatchery calendar" }) });
  for (const s of settings) {
    // Marked on the calendar on its day, and listed as coming up (the first few shown).
    await expect(calendar.getByRole("gridcell", { name: new RegExp(`Hatch day ${s.number}`) })).toHaveAttribute(
      "aria-label",
      new RegExp(`^${shortDay(s.hatchOn)}:`),
    );
  }
  await expect(
    calendar.getByRole("listitem").filter({ hasText: settings[0].number }).filter({ hasText: "Hatch day" }),
  ).toContainText(shortDay(settings[0].hatchOn));
  await expect(main.getByText("Chicks hatched", { exact: true }).first()).toBeVisible();
  // However many settings fill the calendar, the page stays as wide as the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(
    true,
  );

  // Every setting in the list.
  await main.getByRole("link", { name: "Settings" }).first().click();
  await expect(page).toHaveURL(/view=list/);
  for (const s of settings) {
    await page.getByLabel("Search settings").fill(s.number);
    await expect(main.getByText(s.number, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  }

  // The day before hatch, the daily log says so.
  await page.goto("/log");
  const due = page.getByRole("complementary", { name: "In the hatchery" });
  await expect(due).toContainText(`Tomorrow: hatch day ${settings[0].number}, 300 eggs in ${incubator.name}`);
  expect(errors).toEqual([]);
});
