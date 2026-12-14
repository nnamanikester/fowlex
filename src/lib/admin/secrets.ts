import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Authenticator secrets are kept encrypted (AES-256-GCM) with a key the database never sees:
 * ADMIN_TOTP_KEY, 32 random bytes in base64 (`openssl rand -base64 32`). Someone with a copy of the
 * database alone can't make a platform user's codes. Stored as `v1.<iv>.<tag>.<ciphertext>`, each
 * base64url; the version leaves room to change keys later.
 */
const VERSION = "v1";

function key(): Buffer {
  const raw = process.env.ADMIN_TOTP_KEY;
  const bytes = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (bytes.length !== 32)
    throw new Error("ADMIN_TOTP_KEY must be 32 random bytes in base64 (openssl rand -base64 32).");
  return bytes;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(".");
}

/** The secret back; throws if it was tampered with or made with another key. */
export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined) throw new Error("That isn't an encrypted secret.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/**
 * Recovery codes: ten, each used once, for when the phone is lost. Shown once at enrolment as
 * `xxxxx-xxxxx` (50 random bits each, letters and digits that can't be misread); only their hashes
 * are kept.
 */
export const RECOVERY_CODES = 10;
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function newRecoveryCodes(count = RECOVERY_CODES): string[] {
  // Bytes past the last whole run of the alphabet are skipped, so every character is equally likely.
  const limit = 256 - (256 % RECOVERY_ALPHABET.length);
  return Array.from({ length: count }, () => {
    let chars = "";
    while (chars.length < 10)
      for (const b of randomBytes(16))
        if (b < limit && chars.length < 10) chars += RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length];
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}

/** What someone typed, as it was made: lower case, no spaces or dashes. Null if it can't be one. */
export function cleanRecoveryCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const clean = code.toLowerCase().replace(/[\s-]/g, "");
  return /^[a-z0-9]{10}$/.test(clean) ? clean : null;
}

export const hashRecoveryCode = (code: string) =>
  createHash("sha256")
    .update(`fowlex-admin-recovery:${cleanRecoveryCode(code) ?? code}`)
    .digest("hex");
