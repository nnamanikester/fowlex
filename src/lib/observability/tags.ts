import { routeOf } from "./scrub";
import { serverDsn } from "./sentry";

export type RequestTags = { businessId?: string; userId?: string; route?: string; app?: "app" | "console" };

/**
 * Tags whatever this request reports to Sentry with ids only: the business, the person (their
 * membership, or a staff member in the console), the route and which app. Does nothing (and loads
 * nothing) when Sentry is off.
 */
export async function tagRequest(tags: RequestTags) {
  if (!serverDsn()) return false;
  const Sentry = await import("@sentry/nextjs");
  const clean = Object.fromEntries(
    Object.entries({ ...tags, route: tags.route && routeOf(tags.route) }).filter(([, v]) => v),
  ) as Record<string, string>;
  Sentry.getIsolationScope().setTags(clean);
  if (clean.userId) Sentry.getIsolationScope().setUser({ id: clean.userId });
  return true;
}
