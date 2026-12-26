import "server-only";

import { connectDb } from "@/lib/db";
import { planOf } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { UserModel } from "@/models/user";

import { audienceInput } from "./saving";
import { type Audience } from "./state";

// ---------------------------------------------------------------------------------------------
// Who a message reaches

/** The businesses an audience takes in (active ones). */
async function businessesOf(audience: Audience) {
  const open = { status: "active" as const };
  if (audience.kind === "businesses")
    return BusinessModel.find({ _id: { $in: audience.businessIds }, ...open }, { _id: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
  if (audience.kind === "states") {
    const ids = await FarmModel.distinct("businessId", { state: { $in: audience.states }, deletedAt: null }).setOptions(
      ALL_BUSINESSES,
    );
    return BusinessModel.find({ _id: { $in: ids }, ...open }, { _id: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
  }
  const all = await BusinessModel.find(open, { _id: 1 }).setOptions(ALL_BUSINESSES).lean();
  if (audience.kind === "everyone") return all;
  const onPlan = [];
  for (const b of all) if (audience.planKeys.includes((await planOf(b._id))?.key ?? "")) onPlan.push(b);
  return onPlan;
}

/** The people in those businesses it's for: owners, or everyone on the team (never customers). */
export async function peopleOf(audience: Audience) {
  const businesses = await businessesOf(audience);
  const people = await UserModel.find(
    {
      businessId: { $in: businesses.map((b) => b._id) },
      status: "active",
      role: audience.people === "owners" ? "owner" : { $ne: "customer" },
    },
    { name: 1, email: 1, accountId: 1 },
  )
    .setOptions(ALL_BUSINESSES)
    .lean();
  return { businesses: businesses.length, people };
}

/** How many businesses and people an audience reaches now, for the editor's count as it's chosen. */
export async function audienceCount(input: Record<string, unknown>) {
  await connectDb();
  return asPlatform(async () => {
    const audience = await audienceInput(input);
    const { businesses, people } = await peopleOf(audience);
    return { businesses, people: new Set(people.map((p) => String(p.accountId ?? p._id))).size };
  });
}
