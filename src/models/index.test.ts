import mongoose from "mongoose";
import { describe, expect, it } from "vitest";

import { ALL_MODELS, ensureIndexes } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

// Building every collection's indexes from nothing is slow (more so while coverage is measured).
const BUILD = 90_000;

describe("ensureIndexes", () => {
  it("lists every model the app defines", () => {
    const app = Object.keys(mongoose.models).filter((name) => !name.startsWith("Test"));
    expect(ALL_MODELS.map((m) => m.modelName).sort()).toEqual(app.sort());
  });

  it(
    "builds the indexes the app relies on, and is safe to run again",
    async () => {
      await mongoose.connection.db!.dropDatabase();
      expect(await ensureIndexes()).toHaveLength(ALL_MODELS.length);
      await ensureIndexes();

      const indexes = async (collection: string) =>
        (await mongoose.connection.db!.collection(collection).indexes()).map((i) => ({
          key: i.key,
          unique: !!i.unique,
        }));
      expect(await indexes("accounts")).toContainEqual({ key: { email: 1 }, unique: true });
      expect(await indexes("users")).toContainEqual({ key: { businessId: 1, accountId: 1 }, unique: true });
      expect(await indexes("users")).not.toContainEqual({ key: { email: 1 }, unique: true });
      expect(await indexes("settings")).toContainEqual({ key: { businessId: 1 }, unique: true });
      expect(await indexes("auditlogs")).toContainEqual({ key: { farmId: 1, createdAt: -1 }, unique: false });
      const resets = await mongoose.connection.db!.collection("passwordresets").indexes();
      expect(resets.find((i) => i.key.expiresAt)?.expireAfterSeconds).toBe(24 * 60 * 60);
    },
    BUILD,
  );

  it(
    "replaces an index whose rule changed: a purchase may list one item twice",
    async () => {
      await mongoose.connection.db!.dropDatabase();
      const movements = mongoose.connection.db!.collection("stockmovements");
      // The old rule: one movement per record and item, for purchases too.
      await movements.createIndex(
        { "source.kind": 1, "source.id": 1, itemId: 1 },
        { unique: true, partialFilterExpression: { "source.id": { $type: "objectId" } } },
      );
      await ensureIndexes();
      const rule = (await movements.indexes()).find((i) => i.key["source.kind"]);
      expect(rule?.partialFilterExpression).toEqual({ "source.kind": "daily-log", deletedAt: null });
    },
    BUILD,
  );
});
