import { BatchesTogether } from "./batches-together";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { batchLines } from "@/lib/batches/compare";
import { onFarm } from "@/lib/farms/service";
import type { FarmOption } from "@/lib/farms/view";

/** Every farm in view's batches, side by side (a part, 17.3). Costs, sales and profit only for those who see money. */
export async function ComparePart({ user, farms, today }: { user: CurrentUser; farms: FarmOption[]; today: string }) {
  const money = can(user.role, "finance.read");
  const lines = (await Promise.all(farms.map((f) => batchLines(onFarm(user, f.id), { money }, today)))).flat();
  return <BatchesTogether lines={lines} />;
}
