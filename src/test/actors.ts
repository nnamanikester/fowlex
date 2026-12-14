import mongoose from "mongoose";

import type { CurrentUser } from "@/lib/auth/current-user";

const id = () => String(new mongoose.Types.ObjectId());

/** Every farm a test's actors work on, with its business: made again after each wipe. */
const seats = new Map<string, string>();

/**
 * Someone signed in, for a test: an owner named Ada unless `fields` say otherwise, on a farm of
 * their own business. Pass `farmId` (and `businessId`) to put them on another actor's farm; the
 * business follows the farm. The business and farm are real records, made before each test
 * (setupTestDb); an actor made inside a test needs `await seatActors()` before writing.
 */
export function actor(fields: Partial<CurrentUser> = {}): CurrentUser {
  const farmId = fields.farmId ?? id();
  const businessId = fields.businessId ?? seats.get(farmId) ?? id();
  seats.set(farmId, businessId);
  return { id: id(), name: "Ada", email: "ada@farm.ng", role: "owner", ...fields, farmId, businessId };
}

/** Makes the business and farm behind every actor so far, where they aren't there yet. */
export async function seatActors() {
  const db = mongoose.connection;
  if (db.readyState !== 1) return;
  for (const [farmId, businessId] of seats) {
    const b = new mongoose.Types.ObjectId(businessId);
    const f = new mongoose.Types.ObjectId(farmId);
    await db.collection("businesses").updateOne(
      { _id: b },
      {
        $setOnInsert: {
          name: "Fowlex Farms",
          slug: `test-${businessId}`,
          status: "active",
          countryCode: "NG",
          currency: "NGN",
          timezone: "Africa/Lagos",
          locale: "en-NG",
          deletedAt: null,
        },
      },
      { upsert: true },
    );
    await db
      .collection("farms")
      .updateOne(
        { _id: f },
        { $setOnInsert: { businessId: b, name: "Fowlex Farms", status: "active", deletedAt: null } },
        { upsert: true },
      );
  }
}
