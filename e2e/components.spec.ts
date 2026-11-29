import { expect, test } from "@playwright/test";

import { choose, ready, watchErrors } from "./helpers";

/** Step 1.3's check: /design renders every component with no console errors, and they all work. */
test("design page components work with no console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/design");
  await expect(page.getByRole("heading", { name: "Design system", level: 1 })).toBeVisible();

  // Menu: opens, moves with the keyboard, closes on Escape and gives focus back.
  const menuButton = page.getByRole("button", { name: "Batch actions" });
  // Once the page is interactive: a button replaced while hydrating takes the focus with it.
  await ready(menuButton);
  await menuButton.click();
  await expect(page.getByRole("menu", { name: "Batch actions" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Start a sale" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(menuButton).toBeFocused();

  // Filter menu: choosing a value relabels the pill.
  await page.getByRole("button", { name: "Status: Overdue" }).click();
  await page.getByRole("menuitem", { name: "Paid" }).click();
  await expect(page.getByRole("button", { name: "Status: Paid" })).toBeVisible();

  // Modal: opens with its title, closes on Escape.
  await page.getByRole("button", { name: "Open a modal" }).click();
  const modal = page.getByRole("dialog", { name: "Record deaths" });
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();

  // Sheet: opens and closes with its button.
  await page.getByRole("button", { name: "Open a sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Starter feed, 25 kg bag" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  // Confirm dialog: the destructive button wakes up only once the batch code is typed.
  await page.getByRole("button", { name: "Confirm a delete" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this batch?" });
  const del = confirm.getByRole("button", { name: "Delete batch" });
  await expect(del).toBeDisabled();
  await confirm.getByRole("textbox").fill("b-2026-07");
  await expect(del).toBeEnabled();
  await del.click();
  await expect(confirm).toBeHidden();
  // Opening it again starts with an empty box.
  await page.getByRole("button", { name: "Confirm a delete" }).click();
  await expect(confirm.getByRole("textbox")).toHaveValue("");
  await confirm.getByRole("button", { name: "Cancel" }).click();

  // Popover and toast.
  await page.getByRole("button", { name: "What is FCR?" }).click();
  await expect(page.getByRole("dialog", { name: "What is FCR?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Toast" }).click();
  await expect(page.getByText("Expense recorded.")).toBeVisible();

  expect(errors).toEqual([]);
});

test("a dropdown you can search: type, pick, by mouse or keyboard", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/design");
  const bank = page.getByRole("combobox", { name: "Bank", exact: true });
  await ready(bank);
  await expect(bank).toHaveText("Choose a bank");

  // Typing narrows the list; a group's name finds its banks too.
  await bank.click();
  const list = page.getByRole("listbox");
  await page.getByRole("searchbox", { name: "Search Bank" }).fill("zen");
  await expect(list.getByRole("option")).toHaveText(["Zenith Bank"]);
  await page.getByRole("searchbox", { name: "Search Bank" }).fill("popular");
  await expect(list.getByRole("option")).toHaveText(["Guaranty Trust Bank", "Access Bank"]);
  await page.getByRole("searchbox", { name: "Search Bank" }).fill("nothing like it");
  await expect(list).toContainText("Nothing matches");
  await page.getByRole("searchbox", { name: "Search Bank" }).fill("first");
  await list.getByRole("option", { name: "First Bank of Nigeria" }).click();
  await expect(list).toHaveCount(0);
  await expect(bank).toHaveText("First Bank of Nigeria");
  await expect(bank).toHaveAttribute("data-value", "011");
  await expect(bank).toBeFocused();

  // By keyboard: typing on the field opens it with the search started; arrows and Enter pick.
  await page.keyboard.press("w");
  await expect(page.getByRole("searchbox", { name: "Search Bank" })).toHaveValue("w");
  await page.keyboard.press("Enter");
  await expect(bank).toHaveText("Wema Bank");
  // The arrows start from the current choice: one up from Wema is Zenith.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(bank).toHaveAttribute("data-value", "057");
  // A closed bank can't be picked; Escape and a tap outside close the list.
  await bank.click();
  await page.getByRole("option", { name: "Closed Bank" }).click();
  await expect(bank).toHaveAttribute("data-value", "057");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await bank.click();
  await page.mouse.click(5, 5);
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await choose(bank, { label: "Access Bank" });
  await expect(bank).toHaveText("Access Bank");
  expect(errors).toEqual([]);
});
