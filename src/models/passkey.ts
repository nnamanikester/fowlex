import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

/** Who a passkey signs in: a person in the app (their Account) or a member of Fowlex's staff. */
export const PASSKEY_OWNERS = ["account", "platform"] as const;
export type PasskeyOwner = (typeof PASSKEY_OWNERS)[number];

/**
 * A passkey (a WebAuthn credential, src/lib/webauthn): the public half of a key kept on someone's
 * phone, laptop or password manager. It signs in on its own (it proves the device and the person
 * unlocking it, so it counts as both steps) or stands in for the code after a password.
 *
 * `rpId` is the host it was made for (app.fowlex.com or admin.fowlex.com): a passkey only ever
 * works there. `counter` is the authenticator's count of uses; it must go up each time (synced
 * passkeys always report 0, which is allowed). No business owns one: it's the person's.
 */
const schema = new Schema(
  {
    ownerType: { type: String, enum: PASSKEY_OWNERS, required: true },
    /** The Account (app) or PlatformUser (console). */
    ownerId: { type: Schema.Types.ObjectId, required: true },
    /** The credential's id, base64url, as the browser sends it back. */
    credentialId: { type: String, required: true, unique: true },
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, default: 0 },
    transports: { type: [String], default: [] },
    /** What the person calls it: "Ada's iPhone". */
    name: { type: String, required: true, trim: true, maxlength: 60 },
    rpId: { type: String, required: true },
    /** "multiDevice" for a synced passkey (iCloud Keychain, Google Password Manager), else "singleDevice". */
    deviceType: { type: String, default: "singleDevice" },
    backedUp: { type: Boolean, default: false },
    lastUsedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
schema.index({ ownerType: 1, ownerId: 1 });

export type Passkey = InferSchemaType<typeof schema> & { _id: Types.ObjectId; createdAt: Date };
export const PasskeyModel = (models.Passkey as Model<Passkey>) ?? model("Passkey", schema);
