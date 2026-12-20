import "server-only";

import { Types } from "mongoose";

import { SESSION_DAYS } from "./jwt";
import { connectDb } from "@/lib/db";
import { AccountModel } from "@/models/account";
import { type DeviceSession, DeviceSessionModel } from "@/models/device-session";

/**
 * Signed-in devices: each session cookie names one (`sid`), so a person can see where they're
 * signed in and sign any device out. "Last used" moves on at most every five minutes.
 */
export const SEEN_EVERY_MINUTES = 5;

export type SignInMethod = "password" | "two-step" | "passkey";

/** A new signed-in device for a membership. */
export async function openDevice(
  { accountId, userId }: { accountId: Types.ObjectId | string; userId: Types.ObjectId | string },
  { userAgent = "", method = "password" as SignInMethod, now = new Date() } = {},
) {
  await connectDb();
  const made = await DeviceSessionModel.create({
    accountId,
    userId,
    userAgent: userAgent.slice(0, 300),
    method,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_DAYS * 86_400_000),
  });
  return String(made._id);
}

/**
 * Whether the device a session names is still signed in (for its account), moving "last used" on.
 * A session from before devices were kept names none, and holds as it did.
 */
export async function deviceOpen(sessionId: string | undefined, accountId: string, now = new Date()) {
  if (!sessionId) return true;
  if (!Types.ObjectId.isValid(sessionId)) return false;
  await connectDb();
  const device = await DeviceSessionModel.findOne(
    { _id: sessionId, accountId, endedAt: null, expiresAt: { $gt: now } },
    { lastSeenAt: 1 },
  ).lean();
  if (!device) return false;
  if (now.getTime() - device.lastSeenAt.getTime() > SEEN_EVERY_MINUTES * 60_000)
    await DeviceSessionModel.updateOne({ _id: device._id }, { lastSeenAt: now });
  return true;
}

/** Signs one device out. False if it isn't the account's, or is signed out already. */
export async function endDevice(accountId: string, sessionId: string, now = new Date()) {
  if (!Types.ObjectId.isValid(sessionId)) return false;
  await connectDb();
  const done = await DeviceSessionModel.updateOne({ _id: sessionId, accountId, endedAt: null }, { endedAt: now });
  return done.modifiedCount === 1;
}

/**
 * Signs out every device but this one: each is ended, and the account's session version moves on
 * so sessions from before devices were kept end too. Says the new version, for this device's
 * fresh session.
 */
export async function endOtherDevices(accountId: string, keep: string | undefined, now = new Date()) {
  await connectDb();
  await DeviceSessionModel.updateMany(
    { accountId, endedAt: null, ...(keep && Types.ObjectId.isValid(keep) && { _id: { $ne: keep } }) },
    { endedAt: now },
  );
  const account = await AccountModel.findByIdAndUpdate(
    accountId,
    { $inc: { sessionVersion: 1 } },
    { returnDocument: "after", projection: { sessionVersion: 1 } },
  ).lean();
  return account!.sessionVersion;
}

/** "Chrome on Mac", "Safari on iPhone": a device as people know it, from its user agent. */
export function deviceName(userAgent: string) {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS/.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  const system = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}

export type DeviceView = {
  id: string;
  name: string;
  method: SignInMethod;
  signedInAt: string;
  lastSeenAt: string;
  current: boolean;
};

/** The account's signed-in devices, most recently used first, this one marked. */
export async function devicesOf(
  accountId: string,
  current: string | undefined,
  now = new Date(),
): Promise<DeviceView[]> {
  await connectDb();
  const devices = await DeviceSessionModel.find({ accountId, endedAt: null, expiresAt: { $gt: now } })
    .sort({ lastSeenAt: -1 })
    .lean<DeviceSession[]>();
  return devices.map((d) => ({
    id: String(d._id),
    name: deviceName(d.userAgent),
    method: d.method as SignInMethod,
    signedInAt: d.createdAt.toISOString(),
    lastSeenAt: d.lastSeenAt.toISOString(),
    current: String(d._id) === current,
  }));
}
