import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE, GET } from "./setup/checklist/route";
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

const call = (method: "GET" | "DELETE") =>
  (method === "GET" ? GET : DELETE)(new Request("https://app.fowlex.com/api/setup/checklist", { method }));

describe("/api/setup/checklist", () => {
  it("has nothing for a business that didn't sign up, and closes for an owner", async () => {
    session.user = actor();
    await seatActors();
    const got = await call("GET");
    expect(got.status).toBe(200);
    expect(await got.json()).toBeNull();
    expect((await call("DELETE")).status).toBe(204);
  });

  it("is for owners", async () => {
    session.user = actor({ role: "manager" });
    await seatActors();
    expect((await call("GET")).status).toBe(403);
    expect((await call("DELETE")).status).toBe(403);
  });
});
