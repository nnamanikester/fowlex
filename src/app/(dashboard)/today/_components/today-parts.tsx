import { FarmTiles, FeedTile, NeedsPanel, OwedTile, SalesTile } from "./today-board";
import type { CurrentUser } from "@/lib/auth/current-user";
import { todayFarm, todayFeed, todayNeeds, todayOwed, todaySales, weekOf } from "@/lib/today/service";

/** Today's parts (17.2): each awaits its own loader, so each tile shows as soon as it's ready. */
type Props = { user: CurrentUser; day: string };

export async function NeedsPart({ user, day }: Props) {
  return <NeedsPanel needs={await todayNeeds(user, day)} />;
}

export async function FarmPart({ user, day }: Props) {
  return <FarmTiles farm={await todayFarm(user, day)} />;
}

export async function FeedPart({ user, day }: Props) {
  return <FeedTile feed={await todayFeed(user, day)} />;
}

export async function SalesPart({ user, day }: Props) {
  return <SalesTile sales={await todaySales(user, day)} week={weekOf(day)} />;
}

export async function OwedPart({ user, day }: Props) {
  return <OwedTile owed={await todayOwed(user, day)} />;
}
