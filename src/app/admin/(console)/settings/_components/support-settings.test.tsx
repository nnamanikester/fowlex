// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SlaSettings, SupportSettings } from "./support-settings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(answer: (c: Call) => Response | undefined = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      return (
        answer(c) ??
        new Response(
          JSON.stringify({
            targets:
              c.method === "PATCH" ? { ...c.body, reason: undefined } : { urgent: 1, high: 4, normal: 8, low: 24 },
          }),
        )
      );
    }),
  );
  return calls;
}

describe("reply targets", () => {
  it("shows the hours per priority, asks why once one changes, and saves them", async () => {
    const calls = api();
    render(<SlaSettings />);
    const urgent = (await screen.findByLabelText("Urgent (hours)")) as HTMLInputElement;
    expect(urgent.value).toBe("1");
    expect(screen.queryByLabelText("Why")).toBeNull();
    expect((screen.getByRole("button", { name: "Save reply targets" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(urgent, { target: { value: "0.5h" } });
    expect(urgent.value).toBe("0.5");
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Farms need faster answers" } });
    fireEvent.click(screen.getByRole("button", { name: "Save reply targets" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({
      method: "PATCH",
      body: { urgent: 0.5, high: 4, normal: 8, low: 24, reason: "Farms need faster answers" },
    });
    expect(screen.queryByLabelText("Why")).toBeNull();
  });

  it("shows a refusal against its field, or on its own, and a failure to load", async () => {
    api((c) =>
      c.method === "PATCH"
        ? new Response(
            JSON.stringify({ error: { code: "invalid", message: "Enter hours from 0.25 to 720.", field: "high" } }),
            {
              status: 400,
            },
          )
        : undefined,
    );
    render(<SlaSettings />);
    fireEvent.change(await screen.findByLabelText("High (hours)"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: "Save reply targets" }));
    expect(await screen.findByText("Enter hours from 0.25 to 720.")).toBeTruthy();
    cleanup();
    api((c) =>
      c.method === "PATCH"
        ? new Response(JSON.stringify({ error: { code: "busy", message: "Try again." } }), { status: 500 })
        : undefined,
    );
    render(<SlaSettings />);
    fireEvent.change(await screen.findByLabelText("Low (hours)"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save reply targets" }));
    expect(await screen.findByText("Try again.")).toBeTruthy();
    cleanup();
    api(() => new Response(JSON.stringify({ error: { code: "forbidden", message: "Not for you." } }), { status: 403 }));
    render(<SlaSettings />);
    await waitFor(() => expect(screen.getByText("Not for you.")).toBeTruthy());
  });
});

describe("support contacts", () => {
  it("asks why once a contact changes, saves with it, and tells the page there are changes", async () => {
    const calls: { method: string; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init: RequestInit = {}) => {
        calls.push({ method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
        return new Response(
          JSON.stringify({
            contacts: init.method === "PATCH" ? { whatsapp: "2348000000000", email: "" } : { whatsapp: "", email: "" },
          }),
        );
      }),
    );
    const dirty = vi.fn();
    render(<SupportSettings onDirty={dirty} />);
    const phone = await screen.findByLabelText("WhatsApp number");
    expect(screen.queryByLabelText("Why")).toBeNull();
    expect((screen.getByRole("button", { name: "Save support contacts" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(phone, { target: { value: "+234 800 000 0000" } });
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Support has a line now" } });
    fireEvent.click(screen.getByRole("button", { name: "Save support contacts" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(calls.at(-1)).toEqual({
      method: "PATCH",
      body: { whatsapp: "+234 800 000 0000", email: "", reason: "Support has a line now" },
    });
  });
});
