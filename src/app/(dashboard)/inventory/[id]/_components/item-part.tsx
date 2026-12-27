import { notFound } from "next/navigation";

import { ItemDetail } from "./item-detail";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { farmOptions } from "@/lib/farms/options";
import { loadBatches, loadCategories, loadItems, loadMovements, loadSuppliers } from "@/lib/page-data";

/**
 * One stock item (a part, 17.5): the item and what buying more chooses from first; its history is
 * sent on its way and drawn as it lands. An item that isn't on the farm is not found.
 */
export async function ItemPart({
  user,
  id,
  today,
  buy,
}: {
  user: CurrentUser;
  id: string;
  today: string;
  buy: boolean;
}) {
  const canBuy = can(user.role, "expense.write");
  const canWrite = can(user.role, "inventory.write");
  const movements = loadMovements(user.farmId, id);
  const [items, batches, suppliers, categories, farms] = await Promise.all([
    loadItems(user.farmId),
    loadBatches(user.farmId),
    canBuy ? loadSuppliers(user.businessId) : [],
    loadCategories(user.businessId),
    canWrite ? farmOptions(user.businessId) : [],
  ]);
  const item = items.find((i) => i.id === id);
  if (!item) notFound();
  return (
    <ItemDetail
      item={item}
      movements={movements}
      batches={batches
        .filter((b) => b.phase === "active" || b.phase === "selling")
        .map((b) => ({ id: b.id, code: b.code }))}
      allBatches={Object.fromEntries(batches.map((b) => [b.id, b.code]))}
      today={today}
      canWrite={canWrite}
      farms={farms.filter((f) => f.id !== user.farmId).map((f) => ({ id: f.id, name: f.name }))}
      showMoney={can(user.role, "expense.read")}
      buyNow={buy && canBuy}
      spending={
        canBuy
          ? {
              categories,
              suppliers,
              items,
              batches: batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code })),
              today,
              canWrite: true,
              canPay: can(user.role, "payout.send"),
            }
          : null
      }
    />
  );
}
