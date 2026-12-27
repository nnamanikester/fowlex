// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setOutboxOwner } from "./outbox";
import {
  choicesKey,
  fetchOrSnapshot,
  forgetSnapshots,
  keepSnapshot,
  readSnapshot,
  refreshChoices,
  SNAPSHOT_CAP,
  snapshotId,
} from "./snapshots";
import { backend, storeName } from "./store";
import { newPhone } from "@/test/outbox";

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const BAYO = { accountId: "acc-bayo", businessId: "biz-2", farmId: "farm-9" };
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const noSignal = () =>
  vi.fn(async (): Promise<Response> => {
    throw new TypeError("Failed to fetch");
  });

beforeEach(() => {
  newPhone();
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => vi.unstubAllGlobals());

describe("what was last seen on this phone", () => {
  it("is found by farm, part and arguments, in any order", () => {
    expect(snapshotId({ farm: "f1", part: "batch.costs", args: { to: "b", from: "a" } })).toBe(
      snapshotId({ farm: "f1", part: "batch.costs", args: { from: "a", to: "b", skip: undefined } }),
    );
    expect(snapshotId({ part: "overview" })).toBe("all|overview|[]");
    expect(choicesKey(undefined)).toEqual({ farm: null, part: "choices" });
  });

  it("keeps it for the person signed in, with when it was taken, and never shows it to anyone else", async () => {
    await keepSnapshot({ farm: "farm-1", part: "overview" }, { birds: 900 }, { takenAt: "2026-12-27T09:14:00Z" });
    expect(await readSnapshot({ farm: "farm-1", part: "overview" })).toEqual({
      data: { birds: 900 },
      takenAt: "2026-12-27T09:14:00Z",
    });
    expect(await readSnapshot({ farm: "farm-1", part: "overview" }, BAYO)).toBeNull();
    setOutboxOwner(null);
    expect(await readSnapshot({ farm: "farm-1", part: "overview" })).toBeNull();
    await keepSnapshot({ part: "overview" }, { birds: 1 });
    expect(await readSnapshot({ part: "overview" }, ADA)).toBeNull();
  });

  it("drops the oldest past the cap, and never touches what's waiting to send", async () => {
    await backend().put(storeName(ADA), "outbox", "req-0001-abcd", { requestId: "req-0001-abcd" });
    for (let i = 0; i <= SNAPSHOT_CAP; i++)
      await keepSnapshot({ part: `p${i}` }, i, { takenAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
    expect(await readSnapshot({ part: "p0" })).toBeNull();
    expect(await readSnapshot({ part: "p1" })).toMatchObject({ data: 1 });
    expect(await readSnapshot({ part: `p${SNAPSHOT_CAP}` })).toMatchObject({ data: SNAPSHOT_CAP });
    expect(await backend().all(storeName(ADA), "outbox")).toHaveLength(1);
  });

  it("goes for everyone on signing out, leaving what's waiting to send", async () => {
    await keepSnapshot({ part: "overview" }, 1);
    await keepSnapshot({ part: "overview" }, 2, { who: BAYO });
    await backend().put(storeName(BAYO), "outbox", "req-0001-abcd", { requestId: "req-0001-abcd" });
    await forgetSnapshots();
    expect(await readSnapshot({ part: "overview" }, ADA)).toBeNull();
    expect(await readSnapshot({ part: "overview" }, BAYO)).toBeNull();
    expect(await backend().all(storeName(BAYO), "outbox")).toHaveLength(1);
  });

  it("does without when the phone's store won't take it", async () => {
    const put = vi.spyOn(backend(), "put").mockRejectedValue(new Error("QuotaExceededError"));
    await expect(keepSnapshot({ part: "overview" }, 1)).resolves.toBeUndefined();
    put.mockRestore();
  });
});

describe("a part that reloads on the phone", () => {
  it("reads from the server with a signal and keeps it; with none, the snapshot, marked as from the phone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(200, { money: 5 })),
    );
    const fresh = await fetchOrSnapshot<{ money: number }>("/api/finance", { part: "finance" });
    expect(fresh).toMatchObject({ data: { money: 5 }, fromPhone: false });
    await vi.waitFor(async () => expect(await readSnapshot({ part: "finance" })).toMatchObject({ data: { money: 5 } }));

    vi.stubGlobal("fetch", noSignal());
    expect(await fetchOrSnapshot("/api/finance", { part: "finance" })).toMatchObject({
      data: { money: 5 },
      fromPhone: true,
      takenAt: fresh.takenAt,
    });
    // Never seen on this phone: the lack of signal, as it was.
    await expect(fetchOrSnapshot("/api/forecasts", { part: "forecasts" })).rejects.toMatchObject({ status: 0 });
  });

  it("throws what the server refused, as usual", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(403, { error: { code: "forbidden", message: "No." } })),
    );
    await expect(fetchOrSnapshot("/api/finance", { part: "finance" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("keeps what forms choose from afresh, for the farm in view, only with a signal and someone signed in", async () => {
    const fetch = vi.fn(async () => answer(200, { batches: [], customers: [{ id: "c1", name: "The Grill" }] }));
    vi.stubGlobal("fetch", fetch);
    await refreshChoices();
    expect(fetch).toHaveBeenCalledWith("/api/offline/choices", expect.objectContaining({ method: "GET" }));
    await vi.waitFor(async () =>
      expect(await readSnapshot(choicesKey("farm-1"))).toMatchObject({ data: { customers: [{ name: "The Grill" }] } }),
    );
    setOnline(false);
    await refreshChoices();
    setOnline(true);
    setOutboxOwner(null);
    await refreshChoices();
    expect(fetch).toHaveBeenCalledOnce();
    // A refusal leaves what's kept as it was.
    setOutboxOwner(ADA);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(500)),
    );
    await expect(refreshChoices()).resolves.toBeUndefined();
  });
});
