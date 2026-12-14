import { oid } from "./db";
import { businessOfFarm } from "@/lib/tenancy/farm-business";
import { SalesOrderModel } from "@/models/sales-order";

/**
 * Birds a batch has sold, the way Sales records them: a delivered order. The daily log no longer
 * takes birds for sale, so a test that needs birds gone through sales uses this. The order is the
 * business's: the one that owns the batch's farm.
 */
export async function sellBirds(farmId: string, batchId: string, birds: number, deliveredOn: string) {
  await SalesOrderModel.create({
    businessId: await businessOfFarm(farmId),
    number: `SO-T-${oid().toString().slice(-6)}`,
    customerId: oid(),
    deliveryDate: deliveredOn,
    deliveredOn,
    status: "delivered",
    lines: [{ batchId, birds, weightGrams: 0, priceKobo: 1, pricing: "perBird" }],
    totalKobo: birds,
  });
}
