import "server-only";

import { randomBytes } from "node:crypto";

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransport,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { type Passkey, PasskeyModel, type PasskeyOwner } from "@/models/passkey";
import { WebAuthnChallengeModel } from "@/models/webauthn-challenge";

/**
 * Passkeys (WebAuthn), for the app and the console alike, with @simplewebauthn/server.
 *
 * Where a passkey belongs comes from the request's host, never a fixed domain: one made on
 * app.fowlex.com works there only, one made on admin.fowlex.com only there (and localhost, or a
 * preview's host, in development). The browser's origin must be exactly the request's own.
 *
 * Every passkey must verify the person (a fingerprint, a face, the device's PIN), so it counts as
 * both steps of signing in. Challenges work once, for five minutes. A passkey whose use count goes
 * backwards may have been copied: it's refused (synced passkeys always say 0, which is fine).
 */
export const CHALLENGE_MINUTES = 5;

export type RelyingParty = { rpId: string; origin: string; rpName: string };

/** The relying party a request is for: its host (without the port) and its exact origin. */
export function relyingPartyOf(request: Request, rpName: string): RelyingParty {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwarded ? `${forwarded}:` : url.protocol;
  const origin = `${protocol}//${host}`;
  return { rpId: new URL(origin).hostname, origin, rpName };
}

export type Owner = { type: PasskeyOwner; id: Types.ObjectId | string };

/** Why a passkey didn't sign someone in. */
export type PasskeyRefusal =
  /** No such challenge (used already, expired, for another host) or a response that doesn't hold. */
  | "invalid"
  /** The passkey isn't one we know, or is someone else's. */
  | "unknown"
  /** Its use count went backwards: it may have been copied. */
  | "counter";

export class PasskeyError extends Error {
  constructor(
    readonly reason: PasskeyRefusal,
    readonly passkey?: Passkey,
  ) {
    super(`Passkey refused: ${reason}`);
  }
}

const expiry = (now: Date) => new Date(now.getTime() + CHALLENGE_MINUTES * 60_000);

async function keepChallenge(
  challenge: string,
  purpose: "register" | "authenticate",
  owner: { type: PasskeyOwner; id: Types.ObjectId | string | null },
  rp: RelyingParty,
  now: Date,
) {
  await WebAuthnChallengeModel.create({
    challenge,
    purpose,
    ownerType: owner.type,
    ownerId: owner.id ? new Types.ObjectId(String(owner.id)) : null,
    rpId: rp.rpId,
    expiresAt: expiry(now),
  });
}

/** The challenge the browser signed, from its client data; null if it can't be read. */
function challengeIn(clientDataJSON: unknown): string | null {
  if (typeof clientDataJSON !== "string") return null;
  try {
    const data = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8")) as { challenge?: unknown };
    return typeof data.challenge === "string" ? data.challenge : null;
  } catch {
    return null;
  }
}

/**
 * Takes the challenge a response signed out of the collection, once: right purpose, host and owner,
 * not expired. Two responses to one challenge can't both pass. Throws "invalid" otherwise.
 */
async function spendChallenge(
  response: { response?: { clientDataJSON?: unknown } } | null | undefined,
  purpose: "register" | "authenticate",
  owner: { type: PasskeyOwner; id?: Types.ObjectId | string | null },
  rp: RelyingParty,
  now: Date,
) {
  const challenge = challengeIn(response?.response?.clientDataJSON);
  if (!challenge) throw new PasskeyError("invalid");
  const spent = await WebAuthnChallengeModel.findOneAndDelete({
    challenge,
    purpose,
    ownerType: owner.type,
    rpId: rp.rpId,
    expiresAt: { $gt: now },
    ...(owner.id !== undefined && { ownerId: owner.id ? new Types.ObjectId(String(owner.id)) : null }),
  }).lean();
  if (!spent) throw new PasskeyError("invalid");
  return spent;
}

/** A stored key's bytes: a Buffer from a document, a BSON Binary from a lean read. */
function bytesOf(stored: unknown): Uint8Array<ArrayBuffer> {
  const bytes = stored instanceof Uint8Array ? stored : ((stored as { buffer?: Uint8Array }).buffer ?? []);
  return Uint8Array.from(bytes);
}

/** The passkeys someone has, newest first. */
export async function passkeysOf(owner: Owner) {
  await connectDb();
  return PasskeyModel.find({ ownerType: owner.type, ownerId: owner.id }).sort({ createdAt: -1 }).lean<Passkey[]>();
}

/**
 * Options for adding a passkey: a discoverable one (it can sign in on its own) that verifies the
 * person, never one they have already on this device.
 */
export async function registrationOptions(
  owner: Owner,
  person: { email: string; name: string },
  rp: RelyingParty,
  now = new Date(),
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  await connectDb();
  const existing = await PasskeyModel.find(
    { ownerType: owner.type, ownerId: owner.id, rpId: rp.rpId },
    { credentialId: 1, transports: 1 },
  ).lean();
  const options = await generateRegistrationOptions({
    rpName: rp.rpName,
    rpID: rp.rpId,
    userName: person.email,
    userDisplayName: person.name,
    // The user handle names the owner: a passkey says whose it is when it signs in on its own.
    userID: new TextEncoder().encode(String(owner.id)),
    challenge: randomBytes(32),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({
      id: p.credentialId,
      transports: p.transports as AuthenticatorTransport[],
    })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await keepChallenge(options.challenge, "register", owner, rp, now);
  return options;
}

/** Checks a new passkey against its challenge, host and origin, and keeps it under `name`. */
export async function registerPasskey(
  owner: Owner,
  response: RegistrationResponseJSON,
  name: string,
  rp: RelyingParty,
  now = new Date(),
) {
  await connectDb();
  const spent = await spendChallenge(response, "register", owner, rp, now);
  let verified;
  try {
    verified = await verifyRegistrationResponse({
      response,
      expectedChallenge: spent.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpId,
      requireUserVerification: true,
    });
  } catch {
    throw new PasskeyError("invalid");
  }
  if (!verified.verified) throw new PasskeyError("invalid");
  const { credential, credentialDeviceType, credentialBackedUp } = verified.registrationInfo;
  try {
    const made = await PasskeyModel.create({
      ownerType: owner.type,
      ownerId: owner.id,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ?? [],
      name: name.trim().slice(0, 60) || "Passkey",
      rpId: rp.rpId,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
    });
    return made.toObject() as Passkey;
  } catch (error) {
    // The same passkey added twice.
    if ((error as { code?: number }).code === 11000) throw new PasskeyError("invalid");
    throw error;
  }
}

/**
 * Options for signing in with a passkey: for a known person (the second step), their own passkeys
 * on this host; for anyone (`id: null`), whichever passkey the browser offers.
 */
export async function authenticationOptions(
  owner: { type: PasskeyOwner; id: Types.ObjectId | string | null },
  rp: RelyingParty,
  now = new Date(),
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  await connectDb();
  const mine = owner.id
    ? await PasskeyModel.find(
        { ownerType: owner.type, ownerId: owner.id, rpId: rp.rpId },
        { credentialId: 1, transports: 1 },
      ).lean()
    : [];
  const options = await generateAuthenticationOptions({
    rpID: rp.rpId,
    challenge: randomBytes(32),
    userVerification: "required",
    allowCredentials: mine.map((p) => ({
      id: p.credentialId,
      transports: p.transports as AuthenticatorTransport[],
    })),
  });
  await keepChallenge(options.challenge, "authenticate", owner, rp, now);
  return options;
}

/**
 * Checks a passkey's answer: the challenge (once), the host and origin, the person verified, the
 * signature against the key we keep, and a use count that went up. For a known person (`id`), the
 * passkey must be theirs. Says whose passkey it was; throws a PasskeyError otherwise.
 */
export async function authenticatePasskey(
  owner: { type: PasskeyOwner; id: Types.ObjectId | string | null },
  response: AuthenticationResponseJSON,
  rp: RelyingParty,
  now = new Date(),
): Promise<Passkey> {
  await connectDb();
  const spent = await spendChallenge(response, "authenticate", owner, rp, now);
  const credentialId = typeof response?.id === "string" ? response.id : "";
  const passkey = await PasskeyModel.findOne({ credentialId, ownerType: owner.type, rpId: rp.rpId }).lean<Passkey>();
  if (!passkey) throw new PasskeyError("unknown");
  // The challenge was for one person: another's passkey can't answer it.
  if (spent.ownerId && String(spent.ownerId) !== String(passkey.ownerId)) throw new PasskeyError("unknown");
  // A passkey says whose it is (the user handle): it must be the owner we keep it for.
  const handle = response.response?.userHandle;
  if (handle && Buffer.from(handle, "base64url").toString("utf8") !== String(passkey.ownerId))
    throw new PasskeyError("unknown");

  let verified;
  try {
    verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: spent.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpId,
      credential: {
        id: passkey.credentialId,
        publicKey: bytesOf(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports as AuthenticatorTransport[],
      },
      requireUserVerification: true,
    });
  } catch (error) {
    if (/counter/i.test((error as Error).message)) throw new PasskeyError("counter", passkey);
    throw new PasskeyError("invalid");
  }
  if (!verified.verified) throw new PasskeyError("invalid");
  // The count is moved on only if it's still the one checked: two answers at once can't both land.
  const moved = await PasskeyModel.updateOne(
    { _id: passkey._id, counter: passkey.counter },
    {
      counter: verified.authenticationInfo.newCounter,
      lastUsedAt: now,
      backedUp: verified.authenticationInfo.credentialBackedUp,
    },
  );
  if (moved.modifiedCount !== 1 && verified.authenticationInfo.newCounter > 0)
    throw new PasskeyError("counter", passkey);
  return { ...passkey, counter: verified.authenticationInfo.newCounter, lastUsedAt: now };
}

/** Renames one of someone's passkeys. False if it isn't theirs. */
export async function renamePasskey(owner: Owner, id: string, name: unknown) {
  if (!Types.ObjectId.isValid(id) || typeof name !== "string" || !name.trim()) return false;
  await connectDb();
  const done = await PasskeyModel.updateOne(
    { _id: id, ownerType: owner.type, ownerId: owner.id },
    { name: name.trim().slice(0, 60) },
  );
  return done.matchedCount === 1;
}

/** Removes one of someone's passkeys. The passkey removed, or null if it isn't theirs. */
export async function removePasskey(owner: Owner, id: string) {
  if (!Types.ObjectId.isValid(id)) return null;
  await connectDb();
  return PasskeyModel.findOneAndDelete({ _id: id, ownerType: owner.type, ownerId: owner.id }).lean<Passkey>();
}

/** A passkey as a list shows it: never its key. */
export function passkeyView(p: Passkey) {
  return {
    id: String(p._id),
    name: p.name,
    createdAt: p.createdAt.toISOString(),
    lastUsedAt: p.lastUsedAt ? p.lastUsedAt.toISOString() : null,
    synced: p.deviceType === "multiDevice",
  };
}
export type PasskeyView = ReturnType<typeof passkeyView>;
