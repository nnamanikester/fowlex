import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as setup } from "./setup/[step]/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { makeBusiness, saveSignup, signUp } from "@/lib/onboarding/signup";
import { outbox } from "@/lib/email";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
  outbox().length = 0;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const call = (step: string, body: unknown = {}) =>
  setup(new Request(`https://app.fowlex.com/api/setup/${step}`, { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ step }),
  });

async function owner(): Promise<CurrentUser> {
  const account = await signUp(
    { name: "Ada Obi", phone: "08031234567", email: "ada@gmail.com", password: "sunrise-poultry-1", terms: true },
    { origin: "https://app.fowlex.com" },
  );
  await saveSignup(String(account._id), { businessName: "Sunrise Poultry", keeps: ["broilers"] });
  const { member } = await makeBusiness(String(account._id));
  return {
    id: String(member._id),
    accountId: String(account._id),
    businessId: String(member.businessId),
    farmId: String(member._id),
    noFarm: true,
    access: { allFarms: true, farmIds: [] },
    name: "Ada Obi",
    email: "ada@gmail.com",
    role: "owner",
  };
}

describe("POST /api/setup/[step]", () => {
  it("saves each screen for the owner and answers where things stand", async () => {
    session.user = await owner();
    const made = await call("farm", { name: "Ikorodu farm", next: "farm-state" });
    expect(made.status).toBe(200);
    expect(await made.json()).toMatchObject({ view: { step: "farm-state", farm: { name: "Ikorodu farm" } } });
  });

  it("is the owner's alone, and needs someone signed in", async () => {
    expect((await call("farm", { name: "X" })).status).toBe(401);
    session.user = { ...(await owner()), role: "manager" };
    expect((await call("farm", { name: "X" })).status).toBe(403);
  });
});
