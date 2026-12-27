import type { CurrentUser } from "@/lib/auth/current-user";
import { can, type Permission } from "@/lib/auth/permissions";
import { listBatches } from "@/lib/batches/service";
import { listCustomers } from "@/lib/customers/service";
import { listCategories } from "@/lib/expenses/categories-service";
import { listHouses } from "@/lib/houses/service";
import { listItems } from "@/lib/inventory/items";
import { listEmployees } from "@/lib/people/service";
import { getSettings } from "@/lib/settings/service";
import { listSuppliers } from "@/lib/suppliers/service";

/*
 * What forms choose from, for the farm in view (docs/offline.md, "Choices"): kept on the phone as one
 * snapshot per farm, refreshed with the daily warm-up and after every save, so a flow can pick a
 * batch, an item or a customer with no signal. Only what the person may read is in it, and only
 * what a pick needs (a name, a unit, what's left), never the whole record.
 */
export type Choices = {
  batches: { id: string; code: string; houseId: string; houseName: string; type: string; phase: string }[];
  houses: { id: string; name: string; capacity: number; occupied: number }[];
  items: { id: string; name: string; category: string; unit: string; unitKg: number | null; onHand: number }[];
  customers: { id: string; name: string; walkIn: boolean; termsDays: number }[];
  suppliers: { id: string; name: string }[];
  categories: { key: string; name: string }[];
  prices: { name: string; pricing: "perKg" | "perBird"; priceKobo: number }[];
  staff: { id: string; name: string; job: string }[];
};

/** Reads a list only when the person may; otherwise it's empty. */
const when = <T>(user: CurrentUser, permission: Permission, load: () => Promise<T[]>) =>
  can(user.role, permission) ? load() : Promise.resolve([] as T[]);

export async function choicesFor(user: CurrentUser): Promise<Choices> {
  const farm = !user.noFarm;
  const [batches, houses, items, customers, suppliers, categories, settings, staff] = await Promise.all([
    farm ? when(user, "batch.read", () => listBatches(user.farmId)) : [],
    farm ? when(user, "batch.read", () => listHouses(user.farmId)) : [],
    farm ? when(user, "inventory.read", () => listItems(user.farmId)) : [],
    when(user, "customer.read", () => listCustomers(user.businessId)),
    when(user, "supplier.read", () => listSuppliers(user.businessId)),
    when(user, "expense.read", () => listCategories(user.businessId)),
    getSettings(user.businessId),
    when(user, "people.read", () => listEmployees(user.businessId)),
  ]);
  return {
    batches: batches
      .filter((b) => b.phase !== "closed")
      .map((b) => ({
        id: b.id,
        code: b.code,
        houseId: b.houseId,
        houseName: b.houseName,
        type: b.type,
        phase: b.phase,
      })),
    houses: houses.map((h) => ({ id: h.id, name: h.name, capacity: h.capacity, occupied: h.occupied })),
    items: items
      .filter((i) => !i.archived)
      .map((i) => ({ id: i.id, name: i.name, category: i.category, unit: i.unit, unitKg: i.unitKg, onHand: i.onHand })),
    customers: customers
      .filter((c) => c.status === "active")
      .map((c) => ({ id: c.id, name: c.name, walkIn: !!c.walkIn, termsDays: c.termsDays })),
    suppliers: suppliers.filter((s) => !s.archived).map((s) => ({ id: s.id, name: s.name })),
    categories: categories.filter((c) => !c.archived).map((c) => ({ key: c.key, name: c.name })),
    prices: can(user.role, "sales.read")
      ? (settings.prices ?? []).map((p) => ({ name: p.name, pricing: p.pricing, priceKobo: p.priceKobo }))
      : [],
    staff: staff.filter((e) => e.status === "active").map((e) => ({ id: e.id, name: e.name, job: e.job })),
  };
}
