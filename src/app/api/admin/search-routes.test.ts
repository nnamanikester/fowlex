import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as search } from "./search/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { consoleSearch, type SearchHit } from "@/lib/admin/search";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { createBusiness } from "@/lib/businesses/service";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { BusinessModel } from "@/models/business";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
const host = vi.hoisted(() => ({ value: "admin.fowlex.com" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: host.value }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  host.value = "admin.fowlex.com";
});

const ask = (q: string) => search(new Request(`https://admin.fowlex.com/api/admin/search?q=${encodeURIComponent(q)}`));
const hitsOf = async (q: string) => ((await (await ask(q)).json()) as { results: SearchHit[] }).results;

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com`, name: `${role} person` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
  return user;
}

const addOwner = (businessId: unknown, name: string, email: string) =>
  mongoose.connection.collection("users").insertOne({
    businessId: new Types.ObjectId(String(businessId)),
    accountId: new Types.ObjectId(),
    name,
    email,
    role: "owner",
    status: "active",
    createdAt: new Date(),
    deletedAt: null,
  });

/** Harbour Birds (owned by Chika, on Growth), Green Acres (suspended), and a staff member, Bola. */
async function world() {
  const growth = await createPlan({
    name: "Growth",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    extraFarmKobo: null,
    limits: { team: 5, houses: 10, active_batches: 10 },
    features: [],
  });
  const harbour = await createBusiness({ name: "Harbour Birds" });
  await assignPlan(harbour._id, growth.id);
  await addOwner(harbour._id, "Chika Eze", "chika@harbour.ng");
  // A second owner, later: the first one is the one shown.
  await addOwner(harbour._id, "Emeka Eze", "emeka@harbour.ng");
  const green = await createBusiness({ name: "Green Acres" });
  await BusinessModel.updateOne({ _id: green._id }, { status: "suspended" });
  await makePlatformUser({ role: "billing", email: "bola@fowlex.com", name: "Bola Ade" });
  return { harbour: String(harbour._id), green: String(green._id) };
}

describe("the console's ⌘K search", () => {
  it("finds a business by its name, its owner's name or email, or a pasted id, with who owns it and its plan", async () => {
    const { harbour, green } = await world();
    await signInAs("super_admin");

    const byName = await hitsOf("harb");
    expect(byName).toEqual([
      {
        kind: "business",
        id: harbour,
        label: "Harbour Birds",
        hint: "chika@harbour.ng · Growth",
        href: `/businesses/${harbour}`,
      },
    ]);
    expect((await hitsOf("Chika")).map((h) => h.id)).toEqual([harbour]);
    expect((await hitsOf("harbour.ng")).map((h) => h.id)).toEqual([harbour]);
    const pasted = await hitsOf(green);
    expect(pasted.map((h) => [h.label, h.hint])).toEqual([["Green Acres", "suspended"]]);
  });

  it("finds staff only for a role that manages staff", async () => {
    await world();
    await signInAs("super_admin");
    expect((await hitsOf("bola")).map((h) => [h.kind, h.label, h.hint, h.href])).toEqual([
      ["staff", "Bola Ade", "Billing · bola@fowlex.com", "/staff"],
    ]);
  });

  it("never returns what the role can't open", async () => {
    await world();
    // Support reads businesses but doesn't manage staff.
    await signInAs("support");
    expect(await hitsOf("bola")).toEqual([]);
    expect((await hitsOf("harbour")).map((h) => h.kind)).toEqual(["business"]);
    // Every role but those lacking businesses.read sees businesses; none sees staff without staff.manage.
    expect(await consoleSearch("sales", "bola")).toEqual([]);
    expect((await consoleSearch("read_only", "harbour")).length).toBe(1);
    expect(await consoleSearch("treasury", "Bola Ade")).toEqual([]);
  });

  it("asks for at least two letters, and treats what's typed as text", async () => {
    await world();
    await signInAs("super_admin");
    expect(await hitsOf("h")).toEqual([]);
    expect(await hitsOf("   ")).toEqual([]);
    expect(await hitsOf(".*")).toEqual([]);
  });

  it("is only for signed-in staff, on the admin host", async () => {
    expect((await ask("harbour")).status).toBe(401);
    await signInAs("read_only");
    host.value = "app.fowlex.com";
    expect((await ask("harbour")).status).toBe(404);
  });
});
