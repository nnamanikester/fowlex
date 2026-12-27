import { FarmsManager } from "./farms-manager";
import type { CurrentUser } from "@/lib/auth/current-user";
import { listFarms } from "@/lib/farms/manage";

/** The business's farms (a part, 17.10). */
export async function FarmsPart({ user }: { user: CurrentUser }) {
  return <FarmsManager farms={await listFarms(user.businessId)} />;
}
