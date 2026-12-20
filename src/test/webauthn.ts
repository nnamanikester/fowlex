import { createHash, generateKeyPairSync, randomBytes, sign as signData, type KeyObject } from "node:crypto";

import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

/**
 * A software passkey for tests: what a phone or laptop does when a site asks it to make a passkey
 * or sign in with one. An ES256 key pair, "none" attestation, user verified, and a use count it
 * moves on each time (or keeps at 0, like a synced passkey). Lets tests tamper with the origin,
 * the host and the count.
 */

// The few CBOR shapes a passkey's attestation needs: maps, integers, byte and text strings.
function cborHead(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(length, 1);
  return b;
}
type Cbor = number | string | Uint8Array | Map<number | string, Cbor>;
function cbor(value: Cbor): Buffer {
  if (typeof value === "number")
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([cborHead(2, value.length), Buffer.from(value)]);
  const parts = [cborHead(5, value.size)];
  for (const [k, v] of value) parts.push(cbor(k), cbor(v));
  return Buffer.concat(parts);
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
const FLAGS = { UP: 0x01, UV: 0x04, BE: 0x08, BS: 0x10, AT: 0x40 };

export class SoftPasskey {
  readonly id = randomBytes(16).toString("base64url");
  private readonly keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  /** The use count it reports next time; `synced` keeps it at 0. */
  counter = 0;
  userHandle: string | null = null;

  constructor(private readonly opts: { synced?: boolean } = {}) {}

  private publicCose() {
    const jwk = (this.keys.publicKey as KeyObject).export({ format: "jwk" });
    return cbor(
      new Map<number, Cbor>([
        [1, 2], // EC2
        [3, -7], // ES256
        [-1, 1], // P-256
        [-2, Buffer.from(jwk.x!, "base64url")],
        [-3, Buffer.from(jwk.y!, "base64url")],
      ]),
    );
  }

  private flags(extra = 0) {
    return FLAGS.UP | FLAGS.UV | (this.opts.synced ? FLAGS.BE | FLAGS.BS : 0) | extra;
  }

  private clientData(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  /** Makes the passkey for `options`, as if on `origin` (the host the page was on). */
  register(
    options: PublicKeyCredentialCreationOptionsJSON,
    { origin, rpId = options.rp.id ?? "", uv = true }: { origin: string; rpId?: string; uv?: boolean },
  ): RegistrationResponseJSON {
    this.userHandle = options.user.id;
    const idBytes = Buffer.from(this.id, "base64url");
    const length = Buffer.alloc(2);
    length.writeUInt16BE(idBytes.length);
    const count = Buffer.alloc(4);
    count.writeUInt32BE(this.counter);
    const flags = this.flags(FLAGS.AT) & (uv ? 0xff : ~FLAGS.UV);
    const authData = Buffer.concat([
      sha256(rpId),
      Buffer.from([flags]),
      count,
      Buffer.alloc(16), // AAGUID: none.
      length,
      idBytes,
      this.publicCose(),
    ]);
    const attestationObject = cbor(
      new Map<string, Cbor>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: this.clientData("webauthn.create", options.challenge, origin).toString("base64url"),
        attestationObject: attestationObject.toString("base64url"),
        transports: ["internal", "hybrid"],
      },
      clientExtensionResults: {},
    };
  }

  /** Signs in with the passkey for `options`, as if on `origin`. Moves the count on unless synced. */
  authenticate(
    options: PublicKeyCredentialRequestOptionsJSON,
    {
      origin,
      rpId = options.rpId ?? "",
      counter,
      userHandle = this.userHandle,
    }: { origin: string; rpId?: string; counter?: number; userHandle?: string | null },
  ): AuthenticationResponseJSON {
    if (!this.opts.synced) this.counter += 1;
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter ?? (this.opts.synced ? 0 : this.counter));
    const authData = Buffer.concat([sha256(rpId), Buffer.from([this.flags()]), count]);
    const clientData = this.clientData("webauthn.get", options.challenge, origin);
    const signature = signData("sha256", Buffer.concat([authData, sha256(clientData)]), this.keys.privateKey);
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: clientData.toString("base64url"),
        authenticatorData: authData.toString("base64url"),
        signature: signature.toString("base64url"),
        ...(userHandle && { userHandle }),
      },
      clientExtensionResults: {},
    };
  }
}
