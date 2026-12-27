import { describe, expect, it } from "vitest";

import { batchOnPhone, batchesOnPhone, goneOnPhone, onPhoneWords } from "./on-phone";
import type { Outgoing } from "@/lib/offline/outbox";

const q = (body: Record<string, unknown>, more: Partial<Outgoing> = {}): Outgoing => ({
  requestId: "bat-0001-abcd",
  url: "/api/batches",
  body,
  label: "x",
  savedAt: "2026-12-27T09:00:00Z",
  ...more,
});

describe("a batch waiting on this phone", () => {
  it("is booked chicks to pick up when booked, with what's paid kept", () => {
    const b = batchOnPhone(
      q({
        id: "b1",
        booking: true,
        type: "layer",
        houseId: "h9",
        placedOn: "2027-01-03",
        delivered: 500,
        freeExtras: 0,
      }),
      [],
      "2026-12-27",
    );
    expect(b).toMatchObject({
      type: "layer",
      houseName: "a house",
      pickedUp: false,
      bookedChicks: 500,
      phase: "planned",
    });
    expect(onPhoneWords(b, "2026-12-27")).toBe("New batch, a house, to pick up 2027-01-03 (number when it sends)");
  });

  it("is made from what's sent, with sensible blanks", () => {
    const b = batchOnPhone(q({ delivered: "x" }), [], "2026-12-27");
    expect(b).toMatchObject({ id: "bat-0001-abcd", placedOn: "2026-12-27", delivered: 0, type: "broiler", breed: "" });
  });

  it("lists only placements made on this phone with their own id", () => {
    const list = batchesOnPhone(
      [
        q({ id: "b1", houseId: "h1" }),
        q({ houseId: "h1" }, { requestId: "no-id" }),
        q({ id: "b2" }, { url: "/api/batches/b2", method: "PATCH" }),
        q({ id: "b3" }, { url: "/api/logs" }),
      ],
      [{ id: "h1", name: "House 1" }],
      "2026-12-27",
    );
    expect(list.map((b) => [b.id, b.houseName])).toEqual([["b1", "House 1"]]);
  });

  it("counts the birds that left it in logs waiting on this phone", () => {
    expect(
      goneOnPhone(
        [
          q({ batchId: "b1", deaths: 2, culls: 1 }, { url: "/api/logs" }),
          q({ batchId: "b1", deaths: "x" }, { url: "/api/logs" }),
          q({ batchId: "b1", deaths: 9 }, { url: "/api/logs/l1", method: "PATCH" }),
          q({ batchId: "b2", deaths: 5 }, { url: "/api/logs" }),
        ],
        "b1",
      ),
    ).toBe(3);
  });
});
