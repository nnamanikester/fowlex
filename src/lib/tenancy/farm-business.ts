import mongoose, { type ClientSession, Types } from "mongoose";

/**
 * Which business a farm belongs to. A farm never moves to another business, so the answer is
 * cached for the life of the process: stamping `businessId` on a new record costs one lookup per
 * farm, not one per write. Read straight from the collection, so it runs no model hooks and works
 * from inside any model's middleware.
 */
const cache = new Map<string, Types.ObjectId>();
const MAX_CACHED = 10_000;

export async function businessOfFarm(farmId: unknown, session?: ClientSession | null) {
  const id = toObjectId(farmId);
  if (!id) return null;
  const known = cache.get(String(id));
  if (known) return known;
  const farm = await mongoose.connection
    .collection<{ businessId?: Types.ObjectId | null }>("farms")
    .findOne({ _id: id }, { projection: { businessId: 1 }, session: session ?? undefined });
  const businessId = farm?.businessId ?? null;
  // Only answers are kept: a farm that isn't there yet (or has no business yet) is asked again.
  if (businessId) remember(String(id), businessId);
  return businessId;
}

/** Keeps an answer; a full cache starts over rather than growing without end. */
export function remember(farmId: string, businessId: Types.ObjectId, limit = MAX_CACHED) {
  if (cache.size >= limit) cache.clear();
  cache.set(farmId, businessId);
}

const businesses = new Set<string>();

/**
 * Whether a business exists: a record naming a business that doesn't (a farm's id passed where the
 * business's belongs) is refused rather than filed under nothing. Known ones are remembered.
 */
export async function businessExists(businessId: unknown, session?: ClientSession | null) {
  const id = toObjectId(businessId);
  if (!id) return false;
  if (businesses.has(String(id))) return true;
  const found = await mongoose.connection
    .collection("businesses")
    .findOne({ _id: id }, { projection: { _id: 1 }, session: session ?? undefined });
  if (found) {
    if (businesses.size >= MAX_CACHED) businesses.clear();
    businesses.add(String(id));
  }
  return !!found;
}

/** For tests: start from an empty cache. */
export const forgetFarmBusinesses = () => {
  cache.clear();
  businesses.clear();
};

/** One farm id from a filter value (an id or its string), or null for anything else ($in, $ne…). */
export function toObjectId(value: unknown) {
  if (value instanceof Types.ObjectId) return value;
  if (typeof value === "string" && Types.ObjectId.isValid(value) && value.length === 24)
    return new Types.ObjectId(value);
  return null;
}
