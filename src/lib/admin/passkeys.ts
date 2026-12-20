import "server-only";

import type { RegistrationResponseJSON } from "@simplewebauthn/server";

import { logAdminEvent } from "./audit";
import type { AdminUser } from "./context";
import { HttpError } from "@/lib/auth/guard";
import { verifyPassword } from "@/lib/auth/hash";
import { connectDb } from "@/lib/db";
import {
  PasskeyError,
  passkeysOf,
  passkeyView,
  registerPasskey,
  registrationOptions,
  type RelyingParty,
  removePasskey,
  renamePasskey,
} from "@/lib/webauthn";
import { PlatformUserModel } from "@/models/platform-user";

/**
 * A member of staff's own passkeys, beside (or instead of) their authenticator app: listed, added,
 * renamed and removed from the console's Security page. The last strong way in can't be removed.
 */
const owner = (admin: AdminUser) => ({ type: "platform" as const, id: admin.id });

export async function staffSecurity(admin: AdminUser) {
  await connectDb();
  const [user, passkeys] = await Promise.all([
    PlatformUserModel.findById(admin.id, { totpEnabledAt: 1 }).select("+recoveryCodeHashes").lean(),
    passkeysOf(owner(admin)),
  ]);
  return {
    authenticator: !!user?.totpEnabledAt,
    recoveryCodesLeft: user?.recoveryCodeHashes?.length ?? 0,
    passkeys: passkeys.map(passkeyView),
  };
}

export const staffPasskeyOptions = (admin: AdminUser, rp: RelyingParty) =>
  registrationOptions(owner(admin), { email: admin.email, name: admin.name }, rp);

export async function addStaffPasskey(admin: AdminUser, response: unknown, name: unknown, rp: RelyingParty) {
  try {
    const passkey = await registerPasskey(
      owner(admin),
      response as RegistrationResponseJSON,
      typeof name === "string" && name.trim() ? name : "Passkey",
      rp,
    );
    await logAdminEvent("passkey_added", admin);
    return passkeyView(passkey);
  } catch (error) {
    if (error instanceof PasskeyError)
      throw new HttpError(400, "passkey_failed", "That passkey couldn't be added. Try again.");
    throw error;
  }
}

export async function renameStaffPasskey(admin: AdminUser, id: string, name: unknown) {
  if (typeof name !== "string" || !name.trim()) throw new HttpError(400, "invalid", "Give it a name.", "name");
  if (!(await renamePasskey(owner(admin), id, name)))
    throw new HttpError(404, "not_found", "That passkey isn't one of yours.");
}

/** Removes a passkey after the password, unless it's their only way to give a second step. */
export async function removeStaffPasskey(admin: AdminUser, id: string, password: unknown) {
  await connectDb();
  const user = await PlatformUserModel.findById(admin.id).select("+passwordHash");
  if (typeof password !== "string" || !(await verifyPassword(password, user?.passwordHash)))
    throw new HttpError(401, "wrong_password", "That isn't your password.", "password");
  const { authenticator, passkeys } = await staffSecurity(admin);
  if (!authenticator && passkeys.length <= 1 && passkeys.some((p) => p.id === id))
    throw new HttpError(
      409,
      "last_method",
      "This is your only way to confirm it's you. Add another passkey or an authenticator app first, then you can remove this one.",
    );
  if (!(await removePasskey(owner(admin), id)))
    throw new HttpError(404, "not_found", "That passkey isn't one of yours.");
  await logAdminEvent("passkey_removed", admin);
}
