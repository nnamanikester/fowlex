import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET, PATCH } from "./route";
import { DELETE as forget, POST as keep } from "./devices/route";
import { POST as test } from "./test/route";
import { setPushSender } from "@/lib/notify/send";
import { AccountModel } from "@/models/account";
import { PushDeviceModel } from "@/models/push-device";
import { actor } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const me = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/self", () => ({ requireSelf: async () => me.user }));
vi.mock("@/lib/auth/guard", async (original) => ({
  ...(await original<typeof import("@/lib/auth/guard")>()),
  requireSession: async () => me.user,
}));

setupTestDb();

const req = (method: string, body?: unknown) =>
  new Request("https://app.fowlex.com/api/account/notifications", {
    method,
    headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/131" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p", auth: "a" } };

let sent = 0;
beforeEach(async () => {
  process.env.VAPID_PUBLIC_KEY = "public-key";
  process.env.VAPID_PRIVATE_KEY = "private-key";
  sent = 0;
  setPushSender(async () => void sent++);
  const account = await AccountModel.create({ email: "musa@farm.ng", name: "Musa" });
  me.user = actor({ accountId: String(account._id) });
});
afterEach(() => {
  setPushSender(null);
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

describe("phone notifications in My account", () => {
  it("keep this phone, send it a test, change the choices, and forget the phone", async () => {
    expect(await (await GET()).json()).toMatchObject({ log: true, devices: 0, publicKey: "public-key" });
    expect((await test()).status).toBe(409);
    expect((await keep(req("POST", { subscription: SUB }))).status).toBe(204);
    expect((await PushDeviceModel.findOne())!.userAgent).toContain("Android 14");
    expect(await (await test()).json()).toEqual({ sent: 1 });
    expect(sent).toBe(1);
    const changed = await (await PATCH(req("PATCH", { log: false, quietFrom: "22:00" }))).json();
    expect(changed).toMatchObject({ log: false, quietFrom: "22:00", devices: 1 });
    expect((await PATCH(req("PATCH", { quietTo: "late" }))).status).toBe(400);
    expect((await forget(req("DELETE", { endpoint: SUB.endpoint }))).status).toBe(204);
    expect(await PushDeviceModel.countDocuments()).toBe(0);
  });

  it("say plainly when Fowlex isn't set up to send, and refuse a bad subscription", async () => {
    expect((await keep(req("POST", { subscription: { endpoint: "nope" } }))).status).toBe(400);
    delete process.env.VAPID_PRIVATE_KEY;
    const res = await test();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("not_configured");
  });

  it("limit test notifications to a few an hour", async () => {
    await keep(req("POST", { subscription: SUB }));
    for (let i = 0; i < 5; i++) expect((await test()).status).toBe(200);
    expect((await test()).status).toBe(429);
  });
});
