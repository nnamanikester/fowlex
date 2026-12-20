// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StaffPasskeys } from "./staff-passkeys";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => false,
  platformAuthenticatorIsAvailable: async () => true,
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(async () => ({ id: "new" })),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
});

function server() {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(path.endsWith("/options") ? { challenge: "c" } : { passkey: {} }), {
        status: 200,
      });
    }),
  );
  return sent;
}
const DATA = {
  authenticator: true,
  recoveryCodesLeft: 8,
  passkeys: [{ id: "p1", name: "Mac", createdAt: "2026-12-01T09:00:00Z", lastUsedAt: null, synced: false }],
};

describe("a staff member's passkeys", () => {
  it("lists them, adds one on this device, and removes one with the password", async () => {
    const sent = server();
    render(<StaffPasskeys data={DATA} />);
    expect(screen.getByText("Mac")).toBeTruthy();
    expect(screen.getByText(/Not used yet/)).toBeTruthy();
    expect(screen.getByText(/8 recovery codes left/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add a passkey" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent.map((s) => s.path)).toEqual(["/api/me/passkeys/options", "/api/me/passkeys"]);

    fireEvent.click(screen.getByRole("button", { name: "Remove Mac" }));
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "a-long-staff-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove passkey" }));
    await waitFor(() =>
      expect(sent.at(-1)).toEqual({
        method: "DELETE",
        path: "/api/me/passkeys/p1",
        body: { password: "a-long-staff-password" },
      }),
    );
  });

  it("renames one", async () => {
    const sent = server();
    vi.spyOn(window, "prompt").mockReturnValue("Work Mac");
    render(<StaffPasskeys data={DATA} />);
    fireEvent.click(screen.getByRole("button", { name: "Rename Mac" }));
    await waitFor(() =>
      expect(sent).toContainEqual({ method: "PATCH", path: "/api/me/passkeys/p1", body: { name: "Work Mac" } }),
    );
  });
});
