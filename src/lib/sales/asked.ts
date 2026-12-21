import "server-only";

import { ORDER_SORTS, ORDER_STATUSES, type OrderStatus } from "./rules";
import { ORDER_CHANNELS, type OrderChannel, type OrderFilters } from "./service";
import { readRange } from "@/lib/analytics/period";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { sortAsk } from "@/lib/paging";

const one = (params: URLSearchParams, name: string) => params.get(name)?.trim() || undefined;

/** The order list's status, channel, search and order from a request; 400 on one that can't be. */
function common(params: URLSearchParams) {
  const status = one(params, "status");
  if (status && !ORDER_STATUSES.includes(status as OrderStatus))
    throw new HttpError(400, "invalid", "Choose a status orders have.", "status");
  const channel = one(params, "channel");
  if (channel && !ORDER_CHANNELS.includes(channel as OrderChannel))
    throw new HttpError(400, "invalid", "Choose how orders came in.", "channel");
  return {
    filters: {
      status: status as OrderStatus | undefined,
      channel: channel as OrderChannel | undefined,
      q: one(params, "q"),
    },
    sort: sortAsk(params, ORDER_SORTS),
  };
}

/**
 * What `GET /api/sales` asks for: the common filters, `customerId`, `batchId`, `farmId`, the days
 * the birds went (`from` and `to`, both or neither) and `billable=1`.
 */
export function apiOrdersAsked(params: URLSearchParams) {
  const { filters, sort } = common(params);
  const [from, to] = [one(params, "from"), one(params, "to")];
  if ((from || to) && !(from && to && isISODate(from) && isISODate(to) && from <= to))
    throw new HttpError(400, "invalid", "Choose the days as from and to, from first.", from ? "to" : "from");
  const asked: OrderFilters = {
    ...filters,
    customerId: one(params, "customerId"),
    batchId: one(params, "batchId"),
    farmId: one(params, "farmId"),
    period: from && to ? { from, to } : undefined,
    billable: params.get("billable") === "1",
  };
  return { filters: asked, sort };
}

/**
 * What the Sales screen's address asks for (its CSV download reads the same): the common filters,
 * `farm`, and the period as the screen reads it (`period`, or `period=custom&from&to`).
 */
export function screenOrdersAsked(params: URLSearchParams, today = lagosToday()) {
  const { filters, sort } = common(params);
  const period = readRange(Object.fromEntries(params), today);
  const asked: OrderFilters = { ...filters, farmId: one(params, "farm"), period: { from: period.from, to: period.to } };
  return { filters: asked, sort };
}
