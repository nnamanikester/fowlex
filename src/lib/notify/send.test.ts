import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { choicesOf, notify, removeDevice, saveDevice, setChoices, setPushSender } from "./send";
import { AccountModel } from "@/models/account";
import { PushDeviceModel } from "@/models/push-device";
import { setupTestDb } from "@/test/db";

setupTestDb();

const sub = (n: number) => ({ endpoint: `https://push.example.com/${n}`, keys: { p256dh: `p${n}`, auth: `a${n}` } });
const MESSAGE = { kind: "log" as const, title: "House A isn't logged yet today", body: "Log it now", url: "/log" };
// 10:00 in Lagos: not quiet.
const DAY = new Date("2026-12-22T09:00:00Z");

let sent: { endpoint: string; payload: string }[] = [];
let accountId = "";
beforeEach(async () => {
  process.env.VAPID_PUBLIC_KEY = "public-key";
  process.env.VAPID_PRIVATE_KEY = "private-key";
  sent = [];
  setPushSender(async (s, payload) => void sent.push({ endpoint: s.endpoint, payload }));
  accountId = String((await AccountModel.create({ email: "musa@farm.ng", name: "Musa" }))._id);
});
afterEach(() => {
  setPushSender(null);
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

describe("phone notifications", () => {
  it("go to every phone of theirs that allowed them, with where to open", async () => {
    await saveDevice(accountId, sub(1), "Android Chrome");
    await saveDevice(accountId, sub(2), "iPhone Safari");
    expect(await notify(accountId, MESSAGE, { now: DAY })).toEqual({ sent: 2 });
    expect(sent.map((s) => s.endpoint)).toEqual([sub(1).endpoint, sub(2).endpoint]);
    expect(JSON.parse(sent[0].payload)).toEqual({ title: MESSAGE.title, body: MESSAGE.body, url: "/log", tag: "log" });
    expect((await PushDeviceModel.findOne({ endpoint: sub(1).endpoint }))!.lastSentAt).toEqual(DAY);
  });

  it("wait for quiet hours to end, and stop when turned off; a test goes anyway", async () => {
    await saveDevice(accountId, sub(1), "Android");
    expect(await notify(accountId, MESSAGE, { now: new Date("2026-12-22T21:00:00Z") })).toEqual({
      sent: 0,
      skipped: "quiet",
    });
    await setChoices(accountId, { log: false });
    expect(await notify(accountId, MESSAGE, { now: DAY })).toEqual({ sent: 0, skipped: "off" });
    expect(await notify(accountId, { ...MESSAGE, kind: "test" }, { now: new Date("2026-12-22T22:00:00Z") })).toEqual({
      sent: 1,
    });
  });

  it("say why nothing went: no phone, or Fowlex not set up for it", async () => {
    expect(await notify(accountId, MESSAGE, { now: DAY })).toEqual({ sent: 0, skipped: "no-device" });
    delete process.env.VAPID_PRIVATE_KEY;
    expect(await notify(accountId, MESSAGE, { now: DAY })).toEqual({ sent: 0, skipped: "not-configured" });
  });

  it("forget a phone the browser has dropped, and keep going after any other failure", async () => {
    await saveDevice(accountId, sub(1), "Android");
    await saveDevice(accountId, sub(2), "Android");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setPushSender(async (s) => {
      if (s.endpoint === sub(1).endpoint) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      throw Object.assign(new Error("Busy"), { statusCode: 503 });
    });
    expect(await notify(accountId, MESSAGE, { now: DAY })).toEqual({ sent: 0 });
    expect((await PushDeviceModel.find({ accountId })).map((d) => d.endpoint)).toEqual([sub(2).endpoint]);
  });
});

describe("a person's phones and choices", () => {
  it("keep one row per subscription, moving it to whoever allowed it last, and forget it on request", async () => {
    const other = String((await AccountModel.create({ email: "ada@farm.ng", name: "Ada" }))._id);
    await saveDevice(accountId, sub(1), "Android");
    await saveDevice(other, sub(1), "Android");
    expect(await PushDeviceModel.countDocuments({ endpoint: sub(1).endpoint })).toBe(1);
    expect((await choicesOf(other)).devices).toBe(1);
    expect((await choicesOf(accountId)).devices).toBe(0);
    await removeDevice(other, sub(1).endpoint);
    await removeDevice(other, 42);
    expect(await PushDeviceModel.countDocuments()).toBe(0);
  });

  it("refuse a subscription that isn't one", async () => {
    for (const bad of [null, {}, { endpoint: "http://x", keys: { p256dh: "a", auth: "b" } }, { endpoint: "https://x" }])
      await expect(saveDevice(accountId, bad, "")).rejects.toMatchObject({ status: 400, field: "subscription" });
  });

  it("start with log reminders on and quiet from 21:00 to 06:00, and change only with real times", async () => {
    expect(await choicesOf(accountId)).toEqual({
      log: true,
      quietFrom: "21:00",
      quietTo: "06:00",
      weekly: true,
      devices: 0,
      publicKey: "public-key",
    });
    expect(await setChoices(accountId, { quietFrom: "22:30", quietTo: "05:30", ignored: 1 })).toMatchObject({
      quietFrom: "22:30",
      quietTo: "05:30",
    });
    await expect(setChoices(accountId, { quietTo: "5am" })).rejects.toMatchObject({ field: "quietTo" });
    expect(await setChoices(accountId, {})).toMatchObject({ log: true });
  });

  it("send the Monday email to owners unless they say no, and to others only when they ask", async () => {
    expect((await choicesOf(accountId, "owner")).weekly).toBe(true);
    expect((await choicesOf(accountId, "manager")).weekly).toBe(false);
    expect(await setChoices(accountId, { weekly: true }, "manager")).toMatchObject({ weekly: true });
    expect(await setChoices(accountId, { weekly: false }, "owner")).toMatchObject({ weekly: false });
  });
});
