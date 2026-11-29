import { expect, test } from "@playwright/test";

import { ready, watchErrors } from "./helpers";

const naira = (text: string) => {
  const m = text.match(/(-?)₦([\d,]+(?:\.\d\d)?)/)!;
  return Math.round(Number(m[2].replace(/,/g, "")) * 100) * (m[1] ? -1 : 1);
};

test("the what-if planner: dearer feed costs profit, the break-even price rises, and plans are kept to compare", async ({
  page,
}, info) => {
  const errors = watchErrors(page);
  await page.goto("/forecasts");
  await page.getByRole("link", { name: "What if…" }).click();
  await expect(page).toHaveURL(/\/forecasts\/what-if$/);
  const main = page.getByRole("main");
  const card = (label: string) =>
    main
      .getByText(label, { exact: true })
      .first()
      .locator("xpath=ancestor::*[contains(., '₦') or contains(., '–')][1]");
  const breakEven = async () => naira(await card("Break-even price").innerText());

  const before = { breakEven: await breakEven() };
  await expect(card("Profit a month")).toContainText("As things are");

  // Feed ₦1,000 a bag dearer: ten steps of ₦100.
  const feed = main.getByRole("slider", { name: "Feed price, a 25 kg bag" });
  await ready(feed);
  await feed.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
  await expect(card("Profit a month")).toContainText(/less than now/);
  const feedRow = main.getByRole("term").filter({ hasText: /^Feed\s*[\d,]+ kg$/ });
  const feedKg = Number((await feedRow.innerText()).match(/([\d,]+) kg/)![1].replace(/,/g, ""));
  const batches = Number((await main.getByRole("slider", { name: "Batches a month" }).inputValue()) || 0);
  // Each kg of feed costs ₦40 more (₦1,000 ÷ 25 kg), for each batch a month; the kg shown is
  // rounded, so to within half a kg's ₦40.
  const less = (await card("Profit a month").innerText()).match(/(₦[\d,.]+) less than now/)![1];
  expect(Math.abs(naira(less) - feedKg * 4_000 * batches)).toBeLessThanOrEqual(2_000 * batches);
  expect(await breakEven()).toBeGreaterThan(before.breakEven);

  // Kept under a name, it's in the list to compare; then back to the farm as it is.
  const name = `Dear feed ${info.project.name} ${Date.now().toString(36)}`;
  await ready(main.getByLabel("Name this plan"));
  await main.getByLabel("Name this plan").fill(name);
  await main.getByRole("button", { name: "Keep this plan" }).click();
  await expect(page.getByText(`Kept "${name}" to compare.`)).toBeVisible();
  const row = main.getByRole("list", { name: "Plans kept" }).getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();
  await main.getByRole("button", { name: "Back to my farm" }).click();
  await expect(card("Profit a month")).toContainText("As things are");
  await row.getByRole("button", { name: "Try it" }).click();
  await expect(card("Profit a month")).toContainText(/less than now/);
  await row.getByRole("button", { name: `Delete ${name}` }).click();
  await expect(page.getByText(`Deleted "${name}".`)).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("tapping a slider's number lets you type an exact one", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/forecasts/what-if");
  const main = page.getByRole("main");
  const slider = main.getByRole("slider", { name: "Feed price, a 25 kg bag" });
  const number = main.getByRole("button", { name: /^Feed price, a 25 kg bag: ₦[\d,.]+\. Type a number$/ });
  await ready(number);
  await number.click();
  const box = main.getByRole("textbox", { name: "Feed price, a 25 kg bag" });
  await expect(box).toBeFocused();

  // Not a number: it says so and waits.
  await box.fill("lots");
  await box.press("Enter");
  await expect(main.getByRole("alert")).toHaveText("Enter a number.");
  await expect(box).toBeVisible();

  // ₦25,000 exactly, beyond where the slider started: the slider follows, and so does the plan.
  await box.fill("25,000");
  await box.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(number).toBeFocused();
  await expect(slider).toHaveAttribute("aria-valuetext", "₦25,000");
  await expect(main.getByRole("button", { name: "Back to my farm" })).toBeVisible();

  // Escape keeps what was there; a death rate is typed in per cent.
  await number.click();
  await box.fill("1");
  await box.press("Escape");
  await expect(slider).toHaveAttribute("aria-valuetext", "₦25,000");
  await main.getByRole("button", { name: /^Death rate: / }).click();
  const death = main.getByRole("textbox", { name: "Death rate" });
  await death.fill("120");
  await death.press("Enter");
  await expect(main.getByRole("alert")).toHaveText("Enter 0 to 100.");
  await death.fill("8.5");
  await death.blur();
  await expect(main.getByRole("slider", { name: "Death rate" })).toHaveAttribute("aria-valuetext", "8.5%");
  expect(errors).toEqual([]);
});
