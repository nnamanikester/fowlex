// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "./login-form";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("redirect=/wallet"),
}));
const webauthn = vi.hoisted(() => ({
  autofill: false,
  startAuthentication: vi.fn(async () => ({ id: "cred" })),
}));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => webauthn.autofill,
  platformAuthenticatorIsAvailable: async () => true,
  startAuthentication: webauthn.startAuthentication,
  startRegistration: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  webauthn.autofill = false;
});

/** The server: answers by path, and keeps what was sent. */
function server(answers: Record<string, unknown>) {
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const answer = answers[path];
      if (answer instanceof Response) return answer;
      return new Response(JSON.stringify(answer ?? {}), { status: 200 });
    }),
  );
  return sent;
}

describe("signing in with a passkey", () => {
  it("offers a passkey, and signs in with it alone", async () => {
    const sent = server({
      "/api/auth/passkey/options": { challenge: "c" },
      "/api/auth/passkey": { role: "owner", home: "/" },
    });
    render(<LoginForm />);
    expect(screen.getByLabelText("Email").getAttribute("autocomplete")).toBe("username webauthn");
    fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/wallet"));
    expect(sent).toEqual([
      { path: "/api/auth/passkey/options", body: { purpose: "sign-in" } },
      { path: "/api/auth/passkey", body: { purpose: "sign-in", response: { id: "cred" } } },
    ]);
  });

  it("says nothing when the person closes the passkey prompt", async () => {
    server({ "/api/auth/passkey/options": { challenge: "c" } });
    webauthn.startAuthentication.mockRejectedValueOnce(Object.assign(new Error("closed"), { name: "NotAllowedError" }));
    render(<LoginForm />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(webauthn.startAuthentication).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a refused passkey calmly", async () => {
    server({
      "/api/auth/passkey/options": { challenge: "c" },
      "/api/auth/passkey": new Response(
        JSON.stringify({ error: { code: "passkey_refused", message: "That passkey didn't work." } }),
        { status: 401 },
      ),
    });
    render(<LoginForm />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    expect(await screen.findByText("That passkey didn't work.")).toBeTruthy();
  });

  it("waits for a passkey picked from the email field's suggestions", async () => {
    webauthn.autofill = true;
    server({ "/api/auth/passkey/options": { challenge: "c" }, "/api/auth/passkey": { choose: true } });
    render(<LoginForm />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/choose?redirect=%2Fwallet"));
    expect(webauthn.startAuthentication).toHaveBeenCalledWith({
      optionsJSON: { challenge: "c" },
      useBrowserAutofill: true,
    });
  });

  it("goes on to the second step after a password when two-step is on", async () => {
    server({ "/api/auth/login": { next: "two-step", home: "/auth/two-step" } });
    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@gmail.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "sunrise-poultry-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/two-step?redirect=%2Fwallet"));
  });
});
