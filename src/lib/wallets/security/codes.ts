import "server-only";

import { randomInt } from "node:crypto";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { verifyPassword } from "@/lib/auth/hash";
import { hashToken } from "@/lib/auth/tokens";
import { connectDb } from "@/lib/db";
import { verificationCode } from "@/lib/emails/templates";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { AccountModel } from "@/models/account";
import { type CodePurpose, CODE_PURPOSES, VerificationCodeModel } from "@/models/verification-code";

import { CODES_PER_HOUR, CODE_GAP_SECONDS, CODE_MINUTES, CODE_TRIES } from "./settings";

// ——— Proof: the password, the two-step code and the PIN ———

/** The person's own password, checked again before a change to how money leaves. */
export async function checkPassword(user: CurrentUser, password: unknown) {
  await connectDb();
  const account = await AccountModel.findById(user.accountId).select("+passwordHash");
  if (typeof password !== "string" || !password || !(await verifyPassword(password, account?.passwordHash)))
    throw new HttpError(400, "wrong_password", "That isn't your password.", "password");
}

const codeHash = (userId: string, purpose: string, code: string) => hashToken(`${userId}:${purpose}:${code}`);

const purposeOf = (purpose: unknown): CodePurpose => {
  if (!CODE_PURPOSES.includes(purpose as CodePurpose))
    throw new HttpError(400, "invalid", "That isn't something a code is for.", "purpose");
  return purpose as CodePurpose;
};

/**
 * Emails the person a new two-step code for `purpose` (earlier ones for it stop working). At most
 * one every 30 seconds and five an hour: a 429 otherwise.
 */
export async function sendCode(user: CurrentUser, purposeInput: unknown, now = new Date()) {
  const purpose = purposeOf(purposeInput);
  await connectDb();
  const lastHour = await VerificationCodeModel.find(
    { userId: user.id, createdAt: { $gt: new Date(now.getTime() - 3_600_000) } },
    { createdAt: 1 },
  )
    .sort({ createdAt: -1 })
    .lean<{ createdAt: Date }[]>();
  if (lastHour.length >= CODES_PER_HOUR)
    throw new HttpError(429, "too_many_codes", "That's a lot of codes. Wait an hour, then ask again.");
  if (lastHour[0] && now.getTime() - lastHour[0].createdAt.getTime() < CODE_GAP_SECONDS * 1000)
    throw new HttpError(429, "too_soon", "A code is on its way. Wait half a minute before asking again.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await VerificationCodeModel.updateMany({ userId: user.id, purpose, usedAt: null }, { $set: { usedAt: now } });
  await VerificationCodeModel.create({
    userId: user.id,
    purpose,
    codeHash: codeHash(user.id, purpose, code),
    expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000),
    createdAt: now,
  });
  await sendTemplate(
    user.businessId,
    user.email,
    verificationCode({ name: user.name, code, purpose, minutes: CODE_MINUTES }),
    {
      origin: appOrigin(),
    },
  );
  return { sentTo: maskEmail(user.email), minutes: CODE_MINUTES };
}

/** "a•••@farm.ng": enough to know where to look. */
export const maskEmail = (address: string) => address.replace(/^(.)[^@]*(@.*)$/, "$1•••$2");

const wrongCode = (message = "That code isn't right. Check the email and try again.") =>
  new HttpError(400, "wrong_code", message, "code");

/**
 * Checks and spends the person's two-step code for `purpose`. `usedFor` names the request: the
 * same request sent again (a double tap) passes with the code it already spent; any other is refused.
 */
export async function checkCode(
  user: CurrentUser,
  purposeInput: unknown,
  input: unknown,
  { usedFor, now = new Date() }: { usedFor?: string; now?: Date } = {},
) {
  const purpose = purposeOf(purposeInput);
  const code = typeof input === "string" ? input.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) throw wrongCode("Enter the six-digit code from the email.");
  await connectDb();
  const hash = codeHash(user.id, purpose, code);
  // The same request again (a double tap, even at the same moment) with the code it spent.
  const spentOnThis = async () =>
    !!usedFor && !!(await VerificationCodeModel.exists({ userId: user.id, purpose, usedFor, codeHash: hash }));
  if (await spentOnThis()) return;
  const live = await VerificationCodeModel.findOne({
    userId: user.id,
    purpose,
    usedAt: null,
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });
  if (!live) {
    if (await spentOnThis()) return;
    throw wrongCode("That code has run out or was used. Ask for a new one.");
  }
  if (live.codeHash !== hash) {
    const tries = live.tries + 1;
    await VerificationCodeModel.updateOne(
      { _id: live._id },
      { $set: { tries, ...(tries >= CODE_TRIES && { usedAt: now }) } },
    );
    throw wrongCode(tries >= CODE_TRIES ? "Too many wrong codes. Ask for a new one." : undefined);
  }
  const spent = await VerificationCodeModel.updateOne(
    { _id: live._id, usedAt: null },
    { $set: { usedAt: now, usedFor: usedFor ?? null } },
  );
  if (!spent.modifiedCount && !(await spentOnThis())) throw wrongCode("That code was just used. Ask for a new one.");
}

/**
 * The second step, behind one seam: today an emailed code; an authenticator app (TOTP) can be
 * offered here for business people the way the console has one, without changing its callers.
 */
export const secondStep = { send: sendCode, check: checkCode };
