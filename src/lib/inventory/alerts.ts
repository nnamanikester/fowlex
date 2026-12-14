import "server-only";

import { listItems } from "./items";
import { quantity } from "./rules";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { lowStock as lowStockEmail } from "@/lib/emails/templates";
import { FarmModel } from "@/models/farm";
import { InventoryItemModel } from "@/models/inventory-item";
import { worksOn } from "@/lib/users/on-farm";
import { UserModel } from "@/models/user";
import { everyBusiness } from "@/lib/tenancy/jobs";

/** The farm's items at or under their reorder level, lowest first. */
export async function lowStock(farmId: string) {
  return (await listItems(farmId)).filter((i) => i.low).sort((a, b) => a.onHand - b.onHand);
}

/**
 * Tells each farm's owners, by email, about items that have just run low: once per item, until it
 * is restocked above its reorder level and runs low again. Returns how many emails went out.
 */
export async function sendLowStockAlerts(origin: string, now = new Date()) {
  return everyBusiness(async () => {
    await connectDb();
    let sent = 0;
    for (const farm of await FarmModel.find({}, { name: 1, businessId: 1 }).lean()) {
      const farmId = String(farm._id);
      const items = await listItems(farmId);
      // Restocked: ready to warn again next time.
      const recovered = items.filter((i) => !i.low).map((i) => i.id);
      if (recovered.length)
        await InventoryItemModel.updateMany(
          { _id: { $in: recovered }, lowAlertedAt: { $ne: null } },
          { $set: { lowAlertedAt: null } },
        );

      const told = new Set(
        (await InventoryItemModel.find({ farmId, lowAlertedAt: { $ne: null } }, { _id: 1 }).lean()).map((i) =>
          String(i._id),
        ),
      );
      const fresh = items.filter((i) => i.low && !told.has(i.id));
      if (!fresh.length) continue;
      // The owners who work on this farm.
      const owners = await UserModel.find(
        { businessId: farm.businessId, role: "owner", status: "active", ...worksOn(farmId) },
        { email: 1, name: 1 },
      ).lean();
      const list = fresh.map((i) => ({
        name: i.name,
        left: quantity(i.onHand, i.unit),
        reorder: quantity(i.reorderLevel!, i.unit),
      }));
      for (const owner of owners) {
        await sendTemplate(
          String(farm.businessId),
          owner.email,
          lowStockEmail({ name: owner.name, farm: farm.name, items: list, link: `${origin}/inventory` }),
          { origin },
        );
        sent++;
      }
      await InventoryItemModel.updateMany({ _id: { $in: fresh.map((i) => i.id) } }, { $set: { lowAlertedAt: now } });
    }
    return sent;
  });
}
