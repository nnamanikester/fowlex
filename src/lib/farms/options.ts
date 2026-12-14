import "server-only";

import { connectDb } from "@/lib/db";
import type { FarmOption } from "@/lib/farms/view";
import { FarmModel } from "@/models/farm";

/** The business's working farms, oldest first: what the switcher offers. */
export async function farmOptions(businessId: string): Promise<FarmOption[]> {
  await connectDb();
  const farms = await FarmModel.find({ businessId, status: { $ne: "closed" } }, { name: 1, state: 1 })
    .sort({ _id: 1 })
    .lean();
  return farms.map((f) => ({ id: String(f._id), name: f.name, state: f.state ?? "" }));
}
