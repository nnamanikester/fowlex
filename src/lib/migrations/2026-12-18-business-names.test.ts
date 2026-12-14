import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { MIGRATIONS } from "./index";
import { businessNamesMigration } from "./2026-12-18-business-names";
import { setupTestDb } from "@/test/db";

setupTestDb();

const db = () => mongoose.connection;
const run = (dryRun = false) => businessNamesMigration.up({ dryRun, log: () => {} });

/** Fowlex Farms itself, a business left with the old default, and one that named itself. */
async function businesses() {
  const [fowlex, green, kester] = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
  await db()
    .collection("businesses")
    .insertMany([
      { _id: fowlex, name: "Fowlex Farms", slug: "fowlex-farms" },
      { _id: green, name: "Green Acres", slug: "green-acres" },
      { _id: kester, name: "Kester Birds", slug: "kester-birds" },
    ]);
  await db()
    .collection("settings")
    .insertMany([
      { businessId: fowlex, businessName: "Fowlex Farms" },
      { businessId: green, businessName: "Fowlex Farms" },
      { businessId: kester, businessName: "Kester Agro Ltd" },
      // Settings with no business left: not this migration's to touch.
      { businessId: new Types.ObjectId(), businessName: "Fowlex Farms" },
    ]);
  return { fowlex, green, kester };
}

const nameOf = async (businessId: Types.ObjectId) =>
  (await db().collection("settings").findOne({ businessId }))?.businessName;

describe("the business names migration", () => {
  it("runs after the levels repair", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-18-business-names")).toBe(ids.indexOf("2026-12-17-levels-repair") + 1);
  });

  it("takes the old default off a business with another name, and nothing else", async () => {
    const { fowlex, green, kester } = await businesses();
    expect(await run(true)).toEqual({ cleared: 1 });
    expect(await nameOf(green)).toBe("Fowlex Farms");

    expect(await run()).toEqual({ cleared: 1 });
    expect(await nameOf(green)).toBe("");
    expect(await nameOf(fowlex)).toBe("Fowlex Farms");
    expect(await nameOf(kester)).toBe("Kester Agro Ltd");
    // Again: nothing left to do.
    expect(await run()).toEqual({ cleared: 0 });
  });
});
