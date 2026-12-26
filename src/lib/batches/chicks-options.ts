import { can } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { type BatchView, listBatches } from "@/lib/batches/service";
import { farmsInView } from "@/lib/farms/service";
import { type HouseView, listHouses } from "@/lib/houses/service";
import { listSuppliers } from "@/lib/suppliers/service";

/** What "Chicks go in" and "Book chicks" start from, as the Batches page gives it. */
export type ChicksOptions = {
  houses: (HouseView & { farmId: string })[];
  hatcheries: { id: string; name: string; chicks: boolean; payable: boolean }[];
  /** The latest batch, to start from its kind, hatchery, price, breed and targets. */
  last: BatchView | null;
  canPay: boolean;
  canManageHouses: boolean;
};

/**
 * The houses (each with its farm) and batches of every farm in view, the hatcheries, and what this
 * person may do: for a batch added from anywhere (the flow host), not just the Batches page.
 */
export async function chicksOptions(user: CurrentUser): Promise<ChicksOptions> {
  const farms = await farmsInView(user);
  const [perFarm, suppliers] = await Promise.all([
    Promise.all(
      farms.map(async ({ id: farmId }) => {
        const [batches, houses] = await Promise.all([listBatches(farmId), listHouses(farmId)]);
        return { batches, houses: houses.map((h) => ({ ...h, farmId })) };
      }),
    ),
    can(user.role, "supplier.read") ? listSuppliers(user.businessId) : Promise.resolve([]),
  ]);
  const batches = perFarm.flatMap((f) => f.batches);
  return {
    houses: perFarm.flatMap((f) => f.houses),
    hatcheries: suppliers
      .filter((s) => !s.archived)
      .map((s) => ({ id: s.id, name: s.name, chicks: s.supplies.includes("chicks"), payable: !!s.bank })),
    last: [...batches].sort((a, b) => b.placedOn.localeCompare(a.placedOn))[0] ?? null,
    canPay: can(user.role, "payout.send"),
    canManageHouses: can(user.role, "settings.manage"),
  };
}
