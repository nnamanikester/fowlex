import "server-only";

import { cache } from "react";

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
import { FarmModel } from "@/models/farm";
import { FarmDayModel } from "@/models/farm-day";

/**
 * Something that needs someone today, and where to do it: a screen (`href`), or a flow opened right
 * here (`open`, through the flow host) when the person may and it's the thing to do.
 */
export type Need = {
  key: string;
  text: string;
  href: string;
  /**
   * What, saved on a phone and waiting to send, does it (docs/offline.md, "Today and the
   * Overview"): a log for each of these batches on this day. The row ticks "On this phone" then.
   */
  onPhone?: { url: string; date: string; batchIds: string[] };
  open?: { kind: "expense" | "invoice" | "contract"; prefill: Record<string, unknown> };
};

/**
 * The farm at a glance (12.3): each part one number, taken from what its own screen shows, and only
 * the parts the person may open. Null is a part they can't see (or, for eggs, a farm with no layers).
 * Each part has its own loader below (17.2), so Today shows each tile as soon as it's ready.
 */
export type Today = {
  day: string;
  /** The last seven days, today included: the money parts' days. */
  week: { from: string; to: string };
  birds: { alive: number; diedToday: number } | null;
  /** The farm's day (Phase 20): farms with birds, how many are logged today, and the names of those that aren't. */
  logged: { farms: number; done: number; missing: string[] } | null;
  feed: { usedTodayKg: number; daysLeft: number | null } | null;
  eggs: { today: number } | null;
  sales: { kobo: number; birds: number } | null;
  owed: { kobo: number; overdue: number; overdueKobo: number } | null;
  needs: Need[];
};

/** The birds on the farm today: alive, logged and eggs (one read of the batches and today's logs). */
export type TodayFarm = Pick<Today, "birds" | "logged" | "eggs">;

type Who = Pick<CurrentUser, "businessId" | "farmId" | "allFarms">;

const growing = (b: BatchView, day: string) => (b.phase === "active" || b.phase === "selling") && b.placedOn <= day;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;

/** The last seven days, today included. */
export const weekOf = (day: string) => ({ from: addDays(day, -6), to: day });

// What more than one part reads, once a request (React's cache, keyed by plain values).
const farmsOf = cache((businessId: string, farmId: string, allFarms: boolean) =>
  farmIdsOf({ businessId, farmId, allFarms }),
);
const farmIds = (user: Who) => farmsOf(user.businessId, user.farmId, !!user.allFarms);
const batchListsOf = cache(async (businessId: string, farmId: string, allFarms: boolean) => {
  const ids = await farmsOf(businessId, farmId, allFarms);
  return Promise.all(ids.map((f) => loadBatches(f)));
});
const batchLists = (user: Who) => batchListsOf(user.businessId, user.farmId, !!user.allFarms);
const invoicesOf = cache((businessId: string, day: string) =>
  invoiceAnalytics(businessId, periodRange("month", day), day),
);

/** Today's logs on the farm's growing batches, and which farms' days still aren't in. */
const dayOnFarm = cache(async (businessId: string, farmId: string, allFarms: boolean, day: string) => {
  await connectDb();
  const ids = await farmsOf(businessId, farmId, allFarms);
  const lists = await batchListsOf(businessId, farmId, allFarms);
  // Which farm each batch is on (the lists are one a farm, in the farms' order).
  const farmOf = new Map(lists.flatMap((list, i) => list.map((b) => [b.id, String(ids[i])] as [string, string])));
  const batches = lists.flat().filter((b) => growing(b, day));
  // Today's logs: a day's own figures, and whether each batch's day is in (a week's log covers it too).
  const logs = batches.length
    ? await DailyLogModel.find(
        {
          farmId: { $in: ids },
          batchId: { $in: batches.map((b) => b.id) },
          deletedAt: null,
          date: { $lte: day },
          $or: [{ date: day }, { endDate: { $gte: day } }],
        },
        { batchId: 1, date: 1, endDate: 1, deaths: 1, feedKg: 1, eggs: 1 },
      ).lean()
    : [];
  const covered = new Set(logs.map((l) => String(l.batchId)));
  // A farm's day is in when it's saved, or (from before) every batch on it has its log.
  const withBirds = [...new Set(batches.map((b) => farmOf.get(b.id)!))];
  const saved = new Set(
    withBirds.length
      ? (await FarmDayModel.find({ farmId: { $in: withBirds }, date: day }, { farmId: 1 }).lean()).map((d) =>
          String(d.farmId),
        )
      : [],
  );
  const notIn = withBirds.filter(
    (f) => !saved.has(f) && batches.some((b) => farmOf.get(b.id) === f && !covered.has(b.id)),
  );
  const names = new Map(
    notIn.length
      ? (await FarmModel.find({ _id: { $in: notIn } }, { name: 1 }).lean()).map((f) => [String(f._id), f.name])
      : [],
  );
  const missing = notIn
    .map((f) => names.get(f) ?? "The farm")
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const unlogged = batches.filter((b) => !covered.has(b.id)).map((b) => b.id);
  return {
    batches,
    ownDay: logs.filter((l) => l.date === day && !l.endDate),
    missing,
    farms: withBirds.length,
    unlogged,
  };
});
const farmDay = (user: Who, day: string) => dayOnFarm(user.businessId, user.farmId, !!user.allFarms, day);

/** Birds alive, the farm's day logged and eggs today, for those who see the farm (null otherwise). */
export async function todayFarm(user: CurrentUser, day: string): Promise<TodayFarm> {
  if (!can(user.role, "batch.read")) return { birds: null, logged: null, eggs: null };
  const { batches, ownDay, missing, farms } = await farmDay(user, day);
  return {
    birds: {
      alive: batches.reduce((n, b) => n + b.liveBirds, 0),
      diedToday: ownDay.reduce((n, l) => n + (l.deaths ?? 0), 0),
    },
    logged: { farms, done: farms - missing.length, missing },
    eggs: batches.some((b) => b.type === "layer")
      ? { today: ownDay.reduce((n, l) => n + (l.eggs?.collected ?? 0), 0) }
      : null,
  };
}

/** Feed used today and the days it lasts, for those who see stock. */
export async function todayFeed(user: CurrentUser, day: string): Promise<Today["feed"]> {
  if (!can(user.role, "inventory.read")) return null;
  const [stock, { ownDay }] = await Promise.all([
    farmIds(user).then((ids) => Promise.all(ids.map((f) => inventoryAnalytics(f, periodRange("month", day), day)))),
    can(user.role, "batch.read") ? farmDay(user, day) : { ownDay: [] as { feedKg?: number }[] },
  ]);
  const usedTodayKg = ownDay.reduce((n, l) => n + (l.feedKg ?? 0), 0);
  // What's likely left: counted feed less what's been used since its count (Phase 14.4).
  const feedKg = stock.reduce((n, s) => n + s.leftKg, 0);
  const dailyKg = stock.reduce((n, s) => n + s.dailyKg, 0);
  return {
    usedTodayKg: Math.round(usedTodayKg * 10) / 10,
    // One farm: the Inventory screen's own figure. Every farm: their feed over their use together.
    daysLeft: stock.length === 1 ? stock[0].daysLeft : dailyKg > 0 ? Math.round((feedKg / dailyKg) * 10) / 10 : null,
  };
}

/** Sold in the last seven days, for those who see sales. */
export async function todaySales(user: CurrentUser, day: string): Promise<Today["sales"]> {
  if (!can(user.role, "sales.read")) return null;
  const sums = await orderSums(user.businessId, { period: weekOf(day) });
  return { kobo: sums.totalKobo, birds: sums.birds };
}

/** What customers owe, and what's overdue, for those who see invoices. */
export async function todayOwed(user: CurrentUser, day: string): Promise<Today["owed"]> {
  if (!can(user.role, "invoice.read")) return null;
  const invoices = await invoicesOf(user.businessId, day);
  return { kobo: invoices.owedKobo, overdue: invoices.overdue, overdueKobo: invoices.overdueKobo };
}

/** What needs someone today, most pressing first: logs, vaccines, a store check, stock, invoices. */
export async function todayNeeds(user: CurrentUser, day: string): Promise<Need[]> {
  const seesFarm = can(user.role, "batch.read");
  const [ids, lists, farm, items, invoices] = await Promise.all([
    farmIds(user),
    seesFarm ? batchLists(user) : ([] as BatchView[][]),
    seesFarm ? farmDay(user, day) : null,
    can(user.role, "inventory.read")
      ? farmIds(user).then((f) => Promise.all(f.map((id) => loadItems(id))))
      : Promise.resolve([]),
    can(user.role, "invoice.read") ? invoicesOf(user.businessId, day) : null,
  ]);
  const needs: Need[] = [];
  if (farm?.missing.length)
    needs.push({
      key: "log",
      // The farm's day, once a farm: never a house at a time.
      text:
        farm.farms === 1
          ? "Today's log isn't in yet"
          : `${farm.missing.length === 1 ? farm.missing[0] : plural(farm.missing.length, "farm", "farms")} not logged today`,
      href: can(user.role, "log.write") ? "/log" : "/batches",
      onPhone: { url: "/api/logs", date: day, batchIds: farm.unlogged },
    });
  if (seesFarm) {
    const alerts = (await Promise.all(ids.map((f, i) => batchAlerts(f, lists[i] ?? [], day)))).flat();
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
    const checks = (await Promise.all(ids.map((f) => openStoreChecks(String(f))))).flat();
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
  const low = items.flat().filter((i) => i.low && i.onHand >= 0);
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
            defaults: { kind: "stock", ...(low.length === 1 && ids.length === 1 && { itemId: low[0].id }) },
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
  return needs;
}

/** Today on the farm in view (or every farm, for those looking at all of them), for `user`: every part at once. */
export async function today(user: CurrentUser, day: string): Promise<Today> {
  const [farm, feed, sales, owed, needs] = await Promise.all([
    todayFarm(user, day),
    todayFeed(user, day),
    todaySales(user, day),
    todayOwed(user, day),
    todayNeeds(user, day),
  ]);
  return { day, week: weekOf(day), ...farm, feed, sales, owed, needs };
}
