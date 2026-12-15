// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SignInFlow } from "./sign-in-flow";

const replace = vi.fn();
const refresh = vi.fn();
const search = vi.hoisted(() => ({ value: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh, push: vi.fn() }),
  useSearchParams: () => search.value,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  search.value = new URLSearchParams();
});

type Answer = { status?: number; body?: unknown };
/** The server: each path answers in turn from its list; every request is kept. */
function server(answers: Record<string, Answer[]>) {
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const answer = answers[path]?.shift() ?? { status: 500 };
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 });
    }),
  );
  return sent;
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function givePassword() {
  type("Email", "ada@fowlex.com");
  type("Password", "a-long-staff-password");
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("signing in to the console", () => {
  it("asks for the code after the password, then goes where they were heading", async () => {
    search.value = new URLSearchParams({ redirect: "/audit" });
    const sent = server({
      "/api/sign-in": [{ body: { next: "code" } }],
      "/api/sign-in/code": [{ body: { home: "/" } }],
    });
    render(<SignInFlow />);
    await givePassword();
    await screen.findByRole("heading", { name: "Enter your code" });
    type("Code", "123 456");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/audit"));
    expect(refresh).toHaveBeenCalled();
    expect(sent).toEqual([
      { path: "/api/sign-in", body: { email: "ada@fowlex.com", password: "a-long-staff-password", remember: false } },
      { path: "/api/sign-in/code", body: { code: "123 456" } },
    ]);
  });

  it("asks to keep them signed in for 30 days when they tick it", async () => {
    const sent = server({ "/api/sign-in": [{ body: { next: "code" } }] });
    render(<SignInFlow />);
    const keep = screen.getByRole("checkbox", { name: /Keep me signed in for 30 days/ });
    expect((keep as HTMLInputElement).checked).toBe(false);
    fireEvent.click(keep);
    await givePassword();
    await screen.findByRole("heading", { name: "Enter your code" });
    expect(sent[0]).toEqual({
      path: "/api/sign-in",
      body: { email: "ada@fowlex.com", password: "a-long-staff-password", remember: true },
    });
  });

  it("says why a wrong code was refused, and keeps them on the code", async () => {
    server({
      "/api/sign-in": [{ body: { next: "code" } }],
      "/api/sign-in/code": [{ status: 401, body: { error: { code: "invalid", message: "That code isn't right." } } }],
    });
    render(<SignInFlow />);
    await givePassword();
    await screen.findByRole("heading", { name: "Enter your code" });
    type("Code", "000000");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That code isn't right.");
    expect(screen.getByRole("heading", { name: "Enter your code" })).toBeTruthy();
    expect((screen.getByLabelText("Code") as HTMLInputElement).value).toBe("");
    expect(replace).not.toHaveBeenCalled();
  });

  it("only takes digits for a code", async () => {
    server({ "/api/sign-in": [{ body: { next: "code" } }] });
    render(<SignInFlow />);
    await givePassword();
    await screen.findByRole("heading", { name: "Enter your code" });
    type("Code", "12a3-45");
    expect((screen.getByLabelText("Code") as HTMLInputElement).value).toBe("12345");
  });

  it("takes a recovery code instead", async () => {
    const sent = server({
      "/api/sign-in": [{ body: { next: "code" } }],
      "/api/sign-in/code": [{ body: { home: "/", recoveryCodesLeft: 9 } }],
    });
    render(<SignInFlow />);
    await givePassword();
    fireEvent.click(await screen.findByRole("button", { name: "Lost your phone? Use a recovery code" }));
    type("Recovery code", "abcde-fghjk");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent[1]).toEqual({ path: "/api/sign-in/code", body: { recoveryCode: "abcde-fghjk" } });
  });

  it("goes back to the password when the sign-in timed out", async () => {
    server({
      "/api/sign-in": [{ body: { next: "code" } }],
      "/api/sign-in/code": [
        { status: 401, body: { error: { code: "start_again", message: "Your sign-in timed out." } } },
      ],
    });
    render(<SignInFlow />);
    await givePassword();
    await screen.findByRole("heading", { name: "Enter your code" });
    type("Code", "123456");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Fowlex Admin" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Your sign-in timed out.");
  });

  it("says a wrong password was refused", async () => {
    server({
      "/api/sign-in": [
        { status: 401, body: { error: { code: "invalid", message: "That email and password don't match." } } },
      ],
    });
    render(<SignInFlow />);
    await givePassword();
    expect((await screen.findByRole("alert")).textContent).toContain("That email and password don't match.");
  });

  it("says when the session ended", () => {
    search.value = new URLSearchParams({ reason: "expired" });
    render(<SignInFlow />);
    expect(screen.getByRole("status").textContent).toContain("Your session ended.");
  });
});

describe("setting up an authenticator at first sign-in", () => {
  const ENROLMENT = {
    secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
    email: "ada@fowlex.com",
    mustChangePassword: true,
    qr: { size: 21, path: "M4 4h1v1h-1z" },
  };
  const CODES = Array.from({ length: 10 }, (_, i) => `abcd${i}-fghjk`);

  it("shows the QR code and key, takes a new password and a code, then shows the recovery codes once", async () => {
    const sent = server({
      "/api/sign-in": [{ body: { next: "enrol" } }],
      "/api/sign-in/enrol": [{ body: ENROLMENT }],
      "/api/sign-in/enrol/confirm": [
        {
          status: 400,
          body: { error: { code: "weak_password", message: "Use a password of at least 12 characters." } },
        },
        { body: { home: "/", recoveryCodes: CODES } },
      ],
    });
    render(<SignInFlow />);
    await givePassword();
    expect(await screen.findByRole("img", { name: "QR code for your authenticator app" })).toBeTruthy();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeTruthy();

    // The new password must be long enough before it can be sent.
    type("Code from the app", "123456");
    type("Choose your own password", "short");
    expect(screen.getByRole("button", { name: "Turn on and sign in" })).toHaveProperty("disabled", true);
    type("Choose your own password", "twelve-chars");
    fireEvent.click(screen.getByRole("button", { name: "Turn on and sign in" }));
    expect((await screen.findByRole("alert")).textContent).toContain("at least 12 characters");

    type("Choose your own password", "my-own-new-password");
    type("Code from the app", "654321");
    fireEvent.click(screen.getByRole("button", { name: "Turn on and sign in" }));
    const list = await screen.findByRole("list", { name: "Recovery codes" });
    expect(list.querySelectorAll("li")).toHaveLength(10);
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "I've saved them. Continue" }));
    expect(replace).toHaveBeenCalledWith("/");
    expect(sent.map((s) => s.path)).toEqual([
      "/api/sign-in",
      "/api/sign-in/enrol",
      "/api/sign-in/enrol/confirm",
      "/api/sign-in/enrol/confirm",
    ]);
    expect(sent[3].body).toEqual({ code: "654321", password: "my-own-new-password" });
  });

  it("asks only for a code when the password is already theirs", async () => {
    const sent = server({
      "/api/sign-in": [{ body: { next: "enrol" } }],
      "/api/sign-in/enrol": [{ body: { ...ENROLMENT, mustChangePassword: false } }],
      "/api/sign-in/enrol/confirm": [{ body: { home: "/", recoveryCodes: CODES } }],
    });
    render(<SignInFlow />);
    await givePassword();
    await screen.findByRole("img", { name: "QR code for your authenticator app" });
    expect(screen.queryByLabelText("Choose your own password")).toBeNull();
    type("Code from the app", "123456");
    fireEvent.click(screen.getByRole("button", { name: "Turn on and sign in" }));
    await screen.findByRole("list", { name: "Recovery codes" });
    expect(sent[2].body).toEqual({ code: "123456" });
  });

  it("goes back to the password if setting up can't start", async () => {
    server({
      "/api/sign-in": [{ body: { next: "enrol" } }],
      "/api/sign-in/enrol": [
        { status: 401, body: { error: { code: "start_again", message: "Your sign-in timed out." } } },
      ],
    });
    render(<SignInFlow />);
    await givePassword();
    // The enrolment step opened, failed to start, and handed back to the password.
    await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toContain("Your sign-in timed out."));
    expect(screen.getByRole("heading", { name: "Sign in to Fowlex Admin" })).toBeTruthy();
  });
});
