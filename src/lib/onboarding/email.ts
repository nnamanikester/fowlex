import "server-only";

import { createHash, randomInt } from "node:crypto";

import type { Types } from "mongoose";

import { isEmail } from "./rules";
import { logEvent } from "@/lib/audit/events";
import { HttpError } from "@/lib/auth/guard";
import { normaliseEmail } from "@/lib/auth/service";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { connectDb, withTransaction } from "@/lib/db";
import { sendFowlexTemplate } from "@/lib/emails/send";
import { confirmEmail } from "@/lib/emails/templates";
import { ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { AccountModel, emailConfirmed } from "@/models/account";
import { EmailConfirmationModel } from "@/models/email-confirmation";
import { UserModel } from "@/models/user";

/**
 * Confirming the email someone signed up with: one email carries a six-digit code to type and a
 * link that does the same. Until it's confirmed, nothing that moves money (online payments,
 * withdrawals) or brings others in (invites) is open to them; everything else is.
 */
export const CONFIRM_MINUTES = 30;
export const CONFIRM_TRIES = 5;
/** Between two emails, so a double tap or an impatient resend sends one. */
export const RESEND_SECONDS = 30;
export const SENDS_PER_HOUR = 5;

const codeHash = (accountId: unknown, code: string) =>
  createHash("sha256")
    .update(`email:${String(accountId)}:${code}`)
    .digest("hex");

type Person = { _id: Types.ObjectId; name: string; email: string; emailConfirmedAt?: Date | null };

/**
 * Emails a new code and link to the account's address (earlier ones stop working). At most one
 * every 30 seconds and five an hour; nothing is sent once it's confirmed.
 */
export async function sendConfirmation(
  account: Person,
  origin: string,
  now = new Date(),
  { newAddress = false }: { newAddress?: boolean } = {},
) {
  await connectDb();
  if (emailConfirmed(account)) return { sentTo: account.email, minutes: CONFIRM_MINUTES, confirmed: true };
  const lastHour = await EmailConfirmationModel.find(
    { accountId: account._id, createdAt: { $gt: new Date(now.getTime() - 3_600_000) } },
    { createdAt: 1 },
  )
    .sort({ createdAt: -1 })
    .lean<{ createdAt: Date }[]>();
  if (lastHour.length >= SENDS_PER_HOUR)
    throw new HttpError(429, "too_many_codes", "That's a lot of codes. Wait an hour, then ask again.");
  if (!newAddress && lastHour[0] && now.getTime() - lastHour[0].createdAt.getTime() < RESEND_SECONDS * 1000)
    throw new HttpError(429, "too_soon", "A code is on its way. Wait half a minute before asking again.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const token = newToken();
  await EmailConfirmationModel.updateMany({ accountId: account._id, usedAt: null }, { $set: { usedAt: now } });
  await EmailConfirmationModel.create({
    accountId: account._id,
    email: account.email,
    codeHash: codeHash(account._id, code),
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + CONFIRM_MINUTES * 60_000),
    createdAt: now,
  });
  await sendFowlexTemplate(
    account.email,
    confirmEmail({
      name: account.name,
      code,
      link: `${origin}/auth/confirm-email?token=${token}`,
      minutes: CONFIRM_MINUTES,
    }),
    { origin },
  );
  return { sentTo: account.email, minutes: CONFIRM_MINUTES, confirmed: false };
}

/** Marks the email confirmed (once), and logs it in each business the account is in. */
async function confirmed(confirmationId: unknown, accountId: unknown, email: string, now: Date) {
  const done = await withTransaction(async (session) => {
    const spent = await EmailConfirmationModel.updateOne(
      { _id: confirmationId, usedAt: null },
      { $set: { usedAt: now } },
      { session },
    );
    if (!spent.modifiedCount) return false;
    // Only the address it was sent to: changing the email since leaves this one behind.
    const account = await AccountModel.updateOne(
      { _id: accountId, email },
      { $set: { emailConfirmedAt: now } },
      { session },
    );
    return account.modifiedCount > 0;
  });
  if (!done) return false;
  const members = await UserModel.find({ accountId: String(accountId) }, { businessId: 1, name: 1, email: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  for (const m of members) await inBusiness(m.businessId, () => logEvent("email_confirmed", m));
  return true;
}

const wrongCode = (message = "That code isn't right. Check the email and try again.") =>
  new HttpError(400, "wrong_code", message, "code");

/** Confirms the account's email with the code from the email: five wrong tries spend it. */
export async function confirmByCode(accountId: string, input: unknown, now = new Date()) {
  await connectDb();
  const account = await AccountModel.findById(accountId, { email: 1, emailConfirmedAt: 1 }).lean();
  if (!account) throw new HttpError(404, "not_found", "Sign up first.");
  if (emailConfirmed(account)) return { confirmed: true };
  const code = typeof input === "string" ? input.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) throw wrongCode("Enter the 6 numbers from the email.");
  const live = await EmailConfirmationModel.findOne({
    accountId,
    email: account.email,
    usedAt: null,
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });
  if (!live) throw wrongCode("That code has run out. Send a new one.");
  if (live.codeHash !== codeHash(accountId, code)) {
    const tries = live.tries + 1;
    await EmailConfirmationModel.updateOne(
      { _id: live._id },
      { $set: { tries, ...(tries >= CONFIRM_TRIES && { usedAt: now }) } },
    );
    throw wrongCode(tries >= CONFIRM_TRIES ? "Too many wrong codes. Send a new one." : undefined);
  }
  if (!(await confirmed(live._id, accountId, account.email, now))) throw wrongCode("That code was just used.");
  return { confirmed: true };
}

/** Confirms an email from the link in it. Answers the account it confirmed, or null for a dead link. */
export async function confirmByLink(token: unknown, now = new Date()) {
  if (typeof token !== "string" || !token) return null;
  await connectDb();
  const live = await EmailConfirmationModel.findOne({
    tokenHash: hashToken(token),
    usedAt: null,
    expiresAt: { $gt: now },
  }).lean();
  if (!live) return null;
  return (await confirmed(live._id, live.accountId, live.email, now)) ? String(live.accountId) : null;
}

/**
 * Changes the email someone signed up with, while it isn't confirmed (a typo): the account and
 * its memberships take the new address, and a code goes to it.
 */
export async function changeEmail(accountId: string, input: unknown, origin: string, now = new Date()) {
  const email = normaliseEmail(typeof input === "string" ? input : "");
  if (!isEmail(email)) throw new HttpError(400, "invalid", "Enter your email, like ada@gmail.com.", "email");
  await connectDb();
  const account = await AccountModel.findById(accountId);
  if (!account) throw new HttpError(404, "not_found", "Sign up first.");
  if (emailConfirmed(account))
    throw new HttpError(409, "confirmed", "Your email is confirmed. Change it from your account.", "email");
  if (email === account.email) return sendConfirmation(account, origin, now);
  if (await AccountModel.exists({ email }))
    throw new HttpError(409, "email_taken", "There's already a Fowlex account with this email.", "email");
  await withTransaction(async (session) => {
    await AccountModel.updateOne({ _id: account._id }, { $set: { email } }, { session });
    await UserModel.updateMany({ accountId: account._id }, { $set: { email } }, { session, ...ALL_BUSINESSES });
    // The old address's code no longer counts; the next one goes to the new address at once.
    await EmailConfirmationModel.updateMany(
      { accountId: account._id, usedAt: null },
      { $set: { usedAt: now } },
      { session },
    );
  });
  account.email = email;
  return sendConfirmation(account, origin, now, { newAddress: true });
}

/** Refuses what needs a confirmed email (online payments, withdrawals, invites) until it is. */
export async function requireConfirmedEmail(accountId: unknown, what = "do this") {
  await connectDb();
  const account = await AccountModel.findById(accountId, { emailConfirmedAt: 1 }).lean();
  if (account && !emailConfirmed(account))
    throw new HttpError(403, "email_unconfirmed", `Confirm your email first, then you can ${what}.`, undefined, {
      confirm: true,
    });
}
