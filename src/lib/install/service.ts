import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { connectDb } from "@/lib/db";
import { AccountModel } from "@/models/account";

/**
 * Records that this person opened Fowlex from a phone's home screen (the app reports it when it
 * finds itself running that way). The first time is kept: reporting again changes nothing. True
 * when this was the first time.
 */
export async function recordHomeScreen(user: Pick<CurrentUser, "accountId">, at = new Date()) {
  await connectDb();
  const { modifiedCount } = await AccountModel.updateOne(
    { _id: user.accountId, homeScreenAt: null },
    { $set: { homeScreenAt: at } },
  );
  return modifiedCount === 1;
}
