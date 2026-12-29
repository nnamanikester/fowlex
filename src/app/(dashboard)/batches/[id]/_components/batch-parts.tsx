import { BreakEvenPanel } from "./break-even";
import { CostsTab } from "./costs-tab";
import { HealthOnPhone } from "./health-on-phone";
import { DailyLogs } from "./batch-detail/daily-logs";
import { HeadingToSale } from "./batch-detail/heading-to-sale";
import { Laying } from "./batch-detail/laying";
import { Performance } from "./batch-detail/performance";
import { PlacementPanels } from "./batch-detail/placement-panels";
import { OrdersList } from "../../../sales/_components/orders-list";
import { sellable } from "../../../sales/_components/sellable";
import { HealthAlerts } from "@/components/health-alerts";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import type { BatchView } from "@/lib/batches/service";
import { listCustomers } from "@/lib/customers/service";
import { batchProjection } from "@/lib/forecast/projections";
import { needsAttention, vaccinationPlan, withdrawalUntil } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { countedFeed } from "@/lib/inventory/batch-feed";
import { eggTrayPrice } from "@/lib/layers/price";
import { loadBatchCosts, loadCategories, loadHealth, loadItems, loadLogs } from "@/lib/page-data";
import { listOrders } from "@/lib/sales/service";

/**
 * The batch page's parts (17.3): the header shows first with the batch alone, then the open tab
 * loads its own data, and only the open tab's. Each part below is one card or one tab.
 */
type Props = { user: CurrentUser; batch: BatchView; today: string };

const plannedOf = (batch: BatchView, health: HealthView[], today: string) =>
  vaccinationPlan(batch, new Map(health.filter((e) => e.scheduleKey).map((e) => [e.scheduleKey!, e.date])), today);

/** Vaccines due and a drug's withdrawal, above the overview. */
export async function HealthAlertsPart({ user, batch, today }: Props) {
  const health = await loadHealth(user.farmId, batch.id);
  const open = batch.phase !== "closed";
  return (
    <HealthAlerts
      attention={batch.phase === "planned" ? [] : needsAttention(plannedOf(batch, health, today))}
      withdrawal={open ? withdrawalUntil(health, today) : null}
      href={`/batches/${batch.id}?tab=health`}
    />
  );
}

/** What to sell at to cover the costs (for those who see the money). */
export async function BreakEvenPart({ user, batch }: Props) {
  const costs = await loadBatchCosts(user.businessId, user.farmId, batch.id);
  return <BreakEvenPanel batch={batch} costs={costs} costsHref={`/batches/${batch.id}?tab=costs`} />;
}

/** Sale weight, FCR and the growth curve: a broiler's, from its logs and what the counts say. */
export async function PerformancePart({ user, batch, today }: Props) {
  const [logs, feed] = await Promise.all([
    loadLogs(user.farmId, batch.id),
    countedFeed(user.farmId, [batch.id], today).then((f) => f.get(batch.id) ?? null),
  ]);
  return <Performance batch={batch} logs={logs} feed={feed} today={today} />;
}

/** Where it ends up if it carries on as it is (for those who see the money). */
export async function HeadingToSalePart({ user, batch, today }: Props) {
  const projection = await batchProjection(user, batch.id, today);
  return projection ? <HeadingToSale p={projection} /> : null;
}

/** A laying flock's eggs, priced at what a tray sells for (for those who see the money). */
export async function LayingPart({ user, batch, today }: Props) {
  const [logs, trayKobo] = await Promise.all([
    loadLogs(user.farmId, batch.id),
    can(user.role, "finance.read") ? eggTrayPrice(user.businessId, today) : null,
  ]);
  return <Laying batch={batch} logs={logs} today={today} trayKobo={trayKobo} />;
}

/** Placement and targets, with what the chicks cost for those who see the money. */
export async function PlacementPart({ user, batch }: Props) {
  const money = can(user.role, "expense.read");
  const costs = money ? await loadBatchCosts(user.businessId, user.farmId, batch.id) : null;
  return (
    <PlacementPanels
      batch={batch}
      layer={batch.type === "layer"}
      costs={costs}
      canSpend={can(user.role, "expense.write")}
    />
  );
}

/** The daily logs tab. */
export async function LogsPart({ user, batch }: Props) {
  const logs = await loadLogs(user.farmId, batch.id);
  return <DailyLogs logs={logs} batch={batch} canLog={can(user.role, "log.write") && batch.phase !== "closed"} />;
}

/**
 * The health tab: its record and plan, with the drugs and vaccines in stock to record from. Kept on
 * the phone as it's drawn, to open with no signal (18.5); the programme is worked out on the phone.
 */
export async function HealthPart({ user, batch, today }: Props) {
  const [health, items] = await Promise.all([
    loadHealth(user.farmId, batch.id),
    can(user.role, "inventory.read") ? loadItems(user.farmId) : [],
  ]);
  return (
    <HealthOnPhone
      farm={user.farmId}
      at={new Date().toISOString()}
      batch={batch}
      events={health}
      today={today}
      canLog={can(user.role, "log.write") && batch.phase !== "closed"}
      canWrite={can(user.role, "batch.write")}
      stock={items
        .filter((i) => !i.archived && ["medication", "vaccine", "disinfectant", "other"].includes(i.category))
        .map(({ id, name, unit, category, onHand, withdrawalDays }) => ({
          id,
          name,
          unit,
          category,
          onHand,
          withdrawalDays,
        }))}
    />
  );
}

/** The costs tab, with the categories to spend in. */
export async function CostsPart({ user, batch }: Props) {
  const [costs, categories] = await Promise.all([
    loadBatchCosts(user.businessId, user.farmId, batch.id),
    loadCategories(user.businessId),
  ]);
  return <CostsTab batch={batch} costs={costs} categories={categories} canSpend={can(user.role, "expense.write")} />;
}

/** The sales tab: the orders its birds went on. */
export async function SalesPart({ user, batch, today }: Props) {
  const [orders, customers] = await Promise.all([
    listOrders(user.businessId, { batchId: batch.id }),
    listCustomers(user.businessId),
  ]);
  return (
    <OrdersList
      orders={orders}
      customers={customers.filter((c) => c.status === "active").map((c) => ({ id: c.id, name: c.name }))}
      batches={sellable([batch])}
      today={today}
      canWrite={can(user.role, "sales.write")}
      title="Sales"
      description={`${batch.totals.sold.toLocaleString("en-NG")} birds sold so far, on orders and in the daily logs.`}
    />
  );
}
