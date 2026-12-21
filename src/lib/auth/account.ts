import "server-only";

import { createHash, randomInt } from "node:crypto";

import { Types } from "mongoose";

import { endOtherDevices } from "./devices";
import { HttpError } from "./guard";
import { hashPassword, verifyPassword } from "./hash";
import { PASSWORD_MAX, PASSWORD_MIN } from "./password";
import { logAccountEvent, normaliseEmail } from "./service";
import { hashToken, newToken } from "./tokens";
import { connectDb, withTransaction } from "@/lib/db";
import { sendFowlexTemplate } from "@/lib/emails/send";
import { emailChangeCode, emailChangeNotice, passwordChanged } from "@/lib/emails/templates";
import { isEmail } from "@/lib/onboarding/rules";
import { phoneOf } from "@/lib/regions";
import { isWhatItSays } from "@/lib/security/sniff";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AccountModel, emailConfirmed } from "@/models/account";
import { EmailConfirmationModel } from "@/models/email-confirmation";
import { UserModel } from "@/models/user";

/**
 * A person's own account (My account): their name, phone and photo, their email (moved only once a
 * code sent to the new address is entered, the old address told), and their password (the current
 * one first; every other device is signed out and they're emailed). The sign-in methods are 8.1's
 * (src/lib/auth/two-step.ts).
 */
export const PHOTO_MAX_BYTES = 200 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const EMAIL_CHANGE_MINUTES = 30;
export const EMAIL_CHANGE_TRIES = 5;

const oid = (id: string) => new Types.ObjectId(id);
const resetLink = (origin: string) => `${origin}/auth/forgot-password`;

async function accountOrNotFound(accountId: string, fields?: string) {
  await connectDb();
  const query = AccountModel.findById(accountId);
  const account = await (fields ? query.select(fields) : query);
  if (!account) throw new HttpError(404, "not_found", "Sign in again.");
  return account;
}

/** What My account shows. */
export async function profileOf(accountId: string) {
  const account = await accountOrNotFound(accountId);
  const pending = await EmailConfirmationModel.findOne({
    accountId,
    email: { $ne: account.email },
    usedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .lean();
  return {
    name: account.name,
    email: account.email,
    phone: account.phone ?? "",
    photoAt: account.photoAt ? account.photoAt.toISOString() : null,
    pendingEmail: pending?.email ?? null,
  };
}
export type Profile = Awaited<ReturnType<typeof profileOf>>;

/** Name and phone. The name is copied onto each membership (the Account model keeps it in step). */
export async function updateProfile(accountId: string, input: { name?: unknown; phone?: unknown }) {
  const account = await accountOrNotFound(accountId);
  if (input.name !== undefined) {
    const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 2 || name.length > 80) throw new HttpError(400, "invalid", "Enter your name.", "name");
    account.name = name;
  }
  if (input.phone !== undefined) {
    const raw = typeof input.phone === "string" ? input.phone.trim() : "";
    const phone = raw ? phoneOf(raw) : "";
    if (phone === null)
      throw new HttpError(400, "invalid", "Enter a Nigerian phone number, like 0803 123 4567.", "phone");
    account.phone = phone;
  }
  await account.save();
  return profileOf(accountId);
}

/** A new photo (already shrunk in the browser), or none. */
export async function setPhoto(accountId: string, file: unknown, now = new Date()) {
  if (!(file instanceof Blob)) throw new HttpError(400, "invalid", "Choose a photo.", "photo");
  if (!PHOTO_TYPES.includes(file.type)) throw new HttpError(400, "invalid", "Use a JPEG, PNG or WebP photo.", "photo");
  if (file.size > PHOTO_MAX_BYTES)
    throw new HttpError(413, "too_big", "That photo is too big. Try a smaller one.", "photo");
  const bytes = Buffer.from(await file.arrayBuffer());
  // The bytes must be the image the type says, so a photo can never be served back as a page.
  if (!isWhatItSays(bytes, file.type)) throw new HttpError(400, "invalid", "That isn't a photo. Try another.", "photo");
  await connectDb();
  await AccountModel.updateOne({ _id: accountId }, { photo: bytes, photoType: file.type, photoAt: now });
}

export async function removePhoto(accountId: string) {
  await connectDb();
  await AccountModel.updateOne({ _id: accountId }, { photo: null, photoType: null, photoAt: null });
}

export async function photoOf(accountId: string) {
  await connectDb();
  const account = await AccountModel.findById(accountId, { photoType: 1 }).select("+photo").lean();
  if (!account?.photo || !account.photoType) return null;
  const stored = account.photo as unknown as { buffer?: Uint8Array } | Uint8Array;
  const bytes = stored instanceof Uint8Array ? stored : (stored.buffer ?? new Uint8Array());
  return { bytes: Buffer.from(bytes), type: account.photoType };
}

/**
 * Changes the password: the current one first, then the new one by sign-up's rules. Every other
 * device, in every business, is signed out (the session version moves on); the caller re-signs
 * this one with the version answered. The person is emailed, so a change they didn't make is seen.
 */
export async function changePassword(
  accountId: string,
  { current, next }: { current?: unknown; next?: unknown },
  { keep, origin }: { keep?: string; origin: string },
) {
  const account = await accountOrNotFound(accountId, "+passwordHash");
  if (typeof current !== "string" || !(await verifyPassword(current, account.passwordHash)))
    throw new HttpError(401, "wrong_password", "That isn't your current password.", "current");
  if (typeof next !== "string" || next.length < PASSWORD_MIN || next.length > PASSWORD_MAX)
    throw new HttpError(400, "weak_password", `Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`, "next");
  if (await verifyPassword(next, account.passwordHash))
    throw new HttpError(400, "same_password", "That's your password now. Choose a new one.", "next");
  await AccountModel.updateOne(
    { _id: accountId },
    { passwordHash: await hashPassword(next), failedLogins: 0, lockedUntil: null },
  );
  const sessionVersion = await endOtherDevices(accountId, keep);
  await logAccountEvent("password_changed", oid(accountId));
  await sendFowlexTemplate(account.email, passwordChanged({ name: account.name, link: resetLink(origin) }), { origin });
  return { sessionVersion };
}

const codeHash = (accountId: string, email: string, code: string) =>
  createHash("sha256").update(`email-change:${accountId}:${email}:${code}`).digest("hex");

/**
 * Starts moving the account to a new email: a code to the new address (earlier ones stop working)
 * and a word to the old one. Nothing changes until the code is entered.
 */
export async function requestEmailChange(accountId: string, input: unknown, origin: string, now = new Date()) {
  const email = normaliseEmail(typeof input === "string" ? input : "");
  if (!isEmail(email)) throw new HttpError(400, "invalid", "Enter the new email, like ada@gmail.com.", "email");
  const account = await accountOrNotFound(accountId);
  if (email === account.email) throw new HttpError(400, "same_email", "That's your email now.", "email");
  // Someone still to confirm the email they signed up with fixes it there (a typo), not here.
  if (!emailConfirmed(account))
    throw new HttpError(409, "email_unconfirmed", "Confirm the email you signed up with first.", "email");
  if (await AccountModel.exists({ email }))
    throw new HttpError(409, "email_taken", "There's already a Fowlex account with this email.", "email");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await EmailConfirmationModel.updateMany({ accountId, usedAt: null }, { $set: { usedAt: now } });
  await EmailConfirmationModel.create({
    accountId,
    email,
    codeHash: codeHash(accountId, email, code),
    // Never sent: a code alone moves an email (a link could be opened by a mail scanner).
    tokenHash: hashToken(newToken()),
    expiresAt: new Date(now.getTime() + EMAIL_CHANGE_MINUTES * 60_000),
    createdAt: now,
  });
  await sendFowlexTemplate(email, emailChangeCode({ name: account.name, code, minutes: EMAIL_CHANGE_MINUTES }), {
    origin,
  });
  await sendFowlexTemplate(
    account.email,
    emailChangeNotice({ name: account.name, newEmail: email, done: false, link: resetLink(origin) }),
    { origin },
  );
  return { sentTo: email, minutes: EMAIL_CHANGE_MINUTES };
}

const wrongCode = (message = "That code isn't right. Check the email and try again.") =>
  new HttpError(400, "wrong_code", message, "code");

/**
 * Finishes the move with the code sent to the new address: the account and every membership take
 * it, it counts as confirmed, and the old address is told. Five wrong codes spend it.
 */
export async function confirmEmailChange(accountId: string, input: unknown, origin: string, now = new Date()) {
  const account = await accountOrNotFound(accountId);
  const code = typeof input === "string" ? input.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) throw wrongCode("Enter the 6 numbers from the email.");
  const live = await EmailConfirmationModel.findOne({
    accountId,
    email: { $ne: account.email },
    usedAt: null,
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });
  if (!live) throw wrongCode("That code has run out. Ask for a new one.");
  if (live.codeHash !== codeHash(accountId, live.email, code)) {
    const tries = live.tries + 1;
    await EmailConfirmationModel.updateOne(
      { _id: live._id },
      { $set: { tries, ...(tries >= EMAIL_CHANGE_TRIES && { usedAt: now }) } },
    );
    throw wrongCode(tries >= EMAIL_CHANGE_TRIES ? "Too many wrong codes. Ask for a new one." : undefined);
  }
  const old = account.email;
  const email = live.email;
  await withTransaction(async (session) => {
    const spent = await EmailConfirmationModel.updateOne(
      { _id: live._id, usedAt: null },
      { $set: { usedAt: now } },
      { session },
    );
    if (!spent.modifiedCount) throw wrongCode("That code was just used.");
    if (await AccountModel.exists({ email, _id: { $ne: account._id } }).session(session))
      throw new HttpError(409, "email_taken", "There's already a Fowlex account with this email.", "email");
    await AccountModel.updateOne({ _id: account._id }, { $set: { email, emailConfirmedAt: now } }, { session });
    await UserModel.updateMany({ accountId: account._id }, { $set: { email } }, { session, ...ALL_BUSINESSES });
  });
  await logAccountEvent("email_changed", account._id);
  await sendFowlexTemplate(
    old,
    emailChangeNotice({ name: account.name, newEmail: email, done: true, link: resetLink(origin) }),
    { origin },
  );
  return { email };
}

/**
 * A person's photo, by their membership in `businessId` (their team sees it in lists, the console
 * on the business's People). Null when they're not in that business, or have no photo.
 */
export async function memberPhoto(businessId: string, membershipId: string) {
  if (!Types.ObjectId.isValid(membershipId) || !Types.ObjectId.isValid(businessId)) return null;
  await connectDb();
  const member = await UserModel.findOne({ _id: membershipId, businessId }, { accountId: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  return member ? photoOf(String(member.accountId)) : null;
}

/** A photo as an image answer: private, kept a day (its address changes when it does). */
export const photoResponse = (photo: { bytes: Buffer; type: string }) =>
  new Response(new Uint8Array(photo.bytes), {
    headers: { "Content-Type": photo.type, "Cache-Control": "private, max-age=86400" },
  });
