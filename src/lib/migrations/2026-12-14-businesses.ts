import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";
import { createBusiness } from "@/lib/businesses/service";

type RawFarm = { _id: Types.ObjectId; name: string; businessId?: Types.ObjectId | null };

/**
 * The collections whose records belonged to a farm when this migration was written. Fixed, not read
 * from today's models: a migration must do the same thing on any database, whenever it runs.
 */
export const FARM_COLLECTIONS = [
  "advances",
  "assets",
  "attendances",
  "auditlogs",
  "balanceentries",
  "batches",
  "checkedrecords",
  "collections",
  "contractchanges",
  "contracts",
  "contracttemplates",
  "counters",
  "customers",
  "dailylogs",
  "eggsettings",
  "employees",
  "expensecategories",
  "expenses",
  "forecastsnapshots",
  "healthevents",
  "houses",
  "incubators",
  "inventoryitems",
  "invites",
  "invoices",
  "passwordresets",
  "payments",
  "paystackaccounts",
  "payouts",
  "payrollruns",
  "recurringexpenses",
  "salesorders",
  "scenarios",
  "settings",
  "stockcounts",
  "stockmovements",
  "suppliers",
  "users",
] as const;

/**
 * Before businesses, each farm was its own customer. Gives every farm without one a business of its
 * own, named and linked as the farm already shows itself (its invoice name, its order link), then
 * stamps that business on every record of the farm: soft-deleted ones and the audit log too.
 *
 * Reads and writes the collections directly: no record changes in a way a person did, so nothing
 * goes in the audit log except the new businesses themselves.
 */
export const businessesMigration: Migration = {
  id: "2026-12-14-businesses",
  description: "Give every farm a business, and stamp it on all the farm's records",
  async up({ dryRun, log }) {
    const db = mongoose.connection;
    const farms = await db.collection<RawFarm>("farms").find({}).toArray();
    const collections = FARM_COLLECTIONS;
    let businessesCreated = 0;
    const stamped: Record<string, number> = {};

    for (const farm of farms) {
      let businessId = farm.businessId ?? null;
      if (!businessId) {
        const settings = await db
          .collection<{ businessName?: string; shopSlug?: string | null }>("settings")
          .findOne({ farmId: farm._id });
        const name = settings?.businessName?.trim() || farm.name;
        log(`${dryRun ? "Would make" : "Making"} the business "${name}" for the farm "${farm.name}"`);
        businessesCreated += 1;
        if (!dryRun)
          businessId = await db.transaction(async (session) => {
            const business = await createBusiness({ name, slugFrom: settings?.shopSlug ?? undefined }, session);
            // Only if still unclaimed: a second run never gives a farm two businesses.
            const linked = await db
              .collection("farms")
              .updateOne({ _id: farm._id, businessId: null }, { $set: { businessId: business._id } }, { session });
            if (!linked.modifiedCount) throw new Error(`The farm "${farm.name}" got a business meanwhile.`);
            return business._id;
          });
      }

      for (const name of collections) {
        // { businessId: null } matches records with no businessId at all, too.
        const filter = { farmId: farm._id, businessId: null };
        const count = dryRun
          ? await db.collection(name).countDocuments(filter)
          : (await db.collection(name).updateMany(filter, { $set: { businessId } })).modifiedCount;
        if (count) stamped[name] = (stamped[name] ?? 0) + count;
      }
    }

    const total = Object.values(stamped).reduce((a, b) => a + b, 0);
    log(`${dryRun ? "Would stamp" : "Stamped"} ${total} records across ${Object.keys(stamped).length} collections.`);
    return { farms: farms.length, businessesCreated, stamped };
  },
};
