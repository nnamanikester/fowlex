// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TwoStepGate } from "./gate";
import { SecurityView, type SecurityData } from "./security-view";
import { TwoStepSetup } from "./setup";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const device = vi.hoisted(() => ({ platform: true, startRegistration: vi.fn(async () => ({ id: "new" })) }));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => false,
  platformAuthenticatorIsAvailable: async () => device.platform,
  startAuthentication: vi.fn(),
  startRegistration: device.startRegistration,
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
beforeEach(() => {
  device.platform = true;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
});

function server(answers: Record<string, unknown | (() => Response)>) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const answer = answers[`${method} ${path}`];
      if (typeof answer === "function") return (answer as () => Response)();
      if (answer === undefined) return new Response(null, { status: 204 });
      return new Response(JSON.stringify(answer), { status: 200 });
    }),
  );
  return sent;
}

const CODES = ["abcde-fghjk", "mnpqr-stuvw"];

describe("setting up two-step", () => {
  it("offers a passkey first on a device that can keep one, then shows the backup codes once", async () => {
    const sent = server({
      "POST /api/account/passkeys/options": { challenge: "c" },
      "POST /api/account/passkeys": { passkey: { id: "p1" }, backupCodes: CODES },
    });
    const onDone = vi.fn();
    render(<TwoStepSetup onDone={onDone} />);
    fireEvent.change(await screen.findByLabelText("Name it"), { target: { value: "Ada's iPhone" } });
    fireEvent.click(screen.getByRole("button", { name: "Add a passkey" }));
    const codes = await screen.findByRole("list", { name: "Backup codes" });
    expect(
      within(codes)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(CODES);
    expect(sent.at(-1)).toMatchObject({
      path: "/api/account/passkeys",
      body: { name: "Ada's iPhone", response: { id: "new" } },
    });
    fireEvent.click(screen.getByRole("button", { name: "I've saved them" }));
    expect(onDone).toHaveBeenCalled();
  });

  it("offers an authenticator app where the device can't keep a passkey", async () => {
    device.platform = false;
    const sent = server({
      "POST /api/account/authenticator": { secret: "JBSWY3DPEHPK3PXP", qr: { size: 21, path: "M0 0h1v1H0z" } },
      "POST /api/account/authenticator/confirm": { backupCodes: null },
    });
    const onDone = vi.fn();
    render(<TwoStepSetup onDone={onDone} />);
    expect(await screen.findByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Code from the app"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent.at(-1)).toMatchObject({ path: "/api/account/authenticator/confirm", body: { code: "123456" } });
    expect(screen.getByRole("button", { name: "Use a passkey instead" })).toBeTruthy();
  });
});

describe("the two-step ask", () => {
  it("lets an owner in their week say Not now", async () => {
    const sent = server({ "POST /api/account/two-step/later": { until: "2026-12-27T00:00:00.000Z" } });
    render(<TwoStepGate state="grace" until="2026-12-27T00:00:00.000Z" />);
    expect(screen.getByRole("heading", { name: "Keep your business's money safe" })).toBeTruthy();
    expect(screen.getByText(/until 27 December/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent).toContainEqual({ method: "POST", path: "/api/account/two-step/later", body: undefined });
  });

  it("can't be put off after the week", () => {
    server({});
    render(<TwoStepGate state="due" until="2026-12-01T00:00:00.000Z" />);
    expect(screen.queryByRole("button", { name: "Not now" })).toBeNull();
  });
});

const DATA: SecurityData = {
  required: true,
  on: true,
  authenticator: false,
  passkeys: [
    {
      id: "p1",
      name: "Ada's iPhone",
      createdAt: "2026-12-01T09:00:00Z",
      lastUsedAt: "2026-12-15T09:00:00Z",
      synced: true,
    },
  ],
  backupCodesLeft: 9,
  devices: [
    {
      id: "d1",
      name: "Safari on iPhone",
      method: "passkey",
      signedInAt: "2026-12-15T09:00:00Z",
      lastSeenAt: "2026-12-16T09:00:00Z",
      current: true,
    },
    {
      id: "d2",
      name: "Chrome on Windows",
      method: "password",
      signedInAt: "2026-12-10T09:00:00Z",
      lastSeenAt: "2026-12-11T09:00:00Z",
      current: false,
    },
  ],
};

describe("the Security page", () => {
  it("shows two-step, each passkey with when it was last used, and every device", () => {
    server({});
    render(<SecurityView data={DATA} />);
    expect(within(screen.getByRole("region", { name: "Two-step sign-in" })).getByText("On")).toBeTruthy();
    expect(screen.getByText(/9 backup codes left/)).toBeTruthy();
    const passkeys = screen.getByRole("region", { name: "Passkeys" });
    expect(within(passkeys).getByText("Ada's iPhone")).toBeTruthy();
    expect(within(passkeys).getByText(/Last used 15 Dec 2026/)).toBeTruthy();
    const devices = screen.getByRole("region", { name: "Signed-in devices" });
    expect(within(devices).getByText("This device")).toBeTruthy();
    expect(within(devices).getAllByRole("button", { name: "Sign out" })).toHaveLength(1);
  });

  it("signs out one device, and every other one", async () => {
    const sent = server({});
    render(<SecurityView data={DATA} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() =>
      expect(sent).toContainEqual({ method: "DELETE", path: "/api/account/devices/d2", body: undefined }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign out everywhere else" }));
    await waitFor(() =>
      expect(sent).toContainEqual({ method: "DELETE", path: "/api/account/devices", body: undefined }),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("asks the password to remove a passkey, and says calmly why the last can't go", async () => {
    server({
      "DELETE /api/account/passkeys/p1": () =>
        new Response(
          JSON.stringify({ error: { code: "last_method", message: "This is your only way to confirm it's you." } }),
          {
            status: 409,
          },
        ),
    });
    render(<SecurityView data={DATA} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Ada's iPhone" }));
    expect(screen.getByText(/your only way to confirm it's you. Add another passkey/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove passkey" }));
    expect(await screen.findByText("This is your only way to confirm it's you.")).toBeTruthy();
  });

  it("renames a passkey and makes new backup codes", async () => {
    const sent = server({ "POST /api/account/backup-codes": { backupCodes: CODES } });
    render(<SecurityView data={DATA} />);
    fireEvent.click(screen.getByRole("button", { name: "Rename Ada's iPhone" }));
    fireEvent.change(screen.getByLabelText("Passkey name"), { target: { value: "Old iPhone" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(sent).toContainEqual({ method: "PATCH", path: "/api/account/passkeys/p1", body: { name: "Old iPhone" } }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Make new backup codes" }));
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "secret-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Make new codes" }));
    expect(await screen.findByRole("list", { name: "Backup codes" })).toBeTruthy();
  });

  it("offers to turn two-step on when it's off", () => {
    server({});
    render(<SecurityView data={{ ...DATA, on: false, passkeys: [], backupCodesLeft: 0 }} />);
    expect(screen.getByRole("button", { name: "Turn on two-step sign-in" })).toBeTruthy();
    expect(screen.getByText("No passkeys yet.")).toBeTruthy();
  });
});
