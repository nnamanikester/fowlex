import "server-only";

import { Types } from "mongoose";

import { ADMIN_MAX_HOURS, ADMIN_REMEMBER_DAYS } from "./session";
import { deviceName, type DeviceView, SEEN_EVERY_MINUTES, type SignInMethod } from "@/lib/auth/devices";
import { connectDb } from "@/lib/db";
import { type DeviceSession, DeviceSessionModel } from "@/models/device-session";
import { PlatformUserModel } from "@/models/platform-user";

/**
 * The console's signed-in devices, like the app's (src/lib/auth/devices.ts): each admin session
 * names one (`sid`); My account lists them and signs one out, or every other one.
 */
export async function openAdminDevice(
  adminId: string,
  { userAgent = "", method = "password" as SignInMethod, remember = false, now = new Date() } = {},
) {
  await connectDb();
  const hours = remember ? ADMIN_REMEMBER_DAYS * 24 : ADMIN_MAX_HOURS;
  const made = await DeviceSessionModel.create({
    adminId,
    userAgent: userAgent.slice(0, 300),
    method,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + hours * 3_600_000),
  });
  return String(made._id);
}

/** Whether the device an admin session names is still signed in, moving "last used" on. */
export async function adminDeviceOpen(sessionId: string | undefined, adminId: string, now = new Date()) {
  if (!sessionId) return true;
  if (!Types.ObjectId.isValid(sessionId)) return false;
  await connectDb();
  const device = await DeviceSessionModel.findOne(
    { _id: sessionId, adminId, endedAt: null, expiresAt: { $gt: now } },
    { lastSeenAt: 1 },
  ).lean();
  if (!device) return false;
  if (now.getTime() - device.lastSeenAt.getTime() > SEEN_EVERY_MINUTES * 60_000)
    await DeviceSessionModel.updateOne({ _id: device._id }, { lastSeenAt: now });
  return true;
}

export async function endAdminDevice(adminId: string, sessionId: string, now = new Date()) {
  if (!Types.ObjectId.isValid(sessionId)) return false;
  await connectDb();
  const done = await DeviceSessionModel.updateOne({ _id: sessionId, adminId, endedAt: null }, { endedAt: now });
  return done.modifiedCount === 1;
}

/** Every other device signed out, and older sessions too (the version moves on). The new version. */
export async function endOtherAdminDevices(adminId: string, keep: string | undefined, now = new Date()) {
  await connectDb();
  await DeviceSessionModel.updateMany(
    { adminId, endedAt: null, ...(keep && Types.ObjectId.isValid(keep) && { _id: { $ne: keep } }) },
    { endedAt: now },
  );
  const user = await PlatformUserModel.findByIdAndUpdate(
    adminId,
    { $inc: { sessionVersion: 1 } },
    { returnDocument: "after", projection: { sessionVersion: 1 } },
  ).lean();
  return user!.sessionVersion;
}

export async function adminDevicesOf(
  adminId: string,
  current: string | undefined,
  now = new Date(),
): Promise<DeviceView[]> {
  await connectDb();
  const devices = await DeviceSessionModel.find({ adminId, endedAt: null, expiresAt: { $gt: now } })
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
