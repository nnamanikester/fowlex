import { describe, expect, it } from "vitest";

import type { Stuck } from "./outbox";
import { holdWords, refusalOf } from "./refusals";

const stuck = (fields: Partial<Stuck>): Stuck => ({
  requestId: "req-0001-abcd",
  url: "/api/expenses",
  body: {},
  label: "Spent ₦12,000 on diesel",
  savedAt: "2026-12-27T09:00:00Z",
  message: "The server's own words.",
  ...fields,
});
const FIX = { reopen: { kind: "expense", answers: { amountKobo: 1 } } };

describe("a refused save, in plain words", () => {
  it("a mistake in the answers: the server's words, and Fix it where its flow can open again", () => {
    expect(refusalOf(stuck({ status: 400, code: "invalid", message: "Choose the category." }))).toEqual({
      title: "Spent ₦12,000 on diesel wasn't saved",
      detail: "Choose the category.",
      actions: ["discard"],
    });
    expect(refusalOf(stuck({ status: 400, code: "invalid", ...FIX })).actions).toEqual(["fix", "discard"]);
  });

  it("changed on another phone since: keep yours or what's saved", () => {
    const changed = refusalOf(stuck({ status: 409, code: "stale", method: "PATCH" }));
    expect(changed.detail).toBe("It was changed on another phone since. Keep yours, or keep what's saved now.");
    expect(changed.actions).toEqual(["keep-mine", "keep-saved"]);
    expect(refusalOf(stuck({ status: 409, code: "other", method: "PATCH" })).actions).toEqual([
      "keep-mine",
      "keep-saved",
    ]);
  });

  it("another conflict: its own words", () => {
    expect(refusalOf(stuck({ status: 409, code: "already_logged", message: "That day is logged." }))).toMatchObject({
      detail: "That day is logged.",
      actions: ["discard"],
    });
    expect(refusalOf(stuck({ status: 409, code: "already_logged", ...FIX })).actions).toEqual(["fix", "discard"]);
  });

  it("not allowed: kept to show an owner", () => {
    expect(refusalOf(stuck({ status: 403, code: "forbidden" })).detail).toBe(
      "Your role can't do this. It's kept here so you can show an owner, who can record it.",
    );
  });

  it("the plan: what, and to an owner where to change it", () => {
    expect(refusalOf(stuck({ status: 403, code: "limit_reached" }), { owner: true })).toMatchObject({
      detail: "The plan has no room for another. Change the plan, then send it again.",
      actions: ["plans", "discard"],
    });
    expect(refusalOf(stuck({ status: 403, code: "feature_locked" }))).toMatchObject({
      detail: "The plan doesn't include this. An owner can change the plan.",
      actions: ["discard"],
    });
    expect(refusalOf(stuck({ status: 403, code: "feature_paused" }), { owner: true })).toMatchObject({
      detail: "Fowlex has paused this for now.",
      actions: ["discard"],
    });
  });

  it("gone: what it was for isn't there any more", () => {
    expect(refusalOf(stuck({ status: 404, code: "not_found" })).detail).toBe(
      "What it was for isn't on Fowlex any more.",
    );
  });

  it("says why everything is waiting, or nothing", () => {
    expect(holdWords("read_only", 3)).toBe(
      "The business can only look for now, so nothing sends until the subscription is paid. They're kept on this phone.",
    );
    expect(holdWords("signed_out", 1)).toBe(
      "You've been signed out. Sign in again to send it. It's kept on this phone.",
    );
    expect(holdWords(null, 2)).toBeNull();
  });
});
