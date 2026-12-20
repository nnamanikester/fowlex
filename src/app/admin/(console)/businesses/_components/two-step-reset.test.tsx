// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TwoStepReset } from "./two-step-reset";
import { ConsoleProvider } from "../../../_components/console-context";
import type { AdminRole } from "@/lib/admin/permissions";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function server() {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(null, { status: 204 });
    }),
  );
  return sent;
}
const show = (role: AdminRole, onDone = vi.fn()) =>
  render(
    <ConsoleProvider role={role}>
      <TwoStepReset businessId="b1" person={{ id: "u1", name: "Chika Eze" }} onDone={onDone} />
    </ConsoleProvider>,
  );

describe("resetting a person's two-step from the console", () => {
  it("says what happens, asks why, and resets", async () => {
    const sent = server();
    const onDone = vi.fn();
    show("support", onDone);
    fireEvent.click(screen.getByRole("button", { name: "Reset two-step" }));
    expect(screen.getByText(/passkeys, authenticator app and backup codes stop working/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Why/), { target: { value: "Called in, checked her ID" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Reset two-step" }).at(-1)!);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent).toEqual([
      {
        method: "DELETE",
        path: "/api/businesses/b1/people/u1/two-step",
        body: { reason: "Called in, checked her ID" },
      },
    ]);
  });

  it("is locked for a role that can't answer support", () => {
    server();
    show("sales");
    fireEvent.click(screen.getByRole("button", { name: "Reset two-step" }));
    expect(screen.getByRole("button", { name: "Reset two-step" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByText(/stop working/)).toBeNull();
  });
});
