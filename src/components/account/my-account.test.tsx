// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailPanel, PasswordPanel, type ProfileData, ProfilePanel } from "./my-account";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/upload-client", () => ({ shrinkImage: async (f: File) => f }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

afterEach(() => {
  cleanup();
  toast.success.mockReset();
  vi.unstubAllGlobals();
  refresh.mockReset();
});

function server(answers: Record<string, () => Response> = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body instanceof FormData ? "form" : init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ method, path, body });
      const answer = answers[`${method} ${path}`];
      return answer ? answer() : new Response(JSON.stringify({ sentTo: "ada.new@gmail.com" }), { status: 200 });
    }),
  );
  return sent;
}
const fail = (status: number, code: string, message: string, field?: string) => () =>
  new Response(JSON.stringify({ error: { code, message, field } }), { status });
const PROFILE: ProfileData = {
  name: "Ada Obi",
  email: "ada@gmail.com",
  phone: "+2348031234567",
  photoAt: null,
  pendingEmail: null,
};

const sheet = () => screen.getByRole("dialog");

describe("the profile", () => {
  it("changes the phone with one question, and shows a refusal on it", async () => {
    const sent = server({ "PATCH /api/account": fail(400, "invalid", "Enter a Nigerian phone number.", "phone") });
    render(<ProfilePanel profile={PROFILE} />);
    fireEvent.click(screen.getByRole("button", { name: /^Phone\s*\+2348031234567/ }));
    expect(within(sheet()).getByRole("heading", { name: "What's your phone number?" })).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Phone"), { target: { value: "12" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    expect(await within(sheet()).findByText("Enter a Nigerian phone number.")).toBeTruthy();
    expect(sent[0]).toEqual({
      method: "PATCH",
      path: "/api/account",
      body: { name: "Ada Obi", phone: "12", requestId: expect.any(String) },
    });
  });

  it("changes the name, and won't send an empty one", async () => {
    const sent = server({ "PATCH /api/account": () => new Response("{}") });
    render(<ProfilePanel profile={PROFILE} />);
    fireEvent.click(screen.getByRole("button", { name: /^Name\s*Ada Obi/ }));
    fireEvent.change(within(sheet()).getByLabelText("Name"), { target: { value: " " } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    expect(sent).toEqual([]);
    fireEvent.change(within(sheet()).getByLabelText("Name"), { target: { value: "Ada Nwosu" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0].body).toEqual({ name: "Ada Nwosu", phone: "+2348031234567", requestId: expect.any(String) });
  });

  it("uploads a photo and shows it", async () => {
    const sent = server({ "POST /api/account/photo": () => new Response(null, { status: 204 }) });
    const { rerender } = render(<ProfilePanel profile={PROFILE} />);
    fireEvent.change(screen.getByLabelText("Choose a photo"), {
      target: { files: [new File(["x"], "me.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/account/photo", body: "form" });
    rerender(<ProfilePanel profile={{ ...PROFILE, photoAt: "2026-12-20T10:00:00.000Z" }} />);
    expect(screen.getByAltText("Your photo").getAttribute("src")).toContain("/api/account/photo?v=");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: "DELETE", path: "/api/account/photo" }));
  });
});

describe("the email", () => {
  it("sends a code to the new address, and changes it only with the code", async () => {
    const sent = server({
      "POST /api/account/email/confirm": () => new Response(JSON.stringify({ email: "ada.new@gmail.com" })),
    });
    render(<EmailPanel profile={PROFILE} />);
    fireEvent.click(screen.getByRole("button", { name: /^Email\s*ada@gmail.com/ }));
    expect(within(sheet()).getByText("Step 1 of 2")).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("New email"), { target: { value: "ada.new@gmail.com" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Send a code" }));
    expect(await within(sheet()).findByRole("heading", { name: "The code sent to ada.new@gmail.com?" })).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("The code"), { target: { value: "123456" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Change my email" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(toast.success.mock.calls[0][0]).toBe("You now sign in with ada.new@gmail.com.");
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/api/account/email", { email: "ada.new@gmail.com" }],
      ["/api/account/email/confirm", { code: "123456" }],
    ]);
  });

  it("picks up a code already sent, and says when it's wrong", async () => {
    const sent = server({
      "POST /api/account/email/confirm": fail(400, "wrong_code", "That code isn't right.", "code"),
    });
    render(<EmailPanel profile={{ ...PROFILE, pendingEmail: "ada.new@gmail.com" }} />);
    expect(screen.getByText("A code is waiting at ada.new@gmail.com.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enter the code" }));
    fireEvent.change(within(sheet()).getByLabelText("The code"), { target: { value: "000000" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Change my email" }));
    expect(await within(sheet()).findByText("That code isn't right.")).toBeTruthy();
    // A new code goes to the same address.
    fireEvent.click(within(sheet()).getByRole("button", { name: "Send a new code" }));
    await waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ path: "/api/account/email", body: { email: "ada.new@gmail.com" } }),
    );
  });
});

describe("the password", () => {
  it("asks the current one, then a long enough new one, then says the other devices are signed out", async () => {
    const sent = server({ "POST /api/account/password": () => new Response(JSON.stringify({ changed: true })) });
    render(<PasswordPanel avoid={["ada@gmail.com"]} />);
    fireEvent.click(screen.getByRole("button", { name: /Change your password/ }));
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(await within(sheet()).findByText("Type your current password.")).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Current password"), { target: { value: "old-password-1" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    fireEvent.change(within(sheet()).getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Change password" }));
    expect(await within(sheet()).findByText(/Use at least \d+ characters/)).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.change(within(sheet()).getByLabelText("New password"), { target: { value: "sunrise-poultry-9" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Change password" }));
    await waitFor(() =>
      expect(toast.success.mock.calls[0]?.[0]).toBe("Password changed. You're signed out everywhere else."),
    );
    expect(sent[0].body).toEqual({ current: "old-password-1", next: "sunrise-poultry-9" });
  });

  it("takes a wrong current password back to its question", async () => {
    server({
      "POST /api/account/password": fail(401, "wrong_password", "That isn't your current password.", "current"),
    });
    render(<PasswordPanel avoid={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Change your password/ }));
    fireEvent.change(within(sheet()).getByLabelText("Current password"), { target: { value: "nope" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    fireEvent.change(within(sheet()).getByLabelText("New password"), { target: { value: "sunrise-poultry-9" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Change password" }));
    expect(await within(sheet()).findByText("That isn't your current password.")).toBeTruthy();
    expect(within(sheet()).getByLabelText("Current password")).toBeTruthy();
  });
});
