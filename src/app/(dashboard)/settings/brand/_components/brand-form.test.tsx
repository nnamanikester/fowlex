// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BrandForm } from "./brand-form";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const colourFromLogo = vi.hoisted(() => vi.fn());
vi.mock("./logo-colour", () => ({ colourFromLogo }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const NONE = { primary: null, accent: null, theme: null };

/** A server that keeps what it's sent, tidied the way the real one does, or refuses with `refuse`. */
function server(refuse?: { status: number; error: { code: string; message: string; field?: string } }) {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/help/screens") return new Response(JSON.stringify({ screens: {} }));
      const body = JSON.parse(String(init?.body)) as Record<string, string>;
      sent.push(body);
      if (refuse) return new Response(JSON.stringify({ error: refuse.error }), { status: refuse.status });
      const tidy = (v: string) => (v ? `#${v.replace("#", "").toUpperCase()}` : null);
      return new Response(
        JSON.stringify({ primary: tidy(body.primary), accent: tidy(body.accent), theme: body.theme }),
        { status: 200 },
      );
    }),
  );
  return sent;
}

const preview = (name: string, part: string) =>
  within(screen.getAllByRole("figure", { name })[0]).getByText((_, el) => el?.getAttribute("data-part") === part);
const bg = (el: HTMLElement) => el.style.background;

beforeEach(() => {
  router.refresh.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  colourFromLogo.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sheet = () => screen.getByRole("dialog");
const open = () => fireEvent.click(screen.getByRole("button", { name: /Change your colours/ }));

describe("the Brand settings", () => {
  it("show the colours now, in Fowlex's own to start with", () => {
    server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    expect(screen.getByText("Fowlex's own colours")).toBeTruthy();
    // Fowlex's own look: the red band, the charcoal button.
    expect(bg(preview("Invoice", "band"))).toBe("rgb(186, 34, 52)");
    expect(bg(preview("Email", "button"))).toBe("rgb(14, 33, 42)");
  });

  it("choose their own main colour from a preset, no accent usually, and save it", async () => {
    const sent = server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    open();
    expect(within(sheet()).getByText("Step 1")).toBeTruthy();
    expect(within(sheet()).getByRole("button", { name: /Fowlex's own/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet()).getByRole("button", { name: /My own colours/ }));
    expect(within(sheet()).getByText("Step 2 of 4")).toBeTruthy();
    // Nothing chosen: it says so.
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(await within(sheet()).findByText("Choose a colour, or type its code.")).toBeTruthy();
    fireEvent.click(within(sheet()).getByRole("button", { name: "Forest #1F6F43" }));
    expect((within(sheet()).getByLabelText("Main colour") as HTMLInputElement).value).toBe("#1F6F43");
    expect(within(sheet()).getByText(/reads well as text/)).toBeTruthy();
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(within(sheet()).getByRole("button", { name: /No accent/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));

    // The preview, then the sentence.
    expect(bg(within(sheet()).getAllByText((_, el) => el?.getAttribute("data-part") === "band")[0])).toBe(
      "rgb(31, 111, 67)",
    );
    expect(sheet().querySelector("[data-confirm]")!.textContent).toBe(
      "Your invoices, emails, order page and portal use Forest (#1F6F43).",
    );
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Colours saved."));
    expect(sent).toEqual([{ primary: "#1F6F43", accent: "", theme: null }]);
    expect(router.refresh).toHaveBeenCalled();
    expect(bg(preview("Invoice", "band"))).toBe("rgb(31, 111, 67)");
  });

  it("warn about a colour too pale for text, and take an accent as typed", async () => {
    const sent = server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    open();
    fireEvent.click(within(sheet()).getByRole("button", { name: /My own colours/ }));
    fireEvent.change(within(sheet()).getByLabelText("Main colour"), { target: { value: "e0a526" } });
    const warning = within(sheet()).getByRole("note");
    expect(warning.textContent).toMatch(/light, so it's used for fills and accents only, never for text/);
    expect(warning.textContent).toMatch(/darker shade, #[0-9A-F]{6}/);
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    fireEvent.change(within(sheet()).getByLabelText("Accent"), { target: { value: "#12" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(await within(sheet()).findByText("Use a colour code like #1F6F43.")).toBeTruthy();
    fireEvent.change(within(sheet()).getByLabelText("Accent"), { target: { value: "#1F6F43" } });
    fireEvent.click(within(sheet()).getByRole("button", { name: /Next/ }));
    expect(sheet().querySelector("[data-confirm]")!.textContent).toBe(
      "Your invoices, emails, order page and portal use Gold (#E0A526) with Forest (#1F6F43) for small touches.",
    );
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(sent).toEqual([{ primary: "e0a526", accent: "#1F6F43", theme: null }]));
  });

  it("choose a ready theme in two taps, or go back to Fowlex's", async () => {
    const sent = server();
    render(
      <BrandForm initial={{ primary: "#5B2A6E", accent: null, theme: null }} name="Green Acres" logoUrl={null} />,
    );
    expect(screen.getByText("Your own: Plum (#5B2A6E)")).toBeTruthy();
    open();
    expect(within(sheet()).getByRole("button", { name: /My own colours/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet()).getByRole("button", { name: /Meadow/ }));
    expect(within(sheet()).getByText("Step 2 of 2")).toBeTruthy();
    expect(sheet().querySelector("[data-confirm]")!.textContent).toBe(
      "Your invoices, emails, order page and portal use the Meadow theme.",
    );
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(sent).toEqual([{ primary: "#1F6F43", accent: "#E0A526", theme: "meadow" }]));
    expect(screen.getByText("The Meadow theme")).toBeTruthy();

    open();
    fireEvent.click(within(sheet()).getByRole("button", { name: /Fowlex's own/ }));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(sent[1]).toEqual({ primary: "", accent: "", theme: null }));
  });

  it("take the colour in their logo, or say when there isn't one", async () => {
    server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl="https://cdn.example.com/logo.png" />);
    open();
    fireEvent.click(within(sheet()).getByRole("button", { name: /My own colours/ }));
    colourFromLogo.mockResolvedValueOnce("#1D3F6E").mockResolvedValueOnce(null);
    fireEvent.click(within(sheet()).getByRole("button", { name: /Take it from my logo/ }));
    expect(await within(sheet()).findByText("Your logo's main colour is #1D3F6E.")).toBeTruthy();
    expect(colourFromLogo).toHaveBeenCalledWith("https://cdn.example.com/logo.png");
    expect((within(sheet()).getByLabelText("Main colour") as HTMLInputElement).value).toBe("#1D3F6E");
    fireEvent.click(within(sheet()).getByRole("button", { name: /Take it from my logo/ }));
    expect(await within(sheet()).findByText(/couldn't find a colour in your logo/)).toBeTruthy();
    expect((within(sheet()).getByLabelText("Main colour") as HTMLInputElement).value).toBe("#1D3F6E");
  });

  it("show the server's refusal on the last step", async () => {
    server({ status: 403, error: { code: "not_in_plan", message: "Your plan doesn't include your own colours." } });
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    open();
    fireEvent.click(within(sheet()).getByRole("button", { name: /Harbour/ }));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Save colours" }));
    expect((await within(sheet()).findByRole("alert")).textContent).toBe("Your plan doesn't include your own colours.");
  });

  it("take a colour from the system picker beside the code", () => {
    server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    open();
    fireEvent.click(within(sheet()).getByRole("button", { name: /My own colours/ }));
    const picker = sheet().querySelector('input[type="color"]') as HTMLInputElement;
    fireEvent.change(picker, { target: { value: "#2952a3" } });
    expect((within(sheet()).getByLabelText("Main colour") as HTMLInputElement).value).toBe("#2952A3");
  });
});
