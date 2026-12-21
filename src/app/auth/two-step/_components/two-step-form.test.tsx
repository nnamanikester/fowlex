// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TwoStepForm } from "./two-step-form";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
const startAuthentication = vi.hoisted(() => vi.fn(async () => ({ id: "cred" })));
vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => false,
  platformAuthenticatorIsAvailable: async () => true,
  startAuthentication,
  startRegistration: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
});

function server(answers: Record<string, unknown | ((body: unknown) => Response)>) {
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ path, body });
      const answer = answers[`${init?.method ?? "GET"} ${path}`];
      if (typeof answer === "function") return (answer as (b: unknown) => Response)(body);
      return new Response(JSON.stringify(answer ?? {}), { status: 200 });
    }),
  );
  return sent;
}

describe("the second step", () => {
  it("takes a code from the authenticator app", async () => {
    const sent = server({
      "GET /api/auth/two-step": { methods: { code: true, passkey: false, backup: true } },
      "POST /api/auth/two-step": { role: "owner", home: "/" },
    });
    render(<TwoStepForm />);
    fireEvent.change(await screen.findByLabelText("Code from your app"), { target: { value: "123 456x" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent.at(-1)).toEqual({ path: "/api/auth/two-step", body: { code: "123 456" } });
    expect(screen.queryByRole("button", { name: "Use my passkey" })).toBeNull();
  });

  it("takes a backup code instead, and says when it's wrong", async () => {
    const sent = server({
      "GET /api/auth/two-step": { methods: { code: true, passkey: false, backup: true } },
      "POST /api/auth/two-step": () =>
        new Response(
          JSON.stringify({
            error: { code: "wrong_code", message: "That backup code isn't right, or it was used already." },
          }),
          {
            status: 401,
          },
        ),
    });
    render(<TwoStepForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Lost your phone? Use a backup code" }));
    fireEvent.change(screen.getByLabelText("Backup code"), { target: { value: "abcde-fghjk" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("That backup code isn't right, or it was used already.")).toBeTruthy();
    expect(sent.at(-1)?.body).toEqual({ backupCode: "abcde-fghjk" });
    expect(screen.getByText(/Lost your phone and your backup codes/)).toBeTruthy();
  });

  it("offers the passkey first, and opens the business with it", async () => {
    const sent = server({
      "GET /api/auth/two-step": { methods: { code: false, passkey: true, backup: true } },
      "POST /api/auth/passkey/options": { challenge: "c" },
      "POST /api/auth/passkey": { choose: true },
    });
    render(<TwoStepForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Use my passkey" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/choose"));
    expect(sent.filter((s) => s.path.startsWith("/api/auth/passkey")).map((s) => s.body)).toEqual([
      { purpose: "two-step" },
      { purpose: "two-step", response: { id: "cred" } },
    ]);
    // No app: a backup code is the other way.
    expect(screen.getByLabelText("Backup code")).toBeTruthy();
  });

  it("sends someone whose sign-in timed out back to start again", async () => {
    server({
      "GET /api/auth/two-step": () =>
        new Response(JSON.stringify({ error: { code: "start_again", message: "Your sign-in timed out." } }), {
          status: 401,
        }),
    });
    render(<TwoStepForm />);
    expect(await screen.findByText("Your sign-in timed out.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe("/auth/login");
  });
});
