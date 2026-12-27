import { HousesManager } from "./houses-manager";
import type { CurrentUser } from "@/lib/auth/current-user";
import { loadHouses, loadSettings } from "@/lib/page-data";

/** One farm's houses, and the stocking density they're held to (a part, 17.10). */
export async function HousesPart({ user }: { user: CurrentUser }) {
  const [houses, settings] = await Promise.all([loadHouses(user.farmId), loadSettings(user.businessId)]);
  return <HousesManager key={user.farmId} houses={houses} density={settings.stockingDensity} />;
}
