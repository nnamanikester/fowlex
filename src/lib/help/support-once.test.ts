import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendSupportRequest } from "./support";
import { POST as contact } from "@/app/api/help/support/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { BusinessModel } from "@/models/business";
import { RateLimitModel } from "@/models/rate-limit";
import { SupportRequestModel } from "@/models/support-request";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

/*
 * A message to Fowlex written with no signal waits on the phone and may arrive twice (the answer to
 * the first was lost): it lands once, and only the first copy counts against the hourly limit.
 */
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

async function ada() {
  const who = actor({ name: "Ada Obi", email: "ada@farm.ng" });
  await seatActors();
  await seatMember(who);
  await BusinessModel.updateOne({ _id: who.businessId }, { $set: { name: "Fowlex Farms" } });
  return who;
}
const MESSAGE = { topic: "problem", message: "The store count shows the wrong bags.", page: "/inventory" };
const post = (body: unknown) =>
  new Request("https://app.fowlex.com/api/help/support", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.7" },
    body: JSON.stringify(body),
  });

describe("a message sent from a phone's outbox", () => {
  it("lands once however often it arrives, the same thread each time", async () => {
    const who = await ada();
    const first = await sendSupportRequest(who, { ...MESSAGE, requestId: "msg-0001-abcd" });
    const again = await sendSupportRequest(who, { ...MESSAGE, requestId: "msg-0001-abcd" });
    expect(again.number).toBe(first.number);
    expect(await SupportRequestModel.countDocuments({ businessId: who.businessId })).toBe(1);
    // Two at once: still one.
    const [a, b] = await Promise.all([
      sendSupportRequest(who, { ...MESSAGE, requestId: "msg-0002-abcd" }),
      sendSupportRequest(who, { ...MESSAGE, requestId: "msg-0002-abcd" }),
    ]);
    expect(a.number).toBe(b.number);
    expect(await SupportRequestModel.countDocuments({ businessId: who.businessId })).toBe(2);
  });

  it("counts against the hourly limit when it arrives, once", async () => {
    session.user = await ada();
    const first = await contact(post({ ...MESSAGE, requestId: "msg-0003-abcd" }));
    expect(first.status).toBe(201);
    const tries = await RateLimitModel.find().lean();
    const again = await contact(post({ ...MESSAGE, requestId: "msg-0003-abcd" }));
    expect(again.status).toBe(200);
    expect((await again.json()).thread.number).toBe((await first.json()).thread.number);
    expect(await RateLimitModel.find().lean()).toEqual(tries);
  });
});
