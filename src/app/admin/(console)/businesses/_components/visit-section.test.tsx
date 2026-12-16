// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LookAsButton, type Visit, VisitsPanel } from "./visit-section";
import { ConsoleProvider } from "../../../_components/console-context";
import { VisitBanner } from "@/components/kit/visit-banner";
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
  vi.restoreAllMocks();
});

function server(reply: unknown = { link: "https://app.fowlex.com/api/auth/visit?token=t" }) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push({ method: init?.method ?? "GET", path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(reply), { status: init?.method === "POST" ? 201 : 200 });
    }),
  );
  return sent;
}

const look = (role: AdminRole, onStarted = vi.fn(), ownerName: string | null = "Chika Eze") =>
  render(
    <ConsoleProvider role={role}>
      <LookAsButton
        base="/api/businesses/b1"
        businessName="Harbour Birds"
        ownerName={ownerName}
        onStarted={onStarted}
      />
    </ConsoleProvider>,
  );
const sheet = () => screen.getByRole("dialog");
const REASON = "Owner can't find last week's invoices";

describe("looking as a business, from the console (plan step 7.4)", () => {
  it("says what happens, asks why, and opens the app read-only in a new tab", async () => {
    const sent = server();
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    const onStarted = vi.fn();
    look("support", onStarted);
    fireEvent.click(screen.getByRole("button", { name: "Look as this business" }));
    expect(within(sheet()).getByText(/Read-only: nothing you do there can be saved/)).toBeTruthy();
    expect(within(sheet()).getByText(/It ends in an hour/)).toBeTruthy();
    expect(within(sheet()).getByText(/The owner sees in their activity that Fowlex looked, and why/)).toBeTruthy();
    // Support can't ask to change things: it's locked, and says who can.
    const toggle = within(sheet()).getByRole("switch", { name: "Let me change things" });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(within(sheet()).getByText("Super admin can do this. You're Support.")).toBeTruthy();

    fireEvent.change(within(sheet()).getByLabelText("Why are you looking?"), { target: { value: REASON } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Open, read-only" }));
    await waitFor(() =>
      expect(opened).toHaveBeenCalledWith("https://app.fowlex.com/api/auth/visit?token=t", "_blank", "noopener"),
    );
    expect(sent).toEqual([
      { method: "POST", path: "/api/businesses/b1/visit", body: { reason: REASON, write: false } },
    ]);
    expect(onStarted).toHaveBeenCalled();
  });

  it("lets a super admin ask to change things, and says so", async () => {
    const sent = server();
    vi.spyOn(window, "open").mockImplementation(() => null);
    look("super_admin");
    fireEvent.click(screen.getByRole("button", { name: "Look as this business" }));
    fireEvent.click(within(sheet()).getByRole("switch", { name: "Let me change things" }));
    expect(within(sheet()).getByText(/You can change things\./)).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Why are you looking?"), { target: { value: REASON } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Open, able to change things" }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ reason: REASON, write: true }));
    // Closing starts afresh: read-only again.
    fireEvent.click(screen.getByRole("button", { name: "Look as this business" }));
    expect(within(sheet()).getByRole("button", { name: "Open, read-only" })).toBeTruthy();
  });

  it("isn't offered to a role that can't look, and is locked with no owner to look as", () => {
    look("billing");
    expect(screen.queryByRole("button", { name: "Look as this business" })).toBeNull();
    cleanup();
    look("support", vi.fn(), null);
    expect(screen.getByRole("button", { name: "Look as this business" }).getAttribute("aria-disabled")).toBe("true");
  });
});

describe("the visits panel", () => {
  const visits: Visit[] = [
    {
      id: "v2",
      adminName: "Ada Obi",
      reason: REASON,
      write: false,
      startedAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      endedAt: null,
    },
    {
      id: "v1",
      adminName: "Bola Ade",
      reason: "Fixed a wrong batch date for the owner",
      write: true,
      startedAt: "2026-12-01T09:00:00.000Z",
      endsAt: "2026-12-01T10:00:00.000Z",
      endedAt: "2026-12-01T09:20:00.000Z",
    },
  ];

  it("lists who looked and why, and ends the ones still on", async () => {
    const sent = server({ ended: 1 });
    const onChange = vi.fn();
    render(
      <ConsoleProvider role="support">
        <VisitsPanel base="/api/businesses/b1" visits={visits} onChange={onChange} />
      </ConsoleProvider>,
    );
    const panel = within(screen.getByRole("region", { name: "Visits by Fowlex" }));
    expect(panel.getByText(REASON)).toBeTruthy();
    expect(panel.getByText("On now")).toBeTruthy();
    expect(panel.getByText("Could change")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "End the visit now" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(sent).toEqual([{ method: "DELETE", path: "/api/businesses/b1/visit", body: undefined }]);
  });

  it("says when nobody has looked, and offers nothing to end", () => {
    render(
      <ConsoleProvider role="support">
        <VisitsPanel base="/api/businesses/b1" visits={[]} onChange={vi.fn()} />
      </ConsoleProvider>,
    );
    expect(screen.getByText("Nobody from Fowlex has looked as this business.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("counts several visits still on", () => {
    render(
      <ConsoleProvider role="super_admin">
        <VisitsPanel base="/api/businesses/b1" visits={[visits[0], { ...visits[0], id: "v3" }]} onChange={vi.fn()} />
      </ConsoleProvider>,
    );
    expect(screen.getByRole("button", { name: "End 2 visits now" })).toBeTruthy();
  });
});

describe("the app's visit banner", () => {
  it("says who from Fowlex is looking, how, and until when, and ends the visit", async () => {
    const sent = server({ ended: true });
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, href: "https://app.fowlex.com/", assign });
    render(<VisitBanner byName="Ada Obi" readOnly endsAt="2026-12-16T11:05:00.000Z" />);
    expect(screen.getByRole("status").textContent).toMatch(
      /Ada Obi from Fowlex is looking at this business to help, read-only, until 12:05\./,
    );
    fireEvent.click(screen.getByRole("button", { name: "End visit" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://app.fowlex.com/auth/login?reason=visit_ended"));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/auth/visit/end" });
    cleanup();
    render(<VisitBanner byName="Ada Obi" readOnly={false} endsAt="2026-12-16T11:05:00.000Z" />);
    expect(screen.getByRole("status").textContent).toMatch(/able to change things/);
  });
});
