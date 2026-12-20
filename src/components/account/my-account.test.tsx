// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailPanel, PasswordPanel, type ProfileData, ProfilePanel } from "./my-account";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const toast = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/upload-client", () => ({ shrinkImage: async (f: File) => f }));

afterEach(() => {
  cleanup();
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
const PROFILE: ProfileData = { name: "Ada Obi", email: "ada@gmail.com", phone: "+2348031234567", photoAt: null, pendingEmail: null };

describe("the profile", () => {
  it("saves the name and phone, and shows a refusal under its field", async () => {
    const sent = server({ "PATCH /api/account": fail(400, "invalid", "Enter a Nigerian phone number.", "phone") });
    render(<ProfilePanel profile={PROFILE} />);
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a Nigerian phone number.")).toBeTruthy();
    expect(sent[0]).toEqual({ method: "PATCH", path: "/api/account", body: { name: "Ada Obi", phone: "12" } });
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
    const sent = server({ "POST /api/account/email/confirm": () => new Response(JSON.stringify({ email: "ada.new@gmail.com" })) });
    render(<EmailPanel profile={PROFILE} />);
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "ada.new@gmail.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send a code" }));
    fireEvent.change(await screen.findByLabelText("Code sent to ada.new@gmail.com"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Change my email" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/api/account/email", { email: "ada.new@gmail.com" }],
      ["/api/account/email/confirm", { code: "123456" }],
    ]);
  });

  it("picks up a code already sent, and says when it's wrong", async () => {
    server({ "POST /api/account/email/confirm": fail(400, "wrong_code", "That code isn't right.", "code") });
    render(<EmailPanel profile={{ ...PROFILE, pendingEmail: "ada.new@gmail.com" }} />);
    fireEvent.change(screen.getByLabelText("Code sent to ada.new@gmail.com"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Change my email" }));
    expect(await screen.findByText("That code isn't right.")).toBeTruthy();
  });
});

describe("the password", () => {
  it("needs the current one and a long enough new one, then says the other devices are signed out", async () => {
    const sent = server({ "POST /api/account/password": () => new Response(JSON.stringify({ changed: true })) });
    render(<PasswordPanel avoid={["ada@gmail.com"]} />);
    const button = screen.getByRole("button", { name: "Change password" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-password-1" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "sunrise-poultry-9" } });
    fireEvent.click(button);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Password changed. You're signed out everywhere else."));
    expect(sent[0].body).toEqual({ current: "old-password-1", next: "sunrise-poultry-9" });
  });

  it("shows a wrong current password under it", async () => {
    server({ "POST /api/account/password": fail(401, "wrong_password", "That isn't your current password.", "current") });
    render(<PasswordPanel avoid={[]} />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "nope" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "sunrise-poultry-9" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("That isn't your current password.")).toBeTruthy();
  });
});
