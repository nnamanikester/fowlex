import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * A part owns its data (Phase 17, docs/parts.md): a page only lays its parts out and passes them
 * ids and the period. So a page.tsx awaits nothing but who is asking and what they asked for (the
 * session, the farm in view, the address, today), and every card, list and chart awaits its own
 * loader in its own file, inside a <Part>. A page that must have data first is listed below with
 * why. The list only shrinks: a page split into parts fails the test until it's taken off.
 *
 * The marketing site (src/app/site) is drawn whole, with no script of its own, and isn't checked.
 */
const CONTEXT = new Set([
  // Who is asking, and whether they may.
  "requireUser",
  "getCurrentUser",
  "requireAdminPage",
  "verifyAdminSession",
  "verifySession",
  "loadEntitlements",
  "hasFeature",
  // The farm in view.
  "pageFarm",
  "farmsInView",
  "farmIdsOf",
  "recordFarm",
  "moneyScopeOf",
  // What they asked for, and when.
  "params",
  "searchParams",
  "cookies",
  "headers",
  "connection",
  "requestToday",
  // A public page waiting its turn (rate limits).
  "pageWait",
]);

const REASONS = [
  "a redirect that needs the record",
  "notFound for a missing record",
  "one thing: the page is its record",
  "sign-in and sign-up: one step a screen",
  "waiting for 17.2",
  "waiting for 17.3",
  "waiting for 17.4",
  "waiting for 17.5",
  "waiting for 17.6",
  "waiting for 17.7",
  "waiting for 17.8",
  "waiting for 17.9",
  "waiting for 17.10",
  "waiting for 17.11",
  "waiting for 17.12",
] as const;

const EXCEPTIONS: Record<string, (typeof REASONS)[number]> = {
  "src/app/(dashboard)/page.tsx": "waiting for 17.2",
  "src/app/(dashboard)/today/page.tsx": "waiting for 17.2",
  "src/app/(dashboard)/batches/[id]/page.tsx": "waiting for 17.3",
  "src/app/(dashboard)/batches/compare/page.tsx": "waiting for 17.3",
  "src/app/(dashboard)/batches/houses/[id]/page.tsx": "waiting for 17.3",
  "src/app/(dashboard)/batches/houses/page.tsx": "waiting for 17.3",
  "src/app/(dashboard)/batches/page.tsx": "waiting for 17.3",
  "src/app/(dashboard)/log/page.tsx": "waiting for 17.4",
  "src/app/(dashboard)/hatchery/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/inventory/[id]/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/inventory/count/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/inventory/equipment/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/inventory/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/suppliers/[id]/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/suppliers/page.tsx": "waiting for 17.5",
  "src/app/(dashboard)/customers/[id]/page.tsx": "waiting for 17.6",
  "src/app/(dashboard)/customers/page.tsx": "waiting for 17.6",
  "src/app/(dashboard)/sales/page.tsx": "waiting for 17.6",
  "src/app/(dashboard)/contracts/[id]/page.tsx": "waiting for 17.7",
  "src/app/(dashboard)/contracts/page.tsx": "waiting for 17.7",
  "src/app/(dashboard)/invoices/page.tsx": "waiting for 17.7",
  "src/app/(dashboard)/expenses/categories/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/expenses/check/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/expenses/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/finance/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/forecasts/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/forecasts/what-if/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/reports/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/wallet/page.tsx": "waiting for 17.8",
  "src/app/(dashboard)/payroll/[id]/page.tsx": "waiting for 17.9",
  "src/app/(dashboard)/payroll/page.tsx": "waiting for 17.9",
  "src/app/(dashboard)/people/[id]/page.tsx": "waiting for 17.9",
  "src/app/(dashboard)/people/attendance/page.tsx": "waiting for 17.9",
  "src/app/(dashboard)/people/page.tsx": "waiting for 17.9",
  "src/app/(dashboard)/account/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/help/[slug]/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/help/messages/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/help/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/help/topics/[category]/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/audit/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/billing/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/brand/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/farms/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/houses/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/payments/page.tsx": "waiting for 17.10",
  "src/app/(dashboard)/settings/users/page.tsx": "waiting for 17.10",
  "src/app/order/[slug]/page.tsx": "waiting for 17.11",
  "src/app/pay/[token]/page.tsx": "waiting for 17.11",
  "src/app/portal/invoices/[id]/page.tsx": "waiting for 17.11",
  "src/app/portal/page.tsx": "waiting for 17.11",
  "src/app/setup/page.tsx": "waiting for 17.11",
  "src/app/admin/(console)/account/page.tsx": "waiting for 17.12",
  "src/app/admin/(console)/operations/page.tsx": "waiting for 17.12",
  "src/app/admin/(console)/page.tsx": "waiting for 17.12",
  "src/app/admin/(console)/plans/[key]/edit/page.tsx": "waiting for 17.12",
  "src/app/admin/(console)/plans/[key]/page.tsx": "waiting for 17.12",
  "src/app/admin/(console)/usage/page.tsx": "waiting for 17.12",
  "src/app/auth/choose/page.tsx": "sign-in and sign-up: one step a screen",
  "src/app/auth/invite/page.tsx": "sign-in and sign-up: one step a screen",
  "src/app/auth/signup/page.tsx": "sign-in and sign-up: one step a screen",
  "src/app/auth/confirm-email/page.tsx": "sign-in and sign-up: one step a screen",
};

const root = join(__dirname, "..", "..");
const app = __dirname;
const site = join(app, "site");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === site) return [];
    if (statSync(path).isDirectory()) return pages(path);
    return name === "page.tsx" ? [path] : [];
  });
}

/** What a page awaits besides who is asking and what they asked for: `await overview(`, `await Promise.all(`. */
function dataAwaited(text: string): string[] {
  const awaited = [...text.matchAll(/\bawait\s+(?:\(\s*)?([A-Za-z_$][\w$]*)(?:\.([A-Za-z_$][\w$]*))?/g)].map(
    ([, name, member]) => (member ? `${name}.${member}` : name),
  );
  return [...new Set(awaited.filter((name) => !CONTEXT.has(name)))];
}

const all = pages(app).map((path) => relative(root, path).split("\\").join("/"));

describe("pages lay out parts, and parts bring their own data", () => {
  it("finds the app's pages", () => {
    expect(all.length).toBeGreaterThan(80);
  });

  it.each(all.filter((path) => !EXCEPTIONS[path]))("%s awaits no data of its own", (path) => {
    expect(dataAwaited(readFileSync(join(root, path), "utf8"))).toEqual([]);
  });

  it("lists only pages that still need it, each with a reason", () => {
    for (const [path, reason] of Object.entries(EXCEPTIONS)) {
      expect(REASONS, path).toContain(reason);
      expect(all, `${path} is gone: take it off the list`).toContain(path);
      expect(
        dataAwaited(readFileSync(join(root, path), "utf8")).length,
        `${path} awaits no data now: take it off the list`,
      ).toBeGreaterThan(0);
    }
  });
});

describe("what counts as a page's own data", () => {
  it("is any await but the session, the farm in view, the address and today", () => {
    expect(
      dataAwaited(`
        const user = await requireUser();
        const now = await requestToday();
        const { id } = await params;
        const asked = readRange(await searchParams, now);
        const farm = await pageFarm(user, asked.farm);
      `),
    ).toEqual([]);
    expect(
      dataAwaited(`
        const [items, batches] = await Promise.all([loadItems(f), loadBatches(f)]);
        const data = await overview(scope, now);
        const more = await (sums(user));
      `),
    ).toEqual(["Promise.all", "overview", "sums"]);
  });
});
