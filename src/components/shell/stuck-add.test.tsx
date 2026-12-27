import { describe, expect, it } from "vitest";

import { refusalReason, stuckWords } from "./stuck-add";
import type { Outgoing, Stuck } from "@/lib/offline/outbox";

const stuck = (kind: NonNullable<Stuck["adds"]>["kind"], name: string, code: string, message: string): Stuck => ({
  requestId: `req-${kind}`,
  url: `/api/${kind}s`,
  body: { name },
  label: `New ${kind}: ${name}`,
  savedAt: "2026-12-26T10:00:00Z",
  adds: { kind, name },
  code,
  message,
});
const waiting = (label: string): Outgoing => ({
  requestId: "req-parent",
  url: "/api/x",
  body: {},
  label,
  savedAt: "2026-12-26T10:00:00Z",
});

describe("why an add was refused, in words", () => {
  // Each kind's own server sentence differs (and some add "Use another name."); the words never do.
  it.each([
    [
      "customer",
      "Mama Ngozi",
      "duplicate",
      "Mama Ngozi is already a customer.",
      "The contract for Mama Ngozi",
      "there's already a customer called Mama Ngozi",
    ],
    [
      "supplier",
      "Feed mill",
      "duplicate_name",
      "There's already a supplier called Feed mill.",
      "Spent ₦9,000 on feed",
      "there's already a supplier called Feed mill",
    ],
    [
      "item",
      "Wood shavings",
      "duplicate_name",
      "There's already an item called Wood shavings. Use another name.",
      "Spent ₦9,000 on Wood shavings",
      "there's already an item called Wood shavings",
    ],
    [
      "house",
      "Pen A",
      "duplicate_name",
      "There's already a house called Pen A. Use another name.",
      "Putting 500 chicks in Pen A",
      "there's already a house called Pen A",
    ],
    [
      "person",
      "Musa Ali",
      "id_taken",
      "That record's id is already used by something else. Add it again.",
      "Advance of ₦10,000 to Musa Ali",
      "the id this phone gave it can't be used",
    ],
  ] as const)("says it plainly for a %s", (kind, name, code, message, parent, reason) => {
    expect(refusalReason(kind, name, code)).toBe(reason);
    expect(stuckWords(stuck(kind, name, code, message), [waiting(parent)])).toBe(
      `${name} wasn't saved: ${reason}. ${parent} is waiting.`,
    );
  });

  it("words the other refusals from their codes, never the server's sentence", () => {
    expect(refusalReason("house", "Pen A", "limit_reached")).toBe("the plan has no room for another house");
    expect(refusalReason("item", "Grit", "forbidden")).toBe("your role can't add an item");
    expect(refusalReason("customer", "Ade", "read_only")).toBe("the business can only look for now, not add");
    expect(refusalReason("supplier", "Vet", "feature_locked")).toBe("adding a supplier isn't open on the plan now");
    expect(refusalReason("person", "Ade", "invalid_employee")).toBe("something in it needs changing");
    expect(refusalReason("person", "Ade")).toBe("something in it needs changing");
  });

  it("says what's waiting, one or several, and nothing when nothing is", () => {
    const s = stuck("customer", "Ade", "duplicate", "Ade is already a customer.");
    expect(stuckWords(s, [])).toBe("Ade wasn't saved: there's already a customer called Ade.");
    expect(stuckWords(s, [waiting("The contract for Ade"), waiting("Order for Ade")])).toBe(
      "Ade wasn't saved: there's already a customer called Ade. The contract for Ade and Order for Ade are waiting.",
    );
  });
});
