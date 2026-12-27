import { EquipmentBoard } from "./equipment-board";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadAssets, loadBatches, loadCategories, loadItems, loadSuppliers } from "@/lib/page-data";

/** The equipment list, a page at a time, with what buying for it chooses from (a part, 17.5). */
export async function EquipmentPart({ user, today, page }: { user: CurrentUser; today: string; page: number }) {
  const canWrite = can(user.role, "expense.write");
  const [assets, suppliers, items, batches, categories] = await Promise.all([
    loadAssets(user.businessId, page),
    canWrite ? loadSuppliers(user.businessId) : [],
    canWrite ? loadItems(user.farmId) : [],
    canWrite ? loadBatches(user.farmId) : [],
    loadCategories(user.businessId),
  ]);
  return (
    <EquipmentBoard
      assets={assets}
      today={today}
      canWrite={canWrite}
      spending={{
        categories,
        suppliers,
        items,
        batches: batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code })),
        today,
        canWrite,
        canPay: can(user.role, "payout.send"),
      }}
    />
  );
}
