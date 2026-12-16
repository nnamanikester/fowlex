// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StandingSection } from "./standing-section";
import { ConsoleProvider } from "../../../_components/console-context";
import type { AdminRole } from "@/lib/admin/permissions";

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
  const sent: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ path, body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response("{}");
    }),
  );
  return sent;
}

const show = (role: AdminRole, props: Partial<React.ComponentProps<typeof StandingSection>> = {}, onChange = vi.fn()) =>
  render(
    <ConsoleProvider role={role}>
      <StandingSection
        base="/api/businesses/b1"
        businessName="Harbour Birds"
        status="active"
        suspension={null}
        deletionOpen={false}
        onChange={onChange}
        {...props}
      />
    </ConsoleProvider>,
  );
const sheet = () => screen.getByRole("dialog");
const REASON = "Reported for card fraud by Paystack";

describe("suspend, restore and delete, from a business's page (plan step 7.5)", () => {
  it("suspends with a reason, saying what happens first", async () => {
    const sent = server();
    const onChange = vi.fn();
    show("super_admin", {}, onChange);
    fireEvent.click(screen.getByRole("button", { name: "Suspend Harbour Birds" }));
    expect(within(sheet()).getByText(/nobody can sign in until it's restored/)).toBeTruthy();
    expect(within(sheet()).getByText(/Nothing is deleted/)).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: REASON } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Suspend Harbour Birds" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(sent).toEqual([{ path: "/api/businesses/b1/suspension", body: { action: "suspend", reason: REASON } }]);
  });

  it("shows why it's suspended, and restores it", async () => {
    const sent = server();
    show("super_admin", {
      status: "suspended",
      suspension: { at: "2026-12-16T09:00:00.000Z", byName: "Ada Obi", reason: REASON },
    });
    expect(screen.getByText(`Suspended 16 Dec 2026 by Ada Obi: ${REASON}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore Harbour Birds" }));
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Paystack cleared the account" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Restore Harbour Birds" }));
    await waitFor(() =>
      expect(sent[0]).toEqual({
        path: "/api/businesses/b1/suspension",
        body: { action: "restore", reason: "Paystack cleared the account" },
      }),
    );
  });

  it("deletes only with the name typed, after thirty days", async () => {
    const sent = server();
    show("super_admin");
    fireEvent.click(screen.getByRole("button", { name: "Delete its data" }));
    expect(within(sheet()).getByText(/deleted in 30 days/)).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "The owner asked in writing" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Schedule the deletion" }));
    expect(sent).toEqual([]);
    fireEvent.change(within(sheet()).getByLabelText(/to confirm/), { target: { value: "Harbour Birds" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Schedule the deletion" }));
    await waitFor(() =>
      expect(sent[0]).toEqual({
        path: "/api/businesses/b1/deletion",
        body: { action: "request", reason: "The owner asked in writing", confirmName: "Harbour Birds" },
      }),
    );
  });

  it("shows each role only what it may do, and locks what can't be done now", () => {
    show("support");
    expect(screen.queryByRole("region", { name: "Suspend or delete" })).toBeNull();
    cleanup();
    show("super_admin", { status: "closed", deletionOpen: true });
    expect(screen.getByRole("button", { name: /Suspend Harbour Birds/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: /Delete its data/ }).getAttribute("aria-disabled")).toBe("true");
  });
});
