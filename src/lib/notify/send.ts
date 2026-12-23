import "server-only";

import webpush from "web-push";

import { inQuietHours, minutesOf } from "./quiet";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { AccountModel } from "@/models/account";
import { PushDeviceModel } from "@/models/push-device";

/**
 * Phone notifications (Phase 12, web push): one send function for everything Fowlex taps someone on
 * the shoulder about, honouring what each person chose and their quiet hours, to every phone of
 * theirs that allowed it. Never email: email is the weekly summary's (12.4).
 */

/** What a notification is about: what each person can turn on or off. `test` is their own test. */
export const KINDS = ["log"] as const;
export type NotifyKind = (typeof KINDS)[number] | "test";

export type Message = {
  kind: NotifyKind;
  title: string;
  body: string;
  /** The page it opens, in the app ("/log"). */
  url: string;
  /** Notifications with the same tag replace each other on the phone (one reminder, not a pile). */
  tag?: string;
};

export type Outcome = { sent: number; skipped?: "not-configured" | "off" | "quiet" | "no-device" };

/** The server's keys: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (a mailto: or https: URL). */
export function pushKeys() {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? "";
  const subject = process.env.VAPID_SUBJECT ?? "mailto:support@fowlex.com";
  return publicKey && privateKey ? { publicKey, privateKey, subject } : null;
}

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
type Sender = (subscription: Subscription, payload: string) => Promise<unknown>;

/** web-push, with the server's keys; a notification waits up to 12 hours for a phone that's off. */
const webPush: Sender = (subscription, payload) => {
  const keys = pushKeys()!;
  return webpush.sendNotification(subscription, payload, {
    vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
    TTL: 60 * 60 * 12,
  });
};
let sender: Sender = webPush;
/** For tests: send through something else (null puts web-push back). */
export function setPushSender(next: Sender | null) {
  sender = next ?? webPush;
}

/** The status a push service answers with when the subscription is gone for good. */
const gone = (e: unknown) => {
  const status = (e as { statusCode?: number })?.statusCode;
  return status === 404 || status === 410;
};

/**
 * Sends `message` to `accountId`'s phones. `timeZone` is the business's (quiet hours are read in it).
 * A test notification ignores the choices and quiet hours: the person asked for it.
 */
export async function notify(
  accountId: string,
  message: Message,
  { timeZone = "Africa/Lagos", now = new Date() }: { timeZone?: string; now?: Date } = {},
): Promise<Outcome> {
  if (!pushKeys()) return { sent: 0, skipped: "not-configured" };
  await connectDb();
  if (message.kind !== "test") {
    const account = await AccountModel.findById(accountId, { notify: 1 }).lean();
    const choice = account?.notify;
    if (!account || choice?.[message.kind] === false) return { sent: 0, skipped: "off" };
    if (inQuietHours(now, timeZone, choice?.quietFrom ?? "21:00", choice?.quietTo ?? "06:00"))
      return { sent: 0, skipped: "quiet" };
  }
  const devices = await PushDeviceModel.find({ accountId }).lean();
  if (!devices.length) return { sent: 0, skipped: "no-device" };
  const payload = JSON.stringify({
    title: message.title,
    body: message.body,
    url: message.url,
    tag: message.tag ?? message.kind,
  });
  let sent = 0;
  for (const d of devices) {
    try {
      if (!d.keys) continue;
      await sender({ endpoint: d.endpoint, keys: { p256dh: d.keys.p256dh, auth: d.keys.auth } }, payload);
      sent++;
      await PushDeviceModel.updateOne({ _id: d._id }, { $set: { lastSentAt: now } });
    } catch (e) {
      if (gone(e)) await PushDeviceModel.deleteOne({ _id: d._id });
      else console.error("[notify] send failed", (e as Error)?.message);
    }
  }
  return { sent };
}

/** Whether a person gets the Monday email: their choice, else owners yes and everyone else no. */
export const wantsWeekly = (choice: boolean | null | undefined, role: string) => choice ?? role === "owner";

/** A person's choices as My account shows them (the Monday email's default follows their `role`). */
export async function choicesOf(accountId: string, role = "owner") {
  await connectDb();
  const account = await AccountModel.findById(accountId, { notify: 1 }).lean();
  const devices = await PushDeviceModel.countDocuments({ accountId });
  return {
    log: account?.notify?.log !== false,
    quietFrom: account?.notify?.quietFrom ?? "21:00",
    quietTo: account?.notify?.quietTo ?? "06:00",
    weekly: wantsWeekly(account?.notify?.weekly, role),
    devices,
    publicKey: pushKeys()?.publicKey ?? null,
  };
}

/** Changes what they want: any of `log`, `weekly`, `quietFrom`, `quietTo`. */
export async function setChoices(accountId: string, input: Record<string, unknown>, role = "owner") {
  const set: Record<string, unknown> = {};
  if (typeof input.log === "boolean") set["notify.log"] = input.log;
  if (typeof input.weekly === "boolean") set["notify.weekly"] = input.weekly;
  for (const key of ["quietFrom", "quietTo"] as const) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== "string" || minutesOf(input[key]) === null)
      throw new HttpError(400, "invalid", "Choose a time like 21:00.", key);
    set[`notify.${key}`] = input[key];
  }
  await connectDb();
  if (Object.keys(set).length) await AccountModel.updateOne({ _id: accountId }, { $set: set });
  return choicesOf(accountId, role);
}

/** Keeps a phone's subscription for the person (moving it to them if someone else had it). */
export async function saveDevice(accountId: string, subscription: unknown, userAgent: string) {
  const s = subscription as Partial<Subscription> | null;
  if (!s || typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth)
    throw new HttpError(
      400,
      "invalid",
      "That phone's notification details didn't come through. Try again.",
      "subscription",
    );
  await connectDb();
  await PushDeviceModel.updateOne(
    { endpoint: s.endpoint },
    {
      $set: { accountId, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, userAgent: userAgent.slice(0, 200) },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );
}

/** Forgets one phone of theirs (they turned notifications off on it). */
export async function removeDevice(accountId: string, endpoint: unknown) {
  if (typeof endpoint !== "string") return;
  await connectDb();
  await PushDeviceModel.deleteOne({ accountId, endpoint });
}
