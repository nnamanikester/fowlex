import { describe, expect, it } from "vitest";

import {
  ADMIN_ACTIONS,
  ADMIN_ROLE_LABELS,
  ADMIN_ROLES,
  adminActionsOf,
  type AdminAction,
  canAdmin,
  lockedReason,
} from "./permissions";

/**
 * The whole table, written out by hand: every role against every action. A change to who may do
 * what changes this test too, on purpose.
 */
const Y = true;
const n = false;
//                                    super  treas  bill   supp   sales  read
const EXPECTED: Record<AdminAction, [boolean, boolean, boolean, boolean, boolean, boolean]> = {
  "plans.edit": /*                  */ [Y, n, n, n, n, n],
  "features.override": /*           */ [Y, n, n, n, n, n],
  "subscription.change": /*         */ [Y, n, Y, n, n, n],
  "deal.create": /*                 */ [Y, n, Y, n, Y, n],
  "wallet.correct": /*              */ [Y, Y, n, n, n, n],
  "wallet.fund": /*                 */ [Y, Y, n, n, n, n],
  "withdrawal.review": /*           */ [Y, Y, n, n, n, n],
  "withdrawals.freeze": /*          */ [Y, Y, n, n, n, n],
  "treasury.withdraw": /*           */ [Y, Y, n, n, n, n],
  "refund.issue": /*                */ [Y, n, Y, n, n, n],
  "payments.check": /*              */ [Y, Y, Y, n, n, n],
  "business.suspend": /*            */ [Y, n, n, n, n, n],
  impersonate: /*                   */ [Y, n, n, Y, n, n],
  "impersonate.write": /*           */ [Y, n, n, n, n, n],
  "data.delete": /*                 */ [Y, n, n, n, n, n],
  "staff.manage": /*                */ [Y, n, n, n, n, n],
  "help.edit": /*                   */ [Y, n, n, Y, n, n],
  "support.reply": /*               */ [Y, n, n, Y, n, n],
  "notes.write": /*                 */ [Y, Y, Y, Y, Y, n],
  "operations.run": /*              */ [Y, n, n, n, n, n],
  "messages.send": /*               */ [Y, n, n, Y, n, n],
  "data.export": /*                 */ [Y, n, n, n, n, n],
  "businesses.read": /*             */ [Y, Y, Y, Y, Y, Y],
  "payments.read": /*               */ [Y, Y, Y, n, n, Y],
  "audit.read": /*                  */ [Y, n, n, n, n, Y],
  "operations.read": /*             */ [Y, n, n, n, n, Y],
};
const ROLE_ORDER = ["super_admin", "treasury", "billing", "support", "sales", "read_only"] as const;

describe("admin permissions", () => {
  it("covers every action and every role", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...ADMIN_ACTIONS].sort());
    expect([...ROLE_ORDER].sort()).toEqual([...ADMIN_ROLES].sort());
  });

  const cases = ADMIN_ACTIONS.flatMap((action) =>
    ROLE_ORDER.map((role, i) => [role, action, EXPECTED[action][i]] as const),
  );
  it.each(cases)("%s may %s: %s", (role, action, allowed) => {
    expect(canAdmin(role, action)).toBe(allowed);
    expect(adminActionsOf(role).includes(action)).toBe(allowed);
  });

  it("refuses anything not in the table", () => {
    expect(canAdmin("super_admin", "launch.rockets")).toBe(false);
    expect(canAdmin("owner", "businesses.read")).toBe(false);
    expect(adminActionsOf("nobody" as never)).toEqual([]);
  });

  it("gives read-only staff no change at all", () => {
    expect(adminActionsOf("read_only").every((a) => a.endsWith(".read"))).toBe(true);
  });

  it("names every role on screen", () => {
    for (const role of ADMIN_ROLES) expect(ADMIN_ROLE_LABELS[role].label).toBeTruthy();
  });
});

describe("a locked action, explained", () => {
  it("says who can, and what you are; nothing when you can", () => {
    expect(lockedReason("support", "refund.issue")).toBe("Super admin and Billing can do this. You're Support.");
    expect(lockedReason("read_only", "staff.manage")).toBe("Super admin can do this. You're Read only.");
    expect(lockedReason("sales", "wallet.correct")).toBe("Super admin and Treasury can do this. You're Sales.");
    expect(lockedReason("support", "payments.check")).toBe(
      "Super admin, Treasury and Billing can do this. You're Support.",
    );
    expect(lockedReason("billing", "refund.issue")).toBeNull();
  });
});
