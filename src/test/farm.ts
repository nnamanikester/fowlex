import type { Types } from "mongoose";

import { createBusiness } from "@/lib/businesses/service";
import { FarmModel } from "@/models/farm";

/** A farm, with the business that owns it (named after it unless `business` says otherwise). */
export async function makeFarm(fields: { name: string; _id?: Types.ObjectId | string }, business = fields.name) {
  const { _id: businessId } = await createBusiness({ name: business });
  return FarmModel.create({ ...fields, businessId });
}
