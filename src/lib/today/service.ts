import "server-only";

import { can } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { periodRange } from "@/lib/analytics/period";
import { batchAlerts } from "@/lib/batches/alerts";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { farmIdsOf } from "@/lib/farms/service";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { openStoreChecks } from "@/lib/inventory/store-check";
import { invoiceAnalytics } from "@/lib/invoices/analytics";
import { loadBatches, loadItems } from "@/lib/page-data";
import { orderSums } from "@/lib/sales/service";
import { DailyLogModel } from "@/models/daily-log";

/**
 * Something that needs someone today, and where to do it: a screen (`href`), or a flow opened right
 * here (`open`, through the flow host) when the person may and it's the thing to do.
 */
export type Need = {
  key: string;
  text: string;
  href: string;
  open?: { kind: "expense" | "invoice" | "contract"; prefill: Record<string, unknown> };
};

/**
 * The farm at a glance (12.3): each part one number, taken from what its own screen shows, and only
 * the parts the person may open. Null is a part they can't see (or, for eggs, a farm with no layers).
 */
export type Today = {
  day: string;
  /** The last seven days, today included: the money parts' days. */
  week: { from: string; to: string };
  birds: { alive: number; diedToday: number } | null;
  logged: { houses: number; done: number; missing: string[] } | null;
  feed: { usedTodayKg: number; daysLeft: number | null } | null;
  eggs: { today: number } | null;
  sales: { kobo: number; birds: number } | null;
  owed: { kobo: number; overdue: number; overdueKobo: number } | null;
  needs: Need[];
};

const growing = (b: BatchView, day: string) => (b.phase === "active" || b.phase === "selling") && b.placedOn <= day;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;

/** Today on the farm in view (or every farm, for those looking at all of them), for `user`. */
export async function today(user: CurrentUser, day: string): Promise<Today> {
  await connectDb();
  const week = { from: addDays(day, -6), to: day };
  const farmIds = await farmIdsOf(user);
  const seesFarm = can(user.role, "batch.read");
  const seesStock = can(user.role, "inventory.read");
  const seesSales = can(user.role, "sales.read");
  const seesInvoices = can(user.role, "invoice.read");

  const [batchLists, itemLists, stock, sales, invoices] = await Promise.all([
    seesFarm ? Promise.all(farmIds.map((f) => loadBatches(f))) : Promise.resolve([] as BatchView[][]),
    seesStock ? Promise.all(farmIds.map((f) => loadItems(f))) : Promise.resolve([]),
    seesStock
      ? Promise.all(farmIds.map((f) => inventoryAnalytics(f, periodRange("month", day), day)))
      : Promise.resolve([]),
    seesSales ? orderSums(user.businessId, { period: week }) : null,
    seesInvoices ? invoiceAnalytics(user.businessId, periodRange("month", day), day) : null,
  ]);
  const batches = batchLists.flat().filter((b) => growing(b, day));

  // Today's logs: a day's own figures, and whether each batch's day is in (a week's log covers it too).
  const logs = batches.length
    ? await DailyLogModel.find(
        {
          farmId: { $in: farmIds },
          batchId: { $in: batches.map((b) => b.id) },
          deletedAt: null,
          date: { $lte: day },
          $or: [{ date: day }, { endDate: { $gte: day } }],
        },
        { batchId: 1, date: 1, endDate: 1, deaths: 1, feedKg: 1, eggs: 1 },
      ).lean()
    : [];
  const ownDay = logs.filter((l) => l.date === day && !l.endDate);
  const covered = new Set(logs.map((l) => String(l.batchId)));
  const missing = [...new Set(batches.filter((b) => !covered.has(b.id)).map((b) => b.houseName))].sort((a, b) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  const houses = new Set(batches.map((b) => b.houseName)).size;
  const layers = batches.some((b) => b.type === "layer");

  const usedTodayKg = ownDay.reduce((n, l) => n + (l.feedKg ?? 0), 0);
  // What's likely left: counted feed less what's been used since its count (Phase 14.4).
  const feedKg = stock.reduce((n, s) => n + s.leftKg, 0);
  const dailyKg = stock.reduce((n, s) => n + s.dailyKg, 0);

  const needs: Need[] = [];
  if (seesFarm && missing.length)
    needs.push({
      key: "log",
      text: `${missing.length === 1 ? missing[0] : plural(missing.length, "house", "houses")} not logged today`,
      href: can(user.role, "log.write") ? "/log" : "/batches",
    });
  if (seesFarm) {
    const alerts = (await Promise.all(farmIds.map((f, i) => batchAlerts(f, batchLists[i] ?? [], day)))).flat();
    const doses = alerts.filter((a) => a.kind === "vaccine-overdue" || a.kind === "vaccine-due");
    if (doses.length)
      needs.push({
        key: "vaccines",
        text: `${plural(doses.length, "vaccine", "vaccines")} ${doses.some((a) => a.kind === "vaccine-overdue") ? "due or overdue" : "due"}`,
        href: doses.length === 1 ? doses[0].href : "/batches",
      });
  }
  // More feed gone than the birds could eat (Phase 14.5): the owner checks the store.
  if (user.role === "owner") {
    const checks = (await Promise.all(farmIds.map((f) => openStoreChecks(String(f))))).flat();
    if (checks.length)
      needs.push({
        key: "store-check",
        text:
          checks.length === 1
            ? checks[0].text
            : `${plural(checks.length, "store check", "store checks")}: more went than the birds could use`,
        href: "/inventory?view=stock",
      });
  }
  const low = itemLists.flat().filter((i) => i.low && i.onHand >= 0);
  if (low.length)
    needs.push({
      key: "stock",
      text: `${low.length === 1 ? low[0].name : plural(low.length, "item", "items")} running low`,
      href: "/inventory",
      // Buy more, from here: the item chosen already when there's one (and one farm's store).
      ...(can(user.role, "expense.write") && {
        open: {
          kind: "expense" as const,
          prefill: {
            defaults: { kind: "stock", ...(low.length === 1 && farmIds.length === 1 && { itemId: low[0].id }) },
          },
        },
      }),
    });
  if (invoices?.overdue)
    needs.push({
      key: "overdue",
      text: `${plural(invoices.overdue, "invoice", "invoices")} overdue`,
      href: "/invoices",
    });

  return {
    day,
    week,
    birds: seesFarm
      ? {
          alive: batches.reduce((n, b) => n + b.liveBirds, 0),
          diedToday: ownDay.reduce((n, l) => n + (l.deaths ?? 0), 0),
        }
      : null,
    logged: seesFarm ? { houses, done: houses - missing.length, missing } : null,
    feed: seesStock
      ? {
          usedTodayKg: Math.round(usedTodayKg * 10) / 10,
          // One farm: the Inventory screen's own figure. Every farm: their feed over their use together.
          daysLeft:
            stock.length === 1 ? stock[0].daysLeft : dailyKg > 0 ? Math.round((feedKg / dailyKg) * 10) / 10 : null,
        }
      : null,
    eggs: seesFarm && layers ? { today: ownDay.reduce((n, l) => n + (l.eggs?.collected ?? 0), 0) } : null,
    sales: sales ? { kobo: sales.totalKobo, birds: sales.birds } : null,
    owed: invoices ? { kobo: invoices.owedKobo, overdue: invoices.overdue, overdueKobo: invoices.overdueKobo } : null,
    needs,
  };
}
