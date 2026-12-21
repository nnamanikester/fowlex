import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as exportAll } from "./export/route";
import { GET as download } from "./export/[id]/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createPlan } from "@/lib/plans/service";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));
// A big business: every export goes to the background.
const mode = vi.hoisted(() => ({ big: false, later: [] as (() => Promise<unknown>)[] }));
vi.mock("@/lib/exports/service", async (load) => {
  const actual = await load<typeof import("@/lib/exports/service")>();
  return {
    ...actual,
    requestExport: (user: CurrentUser, now?: Date) =>
      actual.requestExport(user, now, mode.big ? { inlineDocuments: -1 } : {}),
  };
});
vi.mock("next/server", async (load) => ({
  ...(await load<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => mode.later.push(fn),
}));

setupTestDb();

let ada: CurrentUser;
beforeEach(async () => {
  ada = actor({ email: "ada@f.com" });
  session.user = ada;
  mode.big = false;
  mode.later = [];
  await seatActors();
});
const get = (path: string) => new Request(`https://app.fowlex.com${path}`);

describe("GET /api/settings/export", () => {
  it("gives an owner the zip", async () => {
    const res = await exportAll();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    expect(res.headers.get("Content-Disposition")).toMatch(/attachment; filename=".+ export \d{4}-\d{2}-\d{2}\.zip"/);
    expect(Object.keys(unzipSync(new Uint8Array(await res.arrayBuffer())))).toContain("README.txt");
  });

  it("works while the business only reads", async () => {
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    await SubscriptionModel.create({ businessId: ada.businessId, planId: plan.id, status: "read_only" });
    expect((await exportAll()).status).toBe(200);
  });

  it("isn't for other roles", async () => {
    session.user = actor({ farmId: ada.farmId, role: "manager" });
    expect((await exportAll()).status).toBe(403);
    session.user = actor({ farmId: ada.farmId, role: "finance" });
    expect((await exportAll()).status).toBe(403);
  });

  it("queues a big one, builds it after answering, and serves it from the emailed link", async () => {
    mode.big = true;
    const res = await exportAll();
    expect(res.status).toBe(202);
    const { id, email, queued } = await res.json();
    expect({ email, queued }).toEqual({ email: "ada@f.com", queued: true });
    const ctx = { params: Promise.resolve({ id }) };
    expect((await download(get(`/api/settings/export/${id}`), ctx)).status).toBe(409);
    expect(mode.later).toHaveLength(1);
    await mode.later[0]();
    const file = await download(get(`/api/settings/export/${id}`), ctx);
    expect(file.status).toBe(200);
    expect(Object.keys(unzipSync(new Uint8Array(await file.arrayBuffer())))).toContain("business.csv");
    expect((await download(get("/x"), { params: Promise.resolve({ id: "nope" }) })).status).toBe(404);
  });
});
