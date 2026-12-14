import { Types } from "mongoose";

/**
 * A filter for the people who work on a farm: those on every farm of its business, and those it
 * was chosen for. Put it with the business (or inside one), so it reaches no other business's.
 */
export const worksOn = (farmId: unknown) => ({
  $or: [{ allFarms: true }, { farmIds: new Types.ObjectId(String(farmId)) }],
});
