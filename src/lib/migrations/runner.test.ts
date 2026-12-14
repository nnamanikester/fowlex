import { describe, expect, it, vi } from "vitest";

import { type Migration, runMigrations, STALE_AFTER_MS } from "./runner";
import { currentActor } from "@/lib/audit/context";
import { MigrationRunModel } from "@/models/migration-run";
import { setupTestDb } from "@/test/db";

setupTestDb();

const migration = (id: string, up: Migration["up"] = async () => ({ ok: true })): Migration => ({
  id,
  description: `Migration ${id}`,
  up: vi.fn(up),
});

describe("runMigrations", () => {
  it("runs each migration once, oldest first, as Fowlex's migration", async () => {
    const order: string[] = [];
    const actors: unknown[] = [];
    const b = migration("2026-02-b", async () => {
      order.push("b");
      return {};
    });
    const a = migration("2026-01-a", async () => {
      order.push("a");
      actors.push(currentActor()?.name);
      return { changed: 3 };
    });
    const log = vi.fn();
    expect(await runMigrations([b, a], { log })).toEqual([
      { id: "2026-01-a", status: "ran", result: { changed: 3 } },
      { id: "2026-02-b", status: "ran", result: {} },
    ]);
    expect(order).toEqual(["a", "b"]);
    expect(actors).toEqual(["Fowlex (migration)"]);
    expect(log).toHaveBeenCalledWith("Running 2026-01-a: Migration 2026-01-a");
    expect(await MigrationRunModel.findById("2026-01-a").lean()).toMatchObject({
      status: "done",
      result: { changed: 3 },
    });

    // A second deploy: nothing runs again.
    expect(await runMigrations([a, b])).toEqual([
      { id: "2026-01-a", status: "already done" },
      { id: "2026-02-b", status: "already done" },
    ]);
    expect(a.up).toHaveBeenCalledTimes(1);
  });

  it("only says what a dry run would change, and records nothing", async () => {
    const a = migration("2026-01-a", async ({ dryRun }) => ({ dryRun }));
    expect(await runMigrations([a], { dryRun: true })).toEqual([
      { id: "2026-01-a", status: "would run", result: { dryRun: true } },
    ]);
    expect(await MigrationRunModel.countDocuments()).toBe(0);
  });

  it("stops at a failure, records it, and runs it again next time", async () => {
    let fail = true;
    const a = migration("2026-01-a", async () => {
      if (fail) throw new Error("disk full");
      return {};
    });
    const b = migration("2026-02-b");
    await expect(runMigrations([a, b])).rejects.toThrow("Migration 2026-01-a failed: disk full");
    expect(b.up).not.toHaveBeenCalled();
    expect(await MigrationRunModel.findById("2026-01-a").lean()).toMatchObject({
      status: "failed",
      error: "disk full",
    });

    fail = false;
    expect((await runMigrations([a, b])).map((o) => o.status)).toEqual(["ran", "ran"]);
    expect(await MigrationRunModel.findById("2026-01-a").lean()).toMatchObject({ status: "done", error: "" });
  });

  it("records a failure that isn't an Error too", async () => {
    const a = migration("2026-01-a", () => Promise.reject("nope"));
    await expect(runMigrations([a])).rejects.toThrow("failed: nope");
  });

  it("refuses two migrations with one id", async () => {
    await expect(runMigrations([migration("x"), migration("x")])).rejects.toThrow("share an id");
  });

  it("waits while another deploy runs it, and skips it once that one finishes", async () => {
    await MigrationRunModel.create({ _id: "2026-01-a", status: "running", startedAt: new Date() });
    setTimeout(() => void MigrationRunModel.updateOne({ _id: "2026-01-a" }, { status: "done" }).exec(), 500);
    const a = migration("2026-01-a");
    const log = vi.fn();
    expect(await runMigrations([a], { log })).toEqual([{ id: "2026-01-a", status: "already done" }]);
    expect(a.up).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("Waiting for 2026-01-a, running elsewhere…");
  });

  it("gives up waiting after a while", async () => {
    await MigrationRunModel.create({ _id: "2026-01-a", status: "running", startedAt: new Date() });
    await expect(runMigrations([migration("2026-01-a")], { waitMs: 0 })).rejects.toThrow("still running elsewhere");
  });

  it("takes over a run that went quiet", async () => {
    const startedAt = new Date(Date.now() - STALE_AFTER_MS - 1_000);
    await MigrationRunModel.create({ _id: "2026-01-a", status: "running", startedAt });
    const a = migration("2026-01-a");
    expect((await runMigrations([a]))[0].status).toBe("ran");
    expect(a.up).toHaveBeenCalledTimes(1);
  });

  it("lets other database errors through", async () => {
    vi.spyOn(MigrationRunModel, "create").mockRejectedValueOnce(new Error("no connection"));
    await expect(runMigrations([migration("2026-01-a")])).rejects.toThrow("no connection");
  });
});
