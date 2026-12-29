// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthenticatorPanel, NamePanel, PasswordPanel } from "./staff-account";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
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

function server(answers: Record<string, unknown> = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const answer = answers[`${method} ${path}`];
      return answer === undefined ? new Response(null, { status: 204 }) : new Response(JSON.stringify(answer));
    }),
  );
  return sent;
}

describe("the console's My account", () => {
  it("saves the name", async () => {
    const sent = server({ "PATCH /api/me/account": { name: "Ada Eze" } });
    render(<NamePanel name="Ada Obi" />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada Eze" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0].body).toEqual({ name: "Ada Eze" });
  });

  it("changes the password with the current one and 12 characters", async () => {
    const sent = server({ "POST /api/me/password": { changed: true } });
    render(<PasswordPanel />);
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old-staff-password" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    expect((screen.getByRole("button", { name: "Change password" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "a-long-new-staff-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ current: "old-staff-password", next: "a-long-new-staff-pass" });
  });

  it("sets up an authenticator app, and makes new recovery codes with the password", async () => {
    const sent = server({
      "POST /api/me/authenticator": { secret: "JBSWY3DPEHPK3PXP", qr: { size: 21, path: "M0 0h1v1H0z" } },
      "POST /api/me/recovery-codes": { recoveryCodes: ["abcde-fghjk"] },
    });
    render(<AuthenticatorPanel on={false} recoveryCodesLeft={3} />);
    expect(screen.getByText(/3 recovery codes left/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set up" }));
    fireEvent.change(await screen.findByLabelText("Code from the app"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() =>
      expect(sent).toContainEqual({ method: "POST", path: "/api/me/authenticator/confirm", body: { code: "123456" } }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Make new recovery codes" }));
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "a-long-staff-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Make new codes" }));
    expect(await screen.findByText("abcde-fghjk")).toBeTruthy();
  });

  it("removes the app with the password", async () => {
    const sent = server();
    render(<AuthenticatorPanel on recoveryCodesLeft={10} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "a-long-staff-password" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" }).at(-1)!);
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: "DELETE",
        path: "/api/me/authenticator",
        body: { password: "a-long-staff-password" },
      }),
    );
  });
});
