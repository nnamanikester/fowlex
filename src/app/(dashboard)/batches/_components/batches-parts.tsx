import { BatchesBoard } from "./batches-board";
import { BatchAlerts } from "@/components/batch-alerts";
import { TableSkeleton } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { batchAlerts } from "@/lib/batches/alerts";
import type { FarmOption } from "@/lib/farms/view";
import { loadBatches, loadHouses, loadSuppliers } from "@/lib/page-data";

/**
 * The batches page's parts (17.3): the board (every farm in view's batches and houses) and, inside
 * it, what the batch pages warn about, each loading on its own. A farm's batches are read once.
 */
type Props = { user: CurrentUser; farms: FarmOption[]; today: string };

/** What the batch pages warn about, for every batch at once. */
export async function AlertsPart({ farms, today }: Omit<Props, "user">) {
  const alerts = await Promise.all(farms.map(async (f) => batchAlerts(f.id, await loadBatches(f.id), today)));
  return <BatchAlerts alerts={alerts.flat()} />;
}

/** Every farm in view's batches and houses, each saying whose it is. */
export async function BoardPart({ user, farms, today, alerts }: Props & { alerts: React.ReactNode }) {
  const [perFarm, suppliers] = await Promise.all([
    Promise.all(
      farms.map(async ({ id: farmId }) => {
        const [batches, houses] = await Promise.all([loadBatches(farmId), loadHouses(farmId)]);
        return { batches: batches.map((b) => ({ ...b, farmId })), houses: houses.map((h) => ({ ...h, farmId })) };
      }),
    ),
    can(user.role, "supplier.read") ? loadSuppliers(user.businessId) : [],
  ]);
  return (
    <BatchesBoard
      alerts={alerts}
      batches={perFarm.flatMap((f) => f.batches)}
      houses={perFarm.flatMap((f) => f.houses)}
      today={today}
      canWrite={can(user.role, "batch.write")}
      canManageHouses={can(user.role, "settings.manage")}
      hatcheries={suppliers
        .filter((s) => !s.archived)
        .map((s) => ({ id: s.id, name: s.name, chicks: s.supplies.includes("chicks"), payable: !!s.bank }))}
      canPay={can(user.role, "payout.send")}
    />
  );
}

/** The board arriving: its buttons, then the batches. */
export function BoardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-11 w-36 rounded-xl" />
        <Skeleton className="h-11 w-32 rounded-xl" />
      </div>
      <TableSkeleton rows={5} columns={4} />
    </div>
  );
}
