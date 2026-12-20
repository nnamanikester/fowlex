// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SignInFlow } from "./sign-in-flow";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const device = vi.hoisted(() => ({
  platform: true,
  startAuthentication: vi.fn(async () => ({ id: "cred" })),
  startRegistration: vi.fn(async () => ({ id: "new" })),
}));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => false,
  platformAuthenticatorIsAvailable: async () => device.platform,
  startAuthentication: device.startAuthentication,
  startRegistration: device.startRegistration,
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

beforeEach(() => {
  device.platform = true;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
});

function server(answers: Record<string, unknown[]>) {
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(answers[path]?.shift() ?? {}), { status: 200 });
    }),
  );
  return sent;
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("passkeys in the console's sign-in", () => {
  it("a staff member signs in with a passkey alone, no code", async () => {
    const sent = server({
      "/api/sign-in/passkey/options": [{ challenge: "c" }],
      "/api/sign-in/passkey": [{ home: "/" }],
    });
    render(<SignInFlow />);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent.at(-1)).toEqual({
      path: "/api/sign-in/passkey",
      body: { purpose: "sign-in", response: { id: "cred" }, remember: true },
    });
  });

  it("offers the passkey instead of the code after the password, and only a recovery code without an app", async () => {
    const sent = server({
      "/api/sign-in": [{ next: "code", methods: { code: false, passkey: true } }],
      "/api/sign-in/passkey/options": [{ challenge: "c" }],
      "/api/sign-in/passkey": [{ home: "/" }],
    });
    render(<SignInFlow />);
    type("Email", "ada@fowlex.com");
    type("Password", "a-long-staff-password");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(screen.getByLabelText("Recovery code")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use my passkey" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent.at(-1)?.body).toEqual({ purpose: "two-step", response: { id: "cred" } });
  });

  it("sets up a passkey at a first sign-in, then shows the recovery codes once", async () => {
    const sent = server({
      "/api/sign-in": [{ next: "enrol", methods: { code: false, passkey: false } }],
      "/api/sign-in/enrol": [
        {
          secret: "JBSWY3DPEHPK3PXP",
          email: "bo@fowlex.com",
          mustChangePassword: true,
          qr: { size: 21, path: "M0 0h1v1H0z" },
        },
      ],
      "/api/sign-in/passkey/options": [{ challenge: "c" }],
      "/api/sign-in/passkey": [{ home: "/", recoveryCodes: ["abcde-fghjk"] }],
    });
    render(<SignInFlow />);
    type("Email", "bo@fowlex.com");
    type("Password", "one-time-pass");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Add a passkey" })).toBeTruthy();
    type("Choose your own password", "a-brand-new-password");
    fireEvent.click(screen.getByRole("button", { name: "Add a passkey and sign in" }));
    const codes = await screen.findByRole("list", { name: "Recovery codes" });
    expect(within(codes).getByText("abcde-fghjk")).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/sign-in/passkey/options")?.body).toEqual({ purpose: "enrol" });
    expect(sent.at(-1)?.body).toEqual({
      purpose: "enrol",
      name: "This device",
      password: "a-brand-new-password",
      response: { id: "new" },
    });
  });

  it("offers the authenticator app where the device can't keep a passkey, with a passkey on request", async () => {
    device.platform = false;
    server({
      "/api/sign-in": [{ next: "enrol", methods: { code: false, passkey: false } }],
      "/api/sign-in/enrol": [
        {
          secret: "JBSWY3DPEHPK3PXP",
          email: "bo@fowlex.com",
          mustChangePassword: false,
          qr: { size: 21, path: "M0 0h1v1H0z" },
        },
      ],
    });
    render(<SignInFlow />);
    type("Email", "bo@fowlex.com");
    type("Password", "a-long-staff-password");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Set up your authenticator" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Use a passkey instead" }));
    expect(screen.getByRole("heading", { name: "Add a passkey" })).toBeTruthy();
  });
});
