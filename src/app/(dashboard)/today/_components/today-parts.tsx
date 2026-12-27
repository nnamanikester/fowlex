import { FarmOnPhone, FeedOnPhone, NeedsOnPhone, OwedOnPhone, SalesOnPhone } from "./today-on-phone";
import type { CurrentUser } from "@/lib/auth/current-user";
import { todayFarm, todayFeed, todayNeeds, todayOwed, todaySales, weekOf } from "@/lib/today/service";

/**
 * Today's parts (17.2): each awaits its own loader, so each tile shows as soon as it's ready, and
 * each is kept on the phone as it's drawn, to open with no signal (18.2).
 */
type Props = { user: CurrentUser; day: string };

/** Which farm's snapshot (null: every farm in view), and when the server read it. */
const where = (user: CurrentUser) => ({ farm: user.allFarms ? null : user.farmId, at: new Date().toISOString() });

export async function NeedsPart({ user, day }: Props) {
  return <NeedsOnPhone needs={await todayNeeds(user, day)} {...where(user)} />;
}

export async function FarmPart({ user, day }: Props) {
  return <FarmOnPhone data={await todayFarm(user, day)} {...where(user)} />;
}

export async function FeedPart({ user, day }: Props) {
  return <FeedOnPhone feed={await todayFeed(user, day)} {...where(user)} />;
}

export async function SalesPart({ user, day }: Props) {
  return <SalesOnPhone sales={await todaySales(user, day)} week={weekOf(day)} {...where(user)} />;
}

export async function OwedPart({ user, day }: Props) {
  return <OwedOnPhone owed={await todayOwed(user, day)} {...where(user)} />;
}
