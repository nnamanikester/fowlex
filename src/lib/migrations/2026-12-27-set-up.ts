import mongoose from "mongoose";

import type { Migration } from "./runner";

/**
 * Sign-up (phase 6) sends the owners of a business that isn't set up yet to /setup, and keeps
 * money and invites from anyone whose email isn't confirmed. Everything from before it was set up
 * long ago (Fowlex Farms and every business Fowlex made) and everyone in it came by an emailed
 * invite or from Fowlex: each business is marked set up when it was made, and each account's
 * email confirmed when it was made, so none of them ever sees setup or is asked to confirm.
 *
 * Collections are named as they are today. Only records without the field are touched, so a
 * business that signed up since (setupDoneAt null) keeps its setup; safe to run again.
 */
export const setUpMigration: Migration = {
  id: "2026-12-27-set-up",
  description: "Mark every business from before sign-up as set up, and every account's email as confirmed",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const missing = (field: string) => ({ [field]: { $exists: false } });
    const businesses = await db.collection("businesses").countDocuments(missing("setupDoneAt"));
    const accounts = await db.collection("accounts").countDocuments(missing("emailConfirmedAt"));
    if (!dryRun) {
      await db
        .collection("businesses")
        .updateMany(missing("setupDoneAt"), [{ $set: { setupDoneAt: { $ifNull: ["$createdAt", "$$NOW"] } } }]);
      await db
        .collection("accounts")
        .updateMany(missing("emailConfirmedAt"), [
          { $set: { emailConfirmedAt: { $ifNull: ["$createdAt", "$$NOW"] } } },
        ]);
    }
    log(
      `${dryRun ? "Would mark" : "Marked"} ${businesses} businesses set up and ${accounts} accounts' emails confirmed`,
    );
    return { businesses, accounts };
  },
};
