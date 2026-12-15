// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type DeletionData, DeletionSection } from "./deletion-section";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// jsdom has no <dialog> methods: open and close it as a browser would.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const DUE: DeletionData = {
  id: "d1",
  status: "due",
  readOnlySince: "2026-01-10T09:00:00.000Z",
  scheduledFor: "2027-02-10T09:00:00.000Z",
  note: "",
  doneAt: null,
  deleted: null,
};

function server(reply: () => Response = () => new Response(JSON.stringify({ status: "done" }))) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return reply();
    }),
  );
  return sent;
}

describe("a business's data deletion in the console", () => {
  it("confirms only with the name typed and a reason", async () => {
    const sent = server();
    const onChange = vi.fn(async () => {});
    render(
      <DeletionSection
        path="/api/businesses/b1"
        businessName="Harbour Birds"
        deletion={DUE}
        canDelete
        canSuspend
        onChange={onChange}
      />,
    );
    const panel = screen.getByRole("region", { name: "Data deletion" });
    expect(within(panel).getByText("Waiting for confirmation")).toBeTruthy();
    expect(panel.textContent).toContain("Read-only since 10 Jan 2026.");
    fireEvent.click(within(panel).getByRole("button", { name: "Delete the data" }));
    const dialog = screen.getByRole("dialog");
    const go = within(dialog).getByRole("button", { name: "Delete the data" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Type Harbour Birds to confirm"), {
      target: { value: "Harbour Birds" },
    });
    fireEvent.change(within(dialog).getByLabelText("Why"), { target: { value: "Kept a year, as agreed" } });
    fireEvent.click(go);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(sent).toEqual([{ action: "confirm", reason: "Kept a year, as agreed", confirmName: "Harbour Birds" }]);
  });

  it("pauses, resumes and stops with a reason; a refusal shows; read-only staff see it only", async () => {
    const sent = server();
    const { rerender } = render(
      <DeletionSection
        path="/api/businesses/b1"
        businessName="Harbour Birds"
        deletion={{ ...DUE, status: "scheduled" }}
        canDelete
        canSuspend
        onChange={async () => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Delete the data" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "They asked for time" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ action: "pause", reason: "They asked for time" });
    rerender(
      <DeletionSection
        path="/api/businesses/b1"
        businessName="Harbour Birds"
        deletion={{ ...DUE, status: "paused", note: "They asked for time" }}
        canDelete
        canSuspend
        onChange={async () => {}}
      />,
    );
    expect(screen.getByText("“They asked for time”")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Talked to them, go on" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Stop it" }));
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "They're coming back" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Stop it" }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]).toEqual({ action: "stop", reason: "They're coming back" });

    cleanup();
    server(
      () =>
        new Response(JSON.stringify({ error: { code: "not_due", message: "It changed a moment ago." } }), {
          status: 409,
        }),
    );
    render(
      <DeletionSection
        path="/api/businesses/b1"
        businessName="Harbour Birds"
        deletion={DUE}
        canDelete
        canSuspend={false}
        onChange={async () => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete the data" }));
    fireEvent.change(screen.getByLabelText("Type Harbour Birds to confirm"), { target: { value: "Harbour Birds" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete the data" }));
    expect(await screen.findByText("It changed a moment ago.")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));

    cleanup();
    render(
      <DeletionSection
        path="/api/businesses/b1"
        businessName="Harbour Birds"
        deletion={{ ...DUE, status: "done", doneAt: "2027-02-12T09:00:00.000Z", deleted: { customers: 3, farms: 1 } }}
        canDelete={false}
        canSuspend={false}
        onChange={async () => {}}
      />,
    );
    expect(screen.getByText("Deleted")).toBeTruthy();
    expect(screen.getByText(/Its data was deleted on 12 Feb 2027/)).toBeTruthy();
    expect(screen.getByText("Records deleted: customers 3, farms 1")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
