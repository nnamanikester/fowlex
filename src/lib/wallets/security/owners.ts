import "server-only";

import { connectDb } from "@/lib/db";
import type { Built } from "@/lib/emails/templates";
import { sendTemplate } from "@/lib/emails/send";
import { inBusiness } from "@/lib/tenancy/context";
import { UserModel } from "@/models/user";

// ——— Telling the owners ———

/** A way to reach someone. Email today; SMS joins here once Fowlex has an SMS provider. */
type Channel = (to: { businessId: string; email: string; name: string }, built: Built) => Promise<void>;

const email: Channel = (to, built) => sendTemplate(to.businessId, to.email, built);

/** The channels every owner notice goes out on, in order. (No SMS provider yet: email only.) */
export const CHANNELS: Channel[] = [email];

/** The business's active owners: who hears of every withdrawal and bank change. */
export async function ownersOf(businessId: unknown) {
  await connectDb();
  return inBusiness(businessId, () =>
    UserModel.find({ role: "owner", status: "active" }, { name: 1, email: 1, accountId: 1 }).lean(),
  );
}

/**
 * Tells every owner of the business (`build` makes each one's message), on every channel. Never
 * throws: a notice that can't be sent is logged, and the money it's about still moves.
 */
export async function notifyOwners(businessId: unknown, build: (owner: { name: string }) => Built) {
  const owners = await ownersOf(businessId);
  for (const owner of owners)
    for (const channel of CHANNELS)
      try {
        await channel({ businessId: String(businessId), email: owner.email, name: owner.name }, build(owner));
      } catch (error) {
        console.error("[wallet] telling the owners", error);
      }
}
