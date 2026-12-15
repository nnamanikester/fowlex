import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH } from "./settings/payments/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const patch = (body: unknown) =>
  PATCH(new Request("https://app.fowlex.com/api/settings/payments", { method: "PATCH", body: JSON.stringify(body) }));

describe("PATCH /api/settings/payments", () => {
  it("lets an owner choose how customers pay", async () => {
    session.user = actor();
    await seatActors();
    const saved = await patch({ choice: "manual" });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ choice: "manual", onlineAllowed: true, bank: null, pinSet: false });
    expect((await patch({ choice: "sometimes" })).status).toBe(400);
  });

  it("is for owners", async () => {
    session.user = actor({ role: "manager" });
    await seatActors();
    expect((await patch({ choice: "manual" })).status).toBe(403);
  });
});
