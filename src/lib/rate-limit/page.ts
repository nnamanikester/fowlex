import "server-only";

import { headers } from "next/headers";

import { ipOf, limit, RateLimited, type Rule } from "./index";

/**
 * For a public page (a pay link, an order page): counts this visit from the visitor's address, and
 * says how many seconds to wait when it's over `rule`; null to show the page.
 */
export async function pageWait(rule: Rule): Promise<number | null> {
  try {
    await limit(rule, ipOf(await headers()));
    return null;
  } catch (error) {
    if (error instanceof RateLimited) return error.retryAfter;
    throw error;
  }
}
