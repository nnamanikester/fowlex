import { oid } from "./db";
import { SalesOrderModel } from "@/models/sales-order";

/**
 * Birds a batch has sold, the way Sales records them: a delivered order. The daily log no longer
 * takes birds for sale, so a test that needs birds gone through sales uses this.
 */
export async function sellBirds(farmId: string, batchId: string, birds: number, deliveredOn: string) {
  await SalesOrderModel.create({
    farmId,
    number: `SO-T-${oid().toString().slice(-6)}`,
    customerId: oid(),
    deliveryDate: deliveredOn,
    deliveredOn,
    status: "delivered",
    lines: [{ batchId, birds, weightGrams: 0, priceKobo: 1, pricing: "perBird" }],
    totalKobo: birds,
  });
}
