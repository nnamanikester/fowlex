import { expect, type Locator, type Page } from "@playwright/test";

import { E2E_PASSWORD } from "./users";

/**
 * The Lagos day `days` before today ("YYYY-MM-DD"), as the app counts days. Not UTC's: between
 * 23:00 and midnight UTC, Lagos is already on the next day.
 */
export function lagosDaysAgo(days: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(
    new Date(Date.now() - days * 86_400_000),
  );
}

/** Signs in on the sign-in page as `email`. */
export async function signIn(page: Page, email: string, password = E2E_PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Goes to the sign-in page, signs in and waits to leave it. */
export async function signInAs(page: Page, email: string) {
  await page.goto("/auth/login");
  await signIn(page, email);
  await expect(page).not.toHaveURL(/\/auth\//);
}

/**
 * Collects console errors and uncaught exceptions; assert it's empty at the end. `expected` lists
 * errors a test causes on purpose (the browser logs a refused request, such as a 409, as an error).
 */
export function watchErrors(page: Page, expected: RegExp[] = []) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && !expected.some((re) => re.test(m.text())) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/**
 * Waits until React has made this element live (hydrated: its event handlers are attached), so a
 * single tap or keystroke lands. Server-drawn HTML shows before it reacts; a tap in between does
 * nothing. Waiting for this, not for time, keeps tests predictable.
 */
export async function ready(locator: Locator) {
  await locator.waitFor();
  const handle = await locator.elementHandle();
  await locator
    .page()
    .waitForFunction((el) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps$")), handle);
}

/** Waits for a dialog's opening animation to finish, so what's measured is where it comes to rest. */
export async function settled(locator: Locator) {
  await locator.evaluate(async (el) => {
    // Until nothing is still moving. An animation cancelled or replaced (a re-render can restart
    // one) rejects `finished`: it isn't running any more, so that counts as done.
    for (;;) {
      const running = el.getAnimations({ subtree: true }).filter((a) => a.playState === "running");
      if (!running.length) return;
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
  });
}

/**
 * Picks a choice in a searchable dropdown (our Select), like `selectOption` did on a native one:
 * by its value, its label (exactly), text it contains, or its place in the list.
 */
export async function choose(
  field: Locator,
  choice: string | { value?: string; label?: string; text?: string | RegExp; index?: number },
) {
  const want = typeof choice === "string" ? { value: choice, label: choice } : choice;
  await ready(field);
  await field.click();
  const list = field.page().getByRole("listbox");
  await list.waitFor();
  const options = list.getByRole("option");
  let option: Locator;
  if (want.index !== undefined) option = options.nth(want.index);
  // Text it contains, or a pattern it matches.
  else if (want.text !== undefined) option = options.filter({ hasText: want.text });
  else if (want.value !== undefined && (await list.locator(`[data-value="${want.value}"]`).count()))
    option = list.locator(`[data-value="${want.value}"]`);
  else option = options.filter({ hasText: new RegExp(`^${escape(want.label ?? want.value!)}$`) });
  await option.click();
  await list.waitFor({ state: "detached" });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * An expense in the Expenses list (`/expenses?view=list`): its table row on a computer, its card
 * on a phone, by words in its description. A tap opens it.
 */
export const expenseRow = (page: import("@playwright/test").Page, words: string) =>
  page
    .getByRole("main")
    .getByLabel(new RegExp(`^Open EXP-\\S+, .*${escape(words)}`))
    .locator("visible=true");

/**
 * A row of a list page's table (or its card on a phone), by what its "Open …" name starts with:
 * an invoice's or order's number, say. A tap opens it.
 */
export const openRow = (page: import("@playwright/test").Page, start: string | RegExp) =>
  page
    .getByRole("main")
    .getByLabel(typeof start === "string" ? new RegExp(`^Open ${escape(start)}`) : start)
    .locator("visible=true");

/** Sets a list's Show filter (Paid, Overdue…). */
export async function showOnly(page: import("@playwright/test").Page, label: string) {
  await page
    .getByRole("main")
    .getByRole("button", { name: /^Show: / })
    .click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
  await expect(page.getByRole("main").getByRole("button", { name: `Show: ${label}` })).toBeVisible();
}
