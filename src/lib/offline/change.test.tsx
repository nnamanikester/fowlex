// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { changeOrKeep, KEPT_ON_PHONE, savedWords } from "./change";
import { type Outgoing, setOutboxOwner } from "./outbox";
import { choicesKey, keepPricesOnPhone, keepSnapshot, readSnapshot } from "./snapshots";
import { waitingPrices } from "@/lib/shop/on-phone";
import { keptFor, newPhone } from "@/test/outbox";

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

beforeEach(() => {
  newPhone();
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => vi.unstubAllGlobals());

describe("a change saved on the phone first", () => {
  it("is sent at once with a signal, from the version it was made at", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ name: "House 1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const sent = await changeOrKeep("/api/houses/h1", { name: "House 1" }, { label: "House 1", version: 2 });
    expect(sent).toEqual({ queued: false, result: { name: "House 1" } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/houses/h1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toMatchObject({ name: "House 1", version: 2 });
    expect(savedWords(sent)).toBe("Saved.");
  });

  it("is kept on the phone with no signal, and says so", async () => {
    setOnline(false);
    const sent = await changeOrKeep("/api/settings", { businessName: "Ada Farms" }, { label: "Business settings" });
    expect(sent).toEqual({ queued: true });
    expect(savedWords(sent, "Done.")).toBe(KEPT_ON_PHONE);
    expect((await keptFor(ADA)).queued).toMatchObject([
      { url: "/api/settings", method: "PATCH", body: { businessName: "Ada Farms" }, label: "Business settings" },
    ]);
  });
});

describe("a price list changed on the phone", () => {
  const change = (prices: unknown[]): Outgoing => ({
    requestId: "r",
    url: "/api/shop",
    body: { prices },
    label: "x",
    savedAt: "",
  });

  it("sells at the latest prices waiting, named as the server would", () => {
    expect(waitingPrices([])).toBeNull();
    expect(waitingPrices([{ ...change([]), url: "/api/settings" }])).toBeNull();
    expect(
      waitingPrices([
        change([{ name: "Old", pricing: "perBird", priceKobo: 1 }]),
        change([
          { id: "p1", name: " Big birds ", pricing: "perBird", priceKobo: 800_000 },
          { name: "", pricing: "perKg", priceKobo: 320_000 },
          { name: "Half done", pricing: "perKg", priceKobo: null },
        ]),
      ]),
    ).toEqual([
      { id: "p1", name: "Big birds", pricing: "perBird", priceKobo: 800_000 },
      { id: "on-phone-1", name: "By weight", pricing: "perKg", priceKobo: 320_000 },
    ]);
  });

  it("puts the new prices in what forms choose from, keeping when it was taken", async () => {
    await keepSnapshot(choicesKey("farm-1"), { customers: [], prices: [] }, { takenAt: "2026-12-27T09:00:00Z" });
    await keepPricesOnPhone([{ name: "Live bird", pricing: "perBird", priceKobo: 750_000 }]);
    expect(await readSnapshot(choicesKey("farm-1"))).toEqual({
      data: { customers: [], prices: [{ name: "Live bird", pricing: "perBird", priceKobo: 750_000 }] },
      takenAt: "2026-12-27T09:00:00Z",
    });
    expect(await readSnapshot(choicesKey(null))).toBeNull();
    setOutboxOwner(null);
    await expect(keepPricesOnPhone([])).resolves.toBeUndefined();
  });
});
