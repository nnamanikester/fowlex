// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { keepFile, fileOf, forgetFiles } from "./files";
import { backend, closeStores, keepsFiles, ownerOfStore, storeName, storesOnPhone } from "./store";
import { newPhone } from "@/test/outbox";

const ADA = { accountId: "acc-ada", businessId: "biz-1" };
const BAYO = { accountId: "acc-bayo", businessId: "biz-2" };

describe("the phone's store, one per person and business", () => {
  it("is named for the person and business, and read back from its name", () => {
    expect(storeName(ADA)).toBe("fowlex:acc-ada:biz-1");
    expect(ownerOfStore("fowlex:acc-ada:biz-1")).toEqual(ADA);
    expect(ownerOfStore("something-else")).toBeNull();
  });

  for (const indexedDB of [true, false]) {
    describe(indexedDB ? "in IndexedDB" : "in localStorage, where there's no IndexedDB", () => {
      beforeEach(() => newPhone({ indexedDB }));

      it("keeps, reads, lists, removes and clears entries, each store its own", async () => {
        expect(keepsFiles()).toBe(indexedDB);
        const db = backend();
        await db.put(storeName(ADA), "snapshots", "a", { n: 1 });
        await db.put(storeName(ADA), "snapshots", "b", { n: 2 });
        await db.put(storeName(BAYO), "snapshots", "a", { n: 9 });
        expect(await db.get(storeName(ADA), "snapshots", "a")).toEqual({ n: 1 });
        expect(await db.get(storeName(ADA), "snapshots", "zz")).toBeUndefined();
        expect((await db.all(storeName(ADA), "snapshots")).map((e) => e.key).sort()).toEqual(["a", "b"]);
        expect((await storesOnPhone()).sort()).toEqual([storeName(ADA), storeName(BAYO)]);
        await db.remove(storeName(ADA), "snapshots", ["a"]);
        expect(await db.all(storeName(ADA), "snapshots")).toEqual([{ key: "b", value: { n: 2 } }]);
        await db.clear(storeName(ADA), "snapshots");
        expect(await db.all(storeName(ADA), "snapshots")).toEqual([]);
        expect(await db.get(storeName(BAYO), "snapshots", "a")).toEqual({ n: 9 });
        // Opened afresh (a new visit), it's all still there.
        closeStores();
        expect(await backend().get(storeName(BAYO), "snapshots", "a")).toEqual({ n: 9 });
      });

      it("keeps a receipt photo with a save, gives it back to upload, and forgets it after", async () => {
        const photo = new File([new Uint8Array([1, 2, 3, 250])], "receipt.jpg", { type: "image/jpeg" });
        const kept = await keepFile(ADA, "receipt", photo);
        expect(kept).toMatchObject({ field: "receipt", name: "receipt.jpg", type: "image/jpeg" });
        const back = await fileOf(ADA, kept);
        expect(back?.name).toBe("receipt.jpg");
        expect(back?.type).toBe("image/jpeg");
        expect([...new Uint8Array(await back!.arrayBuffer())]).toEqual([1, 2, 3, 250]);
        // Nobody else's store has it.
        expect(await fileOf(BAYO, kept)).toBeNull();
        await forgetFiles(ADA, [kept]);
        expect(await fileOf(ADA, kept)).toBeNull();
      });
    });
  }

  it("treats a broken localStorage shelf as empty", async () => {
    newPhone({ indexedDB: false });
    window.localStorage.setItem(`${storeName(ADA)}:snapshots`, "not json");
    expect(await backend().all(storeName(ADA), "snapshots")).toEqual([]);
    window.localStorage.setItem(`${storeName(ADA)}:snapshots`, "[1,2]");
    expect(await backend().all(storeName(ADA), "snapshots")).toEqual([]);
  });
});
