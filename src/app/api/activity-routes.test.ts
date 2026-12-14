import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as listActivity } from "./activity/route";
import { POST as markSeen } from "./activity/seen/route";
import { GET as unread } from "./activity/unread/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { runAs } from "@/lib/audit/context";
import { createSupplier } from "@/lib/suppliers/service";
import { makeFarm } from "@/test/farm";
import { UserModel } from "@/models/user";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => undefined,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const BASE = "https://app.fowlex.com";

describe("notification routes", () => {
  it("lets an owner see what others did, count what's new and mark it seen; nobody else can", async () => {
    const f = await makeFarm({ name: "Fowlex Farms" });
    const ada = await UserModel.create({ farmId: f._id, email: "ada@fowlex.com", name: "Ada", role: "owner" });
    const musa = await UserModel.create({ farmId: f._id, email: "musa@fowlex.com", name: "Musa", role: "manager" });
    const as = (u: typeof ada) =>
      ({
        id: u.id,
        businessId: String(f.businessId),
        farmId: String(f._id),
        name: u.name,
        email: u.email,
        role: u.role,
      }) as CurrentUser;
    session.user = as(ada);
    // Looking for the first time: nothing before now is new.
    expect(await (await unread()).json()).toEqual({ count: 0 });
    await new Promise((r) => setTimeout(r, 5));
    await runAs({ id: musa.id, name: "Musa" }, () => createSupplier(as(musa), { name: "Agro store" }));

    const counted = await unread();
    expect(counted.headers.get("cache-control")).toBe("no-store");
    expect(await counted.json()).toEqual({ count: 1 });
    const page = await (await listActivity(new Request(`${BASE}/api/activity?limit=5`))).json();
    expect(page.items[0]).toMatchObject({
      summary: "added supplier Agro store",
      unread: true,
      actor: { name: "Musa" },
    });
    expect((await markSeen()).status).toBe(204);
    expect(await (await unread()).json()).toEqual({ count: 0 });
    expect((await listActivity(new Request(`${BASE}/api/activity?before=${page.items[0].at}`))).status).toBe(200);

    for (const role of ["manager", "finance", "staff"] as const) {
      session.user = { ...as(ada), role };
      expect((await unread()).status).toBe(403);
      expect((await listActivity(new Request(`${BASE}/api/activity`))).status).toBe(403);
      expect((await markSeen()).status).toBe(403);
    }
  });
});
