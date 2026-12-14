import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH as saveBrand } from "./settings/brand/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { readSettings } from "@/lib/settings/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const req = (body: unknown) =>
  new Request("https://app.fowlex.com/api/settings/brand", {
    method: "PATCH",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("PATCH /api/settings/brand", () => {
  it("is for owners only", async () => {
    expect((await saveBrand(req({}))).status).toBe(401);
    session.user = actor({ role: "manager" });
    await seatActors();
    expect((await saveBrand(req({ primary: "#1F6F43" }))).status).toBe(403);
  });

  it("saves the colours, or names the field that's wrong", async () => {
    session.user = actor();
    await seatActors();
    const bad = await saveBrand(req({ primary: "greenish" }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatchObject({ code: "invalid_brand", field: "primary" });

    const ok = await saveBrand(req({ primary: "#1f6f43", accent: "#E0A526" }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ primary: "#1F6F43", accent: "#E0A526", theme: null });
    expect((await readSettings(session.user.businessId)).brand.primary).toBe("#1F6F43");

    // A body that isn't JSON is no colours: Fowlex's own look.
    expect(await (await saveBrand(req("{oops"))).json()).toEqual({ primary: null, accent: null, theme: null });
  });
});
