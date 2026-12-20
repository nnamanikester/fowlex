import { describe, expect, it } from "vitest";

import {
  authenticatePasskey,
  authenticationOptions,
  PasskeyError,
  passkeysOf,
  passkeyView,
  registerPasskey,
  registrationOptions,
  relyingPartyOf,
  removePasskey,
  renamePasskey,
  type RelyingParty,
} from ".";
import { PasskeyModel } from "@/models/passkey";
import { WebAuthnChallengeModel } from "@/models/webauthn-challenge";
import { oid, setupTestDb } from "@/test/db";
import { SoftPasskey } from "@/test/webauthn";

setupTestDb();

const APP: RelyingParty = { rpId: "app.fowlex.com", origin: "https://app.fowlex.com", rpName: "Fowlex" };
const ADA = { email: "ada@fowlex.com", name: "Ada" };

async function enrolled(owner = { type: "account" as const, id: oid() }, device = new SoftPasskey()) {
  const options = await registrationOptions(owner, ADA, APP);
  const passkey = await registerPasskey(owner, device.register(options, { origin: APP.origin }), "Ada's iPhone", APP);
  return { owner, device, passkey };
}
const reason = (p: Promise<unknown>) =>
  p.then(
    () => "passed",
    (e: unknown) => (e as PasskeyError).reason,
  );

describe("relyingPartyOf", () => {
  it("takes the host and origin from the request, port and all, never a fixed domain", () => {
    expect(relyingPartyOf(new Request("https://app.fowlex.com/api/x"), "Fowlex")).toEqual(APP);
    expect(relyingPartyOf(new Request("http://localhost:3000/api/x"), "Fowlex")).toEqual({
      rpId: "localhost",
      origin: "http://localhost:3000",
      rpName: "Fowlex",
    });
    const proxied = new Request("http://internal/api/x", {
      headers: { "x-forwarded-host": "admin.fowlex.com", "x-forwarded-proto": "https" },
    });
    expect(relyingPartyOf(proxied, "Fowlex Admin")).toMatchObject({
      rpId: "admin.fowlex.com",
      origin: "https://admin.fowlex.com",
    });
  });
});

describe("adding a passkey", () => {
  it("keeps a discoverable, verified passkey for this host, under its name", async () => {
    const owner = { type: "account" as const, id: oid() };
    const options = await registrationOptions(owner, ADA, APP);
    expect(options.rp).toEqual({ id: "app.fowlex.com", name: "Fowlex" });
    expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    const device = new SoftPasskey();
    const kept = await registerPasskey(owner, device.register(options, { origin: APP.origin }), "  Ada's iPhone ", APP);
    expect(kept).toMatchObject({ name: "Ada's iPhone", credentialId: device.id, rpId: "app.fowlex.com", counter: 0 });
    expect(passkeyView(kept)).toEqual({
      id: String(kept._id),
      name: "Ada's iPhone",
      createdAt: kept.createdAt.toISOString(),
      lastUsedAt: null,
      synced: false,
    });
    // It isn't offered again for the same person.
    const again = await registrationOptions(owner, ADA, APP);
    expect(again.excludeCredentials).toEqual([
      { id: device.id, transports: ["internal", "hybrid"], type: "public-key" },
    ]);
  });

  it("refuses a used challenge, another host, another origin, another person's challenge, or no verification", async () => {
    const owner = { type: "account" as const, id: oid() };
    const device = new SoftPasskey();
    const options = await registrationOptions(owner, ADA, APP);
    const response = device.register(options, { origin: APP.origin });
    await registerPasskey(owner, response, "One", APP);
    expect(await reason(registerPasskey(owner, response, "Again", APP))).toBe("invalid");

    const wrongOrigin = await registrationOptions(owner, ADA, APP);
    expect(
      await reason(
        registerPasskey(owner, new SoftPasskey().register(wrongOrigin, { origin: "https://evil.com" }), "x", APP),
      ),
    ).toBe("invalid");
    const wrongRp = await registrationOptions(owner, ADA, APP);
    expect(
      await reason(
        registerPasskey(
          owner,
          new SoftPasskey().register(wrongRp, { origin: APP.origin, rpId: "fowlex.com" }),
          "x",
          APP,
        ),
      ),
    ).toBe("invalid");
    const other = await registrationOptions({ type: "account", id: oid() }, ADA, APP);
    expect(
      await reason(registerPasskey(owner, new SoftPasskey().register(other, { origin: APP.origin }), "x", APP)),
    ).toBe("invalid");
    const noUv = await registrationOptions(owner, ADA, APP);
    expect(
      await reason(
        registerPasskey(owner, new SoftPasskey().register(noUv, { origin: APP.origin, uv: false }), "x", APP),
      ),
    ).toBe("invalid");
    expect(await reason(registerPasskey(owner, null as never, "x", APP))).toBe("invalid");
    expect(await passkeysOf(owner)).toHaveLength(1);
  });

  it("refuses the same passkey twice", async () => {
    const { owner, device } = await enrolled();
    const options = await registrationOptions(owner, ADA, APP);
    expect(await reason(registerPasskey(owner, device.register(options, { origin: APP.origin }), "x", APP))).toBe(
      "invalid",
    );
  });

  it("refuses a challenge more than five minutes old", async () => {
    const owner = { type: "account" as const, id: oid() };
    const options = await registrationOptions(owner, ADA, APP, new Date("2026-12-16T10:00:00Z"));
    const late = registerPasskey(
      owner,
      new SoftPasskey().register(options, { origin: APP.origin }),
      "x",
      APP,
      new Date("2026-12-16T10:05:01Z"),
    );
    expect(await reason(late)).toBe("invalid");
  });
});

describe("signing in with a passkey", () => {
  it("signs in on its own (discoverable), says whose it is, and moves the count on", async () => {
    const { owner, device, passkey } = await enrolled();
    const options = await authenticationOptions({ type: "account", id: null }, APP);
    expect(options.allowCredentials).toEqual([]);
    expect(options.userVerification).toBe("required");
    const now = new Date();
    const used = await authenticatePasskey(
      { type: "account", id: null },
      device.authenticate(options, { origin: APP.origin }),
      APP,
      now,
    );
    expect(String(used.ownerId)).toBe(String(owner.id));
    const kept = await PasskeyModel.findById(passkey._id).lean();
    expect(kept).toMatchObject({ counter: 1, lastUsedAt: now });
  });

  it("as the second step, offers only that person's passkeys", async () => {
    const { owner, device } = await enrolled();
    const options = await authenticationOptions(owner, APP);
    expect(options.allowCredentials).toEqual([
      { id: device.id, transports: ["internal", "hybrid"], type: "public-key" },
    ]);
    await authenticatePasskey(owner, device.authenticate(options, { origin: APP.origin }), APP);
  });

  it("refuses a used challenge", async () => {
    const { device } = await enrolled();
    const options = await authenticationOptions({ type: "account", id: null }, APP);
    const response = device.authenticate(options, { origin: APP.origin });
    await authenticatePasskey({ type: "account", id: null }, response, APP);
    expect(await reason(authenticatePasskey({ type: "account", id: null }, response, APP))).toBe("invalid");
    expect(await WebAuthnChallengeModel.countDocuments()).toBe(0);
  });

  it("refuses a wrong origin or host", async () => {
    const { device } = await enrolled();
    const anyone = { type: "account" as const, id: null };
    const a = await authenticationOptions(anyone, APP);
    expect(await reason(authenticatePasskey(anyone, device.authenticate(a, { origin: "https://evil.com" }), APP))).toBe(
      "invalid",
    );
    const b = await authenticationOptions(anyone, APP);
    expect(
      await reason(authenticatePasskey(anyone, device.authenticate(b, { origin: APP.origin, rpId: "evil.com" }), APP)),
    ).toBe("invalid");
    // The console's host is another relying party: an app passkey doesn't work there.
    const console = { rpId: "admin.fowlex.com", origin: "https://admin.fowlex.com", rpName: "Fowlex Admin" };
    const c = await authenticationOptions(anyone, console);
    expect(await reason(authenticatePasskey(anyone, device.authenticate(c, { origin: console.origin }), console))).toBe(
      "unknown",
    );
  });

  it("refuses a count that goes backwards, and allows a synced passkey's 0", async () => {
    const { device, passkey } = await enrolled();
    const anyone = { type: "account" as const, id: null };
    for (let i = 0; i < 3; i++)
      await authenticatePasskey(
        anyone,
        device.authenticate(await authenticationOptions(anyone, APP), { origin: APP.origin }),
        APP,
      );
    const rewound = authenticatePasskey(
      anyone,
      device.authenticate(await authenticationOptions(anyone, APP), { origin: APP.origin, counter: 2 }),
      APP,
    );
    const error = (await rewound.catch((e: unknown) => e)) as PasskeyError;
    expect(error.reason).toBe("counter");
    expect(String(error.passkey?._id)).toBe(String(passkey._id));
    expect((await PasskeyModel.findById(passkey._id).lean())!.counter).toBe(3);

    const synced = await enrolled(undefined, new SoftPasskey({ synced: true }));
    for (let i = 0; i < 2; i++)
      await authenticatePasskey(
        anyone,
        synced.device.authenticate(await authenticationOptions(anyone, APP), { origin: APP.origin }),
        APP,
      );
  });

  it("won't sign in as someone else: A's passkey can't answer B's challenge, nor claim B's handle", async () => {
    const a = await enrolled();
    const b = await enrolled();
    const forB = await authenticationOptions(b.owner, APP);
    expect(await reason(authenticatePasskey(b.owner, a.device.authenticate(forB, { origin: APP.origin }), APP))).toBe(
      "unknown",
    );
    const anyone = { type: "account" as const, id: null };
    const options = await authenticationOptions(anyone, APP);
    const claimed = a.device.authenticate(options, { origin: APP.origin, userHandle: b.device.userHandle });
    expect(await reason(authenticatePasskey(anyone, claimed, APP))).toBe("unknown");
  });

  it("refuses a passkey nobody has, or a signature that doesn't match", async () => {
    await enrolled();
    const anyone = { type: "account" as const, id: null };
    const stranger = new SoftPasskey();
    expect(
      await reason(
        authenticatePasskey(
          anyone,
          stranger.authenticate(await authenticationOptions(anyone, APP), { origin: APP.origin }),
          APP,
        ),
      ),
    ).toBe("unknown");
    const { device } = await enrolled();
    const forged = device.authenticate(await authenticationOptions(anyone, APP), { origin: APP.origin });
    forged.response.signature = stranger.authenticate(await authenticationOptions(anyone, APP), {
      origin: APP.origin,
    }).response.signature;
    expect(await reason(authenticatePasskey(anyone, forged, APP))).toBe("invalid");
    expect(await reason(authenticatePasskey(anyone, { response: { clientDataJSON: "!!" } } as never, APP))).toBe(
      "invalid",
    );
  });
});

describe("managing passkeys", () => {
  it("renames and removes only the person's own", async () => {
    const { owner, passkey } = await enrolled();
    const id = String(passkey._id);
    const stranger = { type: "account" as const, id: oid() };
    expect(await renamePasskey(stranger, id, "Mine now")).toBe(false);
    expect(await renamePasskey(owner, id, "  ")).toBe(false);
    expect(await renamePasskey(owner, "nope", "x")).toBe(false);
    expect(await renamePasskey(owner, id, "Work laptop")).toBe(true);
    expect((await passkeysOf(owner))[0].name).toBe("Work laptop");
    expect(await removePasskey(stranger, id)).toBeNull();
    expect(await removePasskey(owner, "nope")).toBeNull();
    expect(await removePasskey(owner, id)).toMatchObject({ name: "Work laptop" });
    expect(await passkeysOf(owner)).toEqual([]);
  });
});
