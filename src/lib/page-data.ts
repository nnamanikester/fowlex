import "server-only";

import { cache } from "react";
import { cacheLife } from "next/cache";
import { connection } from "next/server";

import { today } from "@/lib/dates";
import { listAudit } from "@/lib/audit/service";
import { batchSummaries, getBatch, listBatches } from "@/lib/batches/service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { pageAssets } from "@/lib/assets/service";
import { PAGE_SIZE as ASSETS_A_PAGE } from "@/lib/paging";
import { batchCosts } from "@/lib/batches/costs";
import { listCategories } from "@/lib/expenses/categories-service";
import { supplierBalances } from "@/lib/expenses/service";
import { listHouses } from "@/lib/houses/service";
import { listItems } from "@/lib/inventory/items";
import { listMovements } from "@/lib/inventory/movements";
import { listLogs } from "@/lib/logs/service";
import { listEmployees } from "@/lib/people/service";
import { REPEATS_A_PAGE } from "@/lib/recurring/rules";
import { listRecurring } from "@/lib/recurring/service";
import { listSuppliers } from "@/lib/suppliers/service";
import { listHealth } from "@/lib/health/service";
import { readSettings } from "@/lib/settings/service";
import { listTeam } from "@/lib/users/service";
import { entitlementsOf, workOutEntitlements } from "@/lib/plans/entitlements";

/**
 * What pages read. Each loader is wrapped in React's cache(), so every part of a page that asks for
 * the same thing in one request (the farm's batches, its stock) reads it once, in development and
 * production alike: a part owns its data, and sharing it costs nothing (docs/parts.md). On top, in
 * production, they're private-cached like the signed-in user (see getCurrentUser): one database
 * read per request instead of one per render pass, and instant moves back to a page in the browser
 * for 30 s. After a change, router.refresh() fetches fresh data from the server, which never stores
 * it. Development reads fresh on every request.
 */
const PRODUCTION = process.env.NODE_ENV === "production";

async function settingsCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  return readSettings(businessId);
}

async function teamCached(actor: CurrentUser) {
  "use cache: private";
  cacheLife("session");
  return listTeam(actor);
}

async function auditCached(actor: CurrentUser) {
  "use cache: private";
  cacheLife("session");
  return listAudit(actor);
}

async function housesCached(farmId: string) {
  "use cache: private";
  cacheLife("session");
  return listHouses(farmId);
}

async function batchesCached(farmId: string) {
  "use cache: private";
  cacheLife("session");
  return listBatches(farmId);
}

async function batchCached(farmId: string, id: string) {
  "use cache: private";
  cacheLife("session");
  return getBatch(farmId, id);
}

async function summariesCached(farmId: string) {
  "use cache: private";
  cacheLife("session");
  return batchSummaries(farmId);
}

export const loadBatches = cache(PRODUCTION ? batchesCached : (farmId: string) => listBatches(farmId));
export const loadBatch = cache(PRODUCTION ? batchCached : (farmId: string, id: string) => getBatch(farmId, id));
export const loadBatchSummaries = cache(PRODUCTION ? summariesCached : (farmId: string) => batchSummaries(farmId));
async function logsCached(farmId: string, batchId: string) {
  "use cache: private";
  cacheLife("session");
  return listLogs(farmId, batchId);
}

async function healthCached(farmId: string, batchId: string) {
  "use cache: private";
  cacheLife("session");
  return listHealth(farmId, batchId);
}

export const loadHealth = cache(
  PRODUCTION ? healthCached : (farmId: string, batchId: string) => listHealth(farmId, batchId),
);
async function itemsCached(farmId: string) {
  "use cache: private";
  cacheLife("session");
  return listItems(farmId);
}

async function movementsCached(farmId: string, itemId: string) {
  "use cache: private";
  cacheLife("session");
  return listMovements(farmId, itemId);
}

export const loadMovements = cache(
  PRODUCTION ? movementsCached : (farmId: string, itemId: string) => listMovements(farmId, itemId),
);
async function suppliersCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  return listSuppliers(businessId);
}

export const loadSuppliers = cache(PRODUCTION ? suppliersCached : (businessId: string) => listSuppliers(businessId));

async function balancesCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  // A Map doesn't survive the cache: hand back its entries.
  return [...(await supplierBalances(businessId))];
}

/** What each supplier is owed, by supplier id. */
export const loadSupplierBalances = cache(
  async (businessId: string) =>
    new Map(PRODUCTION ? await balancesCached(businessId) : await supplierBalances(businessId)),
);
async function assetsCached(businessId: string, page: number) {
  "use cache: private";
  cacheLife("session");
  return pageAssets(businessId, { page, size: ASSETS_A_PAGE });
}

/** A page of the equipment list, newest first, with what it all comes to. */
export const loadAssets = cache(
  PRODUCTION
    ? assetsCached
    : (businessId: string, page: number) => pageAssets(businessId, { page, size: ASSETS_A_PAGE }),
);
async function categoriesCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  return listCategories(businessId);
}

export const loadCategories = cache(PRODUCTION ? categoriesCached : (businessId: string) => listCategories(businessId));
async function recurringCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  return listRecurring(businessId, { page: 1, size: REPEATS_A_PAGE });
}

/** The first page of the monthly repeats (the panel pages on from there), with what they come to a month. */
export const loadRecurring = cache(
  PRODUCTION ? recurringCached : (businessId: string) => listRecurring(businessId, { page: 1, size: REPEATS_A_PAGE }),
);
async function costsCached(businessId: string, farmId: string, batchId: string) {
  "use cache: private";
  cacheLife("session");
  return batchCosts({ businessId, farmId }, batchId);
}

export const loadBatchCosts = cache(
  PRODUCTION
    ? costsCached
    : (businessId: string, farmId: string, batchId: string) => batchCosts({ businessId, farmId }, batchId),
);
async function employeesCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  return listEmployees(businessId);
}

export const loadEmployees = cache(PRODUCTION ? employeesCached : (businessId: string) => listEmployees(businessId));
export const loadItems = cache(PRODUCTION ? itemsCached : (farmId: string) => listItems(farmId));
export const loadLogs = cache(PRODUCTION ? logsCached : (farmId: string, batchId: string) => listLogs(farmId, batchId));
export const loadHouses: typeof listHouses = cache(PRODUCTION ? housesCached : listHouses);
export const loadSettings: typeof readSettings = cache(PRODUCTION ? settingsCached : readSettings);
export const loadTeam: typeof listTeam = cache(PRODUCTION ? teamCached : listTeam);
export const loadAudit: (actor: CurrentUser) => ReturnType<typeof listAudit> = cache(
  PRODUCTION ? auditCached : (actor: CurrentUser) => listAudit(actor),
);

/**
 * Today's date for a page, read at request time. Pages are prerendered (and prefetched with the
 * session), where reading the clock is refused: `connection()` defers what follows to the request.
 * Call it before anything else on the page that reads the time.
 */
export async function requestToday() {
  await connection();
  return today();
}

async function entitlementsCached(businessId: string) {
  "use cache: private";
  cacheLife("session");
  return workOutEntitlements(businessId);
}

/** What the business may use (its plan and overrides): locked pages, the nav's locks, Settings → Plan. */
export const loadEntitlements = cache(
  PRODUCTION ? entitlementsCached : (businessId: string) => entitlementsOf(businessId),
);
