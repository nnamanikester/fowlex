import { randomBytes } from "node:crypto";

import { hashPassword } from "@/lib/auth/hash";
import { encryptSecret, hashRecoveryCode } from "@/lib/admin/secrets";
import { base32Decode, hotp, stepAt } from "@/lib/admin/totp";
import { type AdminRole, PlatformUserModel } from "@/models/platform-user";

export const ADMIN_PASSWORD = "a-long-staff-password";
/** A fixed authenticator secret for tests: its codes are worked out with `codeAt`. */
export const TEST_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
export const TEST_RECOVERY = ["abcde-fghjk", "mnpqr-stuvw"];

/** The code an authenticator app shows at `now` for the test secret (`offset` steps away). */
export const codeAt = (now: Date | number, offset = 0) => hotp(base32Decode(TEST_SECRET), stepAt(now) + offset);

/** Makes sure there's a key to encrypt authenticator secrets with. */
export function ensureTotpKey() {
  process.env.ADMIN_TOTP_KEY ??= randomBytes(32).toString("base64");
}

/**
 * A member of Fowlex's staff in the database: active, with the test password, and (unless
 * `enrolled: false`) the test authenticator and recovery codes in use.
 */
export async function makePlatformUser({
  email = "ada@fowlex.com",
  name = "Ada Obi",
  role = "super_admin",
  enrolled = true,
  ...fields
}: {
  email?: string;
  name?: string;
  role?: AdminRole;
  enrolled?: boolean;
  status?: "active" | "disabled";
  mustChangePassword?: boolean;
  sessionVersion?: number;
} = {}) {
  ensureTotpKey();
  return PlatformUserModel.create({
    email,
    name,
    role,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    ...(enrolled && {
      totpSecret: encryptSecret(TEST_SECRET),
      totpEnabledAt: new Date("2026-12-01"),
      recoveryCodeHashes: TEST_RECOVERY.map(hashRecoveryCode),
    }),
    ...fields,
  });
}
