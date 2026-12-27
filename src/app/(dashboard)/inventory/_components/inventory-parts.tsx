import { CountsToCheck } from "./counts-to-check";
import { InventoryAnalyticsView } from "./inventory-analytics";
import { StockOnPhone } from "./stock-on-phone";
import { StoreChecks } from "./store-checks";
import { UsedNotBought } from "./used-not-bought";
import type { PeriodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import type { FarmOption } from "@/lib/farms/view";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { waitingCounts } from "@/lib/inventory/counts";
import { openStoreChecks } from "@/lib/inventory/store-check";
import { loadBatches, loadCategories, loadItems, loadSuppliers } from "@/lib/page-data";
import { pagedOf, pageOfQuery } from "@/lib/paging";

/**
 * Inventory's parts (17.5): what needs checking, used and never bought, the analytics and the
 * stock table, each loading on its own. A farm's items are read once, whichever part asks.
 */
type Props = { user: CurrentUser; today: string };

/** Store counts waiting to be checked, shown a page at a time above the stock. */
const COUNTS_PAGE = 10;

/**
 * One farm's store checks (more gone than the birds could use, for an owner to say why) and counts
 * waiting to be checked (for those who put stock right), a page at a time, under `param`.
 */
export async function ChecksPart({
  user,
  today,
  farmId,
  param,
  query,
}: Props & { farmId: string; param?: string; query: Record<string, string | string[] | undefined> }) {
  const ask = pageOfQuery(query, { key: param ?? "counts", size: COUNTS_PAGE });
  const [checks, counts] = await Promise.all([
    user.role === "owner" ? openStoreChecks(farmId) : [],
    can(user.role, "inventory.write") ? waitingCounts(farmId, ask) : pagedOf([], 0, ask),
  ]);
  return (
    <>
      <StoreChecks checks={checks} />
      <CountsToCheck counts={counts} param={param} today={today} />
    </>
  );
}

/** Used and never bought: needs doing whichever tab Inventory opens on. */
export async function UsedNotBoughtPart({ user }: Pick<Props, "user">) {
  const items = await loadItems(user.farmId);
  return <UsedNotBought items={items} linked={can(user.role, "expense.write")} />;
}

/** How long the feed lasts, what to reorder and (for those who see money) what stock is worth. */
export async function AnalyticsPart({ user, today, period }: Props & { period: PeriodRange }) {
  const money = can(user.role, "expense.read");
  const data = await inventoryAnalytics(user.farmId, period, today);
  return (
    <InventoryAnalyticsView
      data={money ? data : { ...data, valueKobo: 0, startValueKobo: 0, values: [], feedCost: [] }}
      period={period}
      money={money}
    />
  );
}

/** Every farm in view's items, saying whose they are, with what buying more chooses from. */
export async function StockPart({ user, today, farms }: Props & { farms: FarmOption[] }) {
  const canBuy = can(user.role, "expense.write");
  const ofEach = async <T,>(load: (farmId: string) => Promise<T[]>) =>
    (await Promise.all(farms.map(async (f) => (await load(f.id)).map((x) => ({ ...x, farmId: f.id }))))).flat();
  const [items, suppliers, batches, categories] = await Promise.all([
    ofEach(loadItems),
    canBuy ? loadSuppliers(user.businessId) : [],
    canBuy ? ofEach(loadBatches) : [],
    loadCategories(user.businessId),
  ]);
  return (
    <StockOnPhone
      farm={farms.length === 1 ? farms[0].id : null}
      at={new Date().toISOString()}
      items={items}
      canWrite={can(user.role, "inventory.write")}
      showMoney={can(user.role, "expense.read")}
      spending={
        canBuy
          ? {
              categories,
              suppliers,
              items,
              batches: batches
                .filter((b) => b.phase !== "closed")
                .map((b) => ({ id: b.id, code: b.code, farmId: b.farmId })),
              today,
              canWrite: true,
              canPay: can(user.role, "payout.send"),
            }
          : null
      }
    />
  );
}
