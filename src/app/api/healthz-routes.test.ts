import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { GET as consoleHealth } from "./admin/healthz/route";
import { GET as health } from "./healthz/route";
import { healthy } from "@/lib/observability/health";
import { setupTestDb } from "@/test/db";

vi.mock("next/server", async (original) => ({ ...(await original()), connection: async () => {} }));

setupTestDb();

describe("GET /api/healthz", () => {
  it("says the app is up when the database answers, never cached and with nothing else in it", async () => {
    for (const get of [health, consoleHealth]) {
      const response = await get();
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ ok: true });
    }
  });

  it("answers 503 when the database doesn't answer", async () => {
    vi.spyOn(mongoose.connection.db!, "admin").mockReturnValue({
      ping: () => Promise.reject(new Error("down")),
    } as never);
    const response = await health();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
  });

  it("counts a database too slow to answer as down", async () => {
    vi.spyOn(mongoose.connection.db!, "admin").mockReturnValue({ ping: () => new Promise(() => {}) } as never);
    expect(await healthy(20)).toBe(false);
  });
});
