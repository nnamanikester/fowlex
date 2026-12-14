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

const NONE = { primary: null, accent: null, theme: null };

/** A server that keeps what it's sent, tidied the way the real one does, or refuses with `refuse`. */
function server(refuse?: { status: number; error: { code: string; message: string; field?: string } }) {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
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
  within(screen.getByRole("figure", { name })).getByText((_, el) => el?.getAttribute("data-part") === part);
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

describe("the Brand settings", () => {
  it("start in Fowlex's colours, and a preset changes the preview and saves", async () => {
    const sent = server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    expect(screen.getByRole("radio", { name: /Fowlex/ }).getAttribute("aria-checked")).toBe("true");
    // Fowlex's own look: the red band, the charcoal button.
    expect(bg(preview("Invoice", "band"))).toBe("rgb(186, 34, 52)");
    expect(bg(preview("Email", "button"))).toBe("rgb(14, 33, 42)");
    expect(screen.queryByRole("button", { name: /Suggest from my logo/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Forest #1F6F43" }));
    expect(screen.getByRole("button", { name: "Forest #1F6F43" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText("Main colour") as HTMLInputElement).value).toBe("#1F6F43");
    expect(bg(preview("Invoice", "band"))).toBe("rgb(31, 111, 67)");
    expect(bg(preview("Email", "button"))).toBe("rgb(31, 111, 67)");
    expect(preview("Email", "button").style.color).toBe("rgb(255, 255, 255)");
    expect(bg(preview("Order page", "header"))).toBe("rgb(31, 111, 67)");
    expect(screen.getByText(/reads well as text/)).toBeTruthy();
    expect(screen.getByText("You have unsaved changes.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Colours saved."));
    expect(sent).toEqual([{ primary: "#1F6F43", accent: "", theme: null }]);
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByText("You have unsaved changes.")).toBeNull();
  });

  it("warn as they type a colour too pale for text, and keep text in a darker shade", async () => {
    const sent = server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    fireEvent.change(screen.getByLabelText("Main colour"), { target: { value: "e0a526" } });
    const warning = screen.getByRole("note");
    expect(warning.textContent).toMatch(/light, so it's used for fills and accents only, never for text/);
    expect(warning.textContent).toMatch(/darker shade, #[0-9A-F]{6}/);
    // Near-black on the gold button; the link in the darker shade, not the gold.
    expect(preview("Email", "button").style.color).toBe("rgb(14, 33, 42)");
    expect(preview("Email", "link").style.color).not.toBe("rgb(224, 165, 38)");
    // The order page's header carries white text, so it takes a deeper gold.
    expect(bg(preview("Order page", "header"))).not.toBe("rgb(224, 165, 38)");

    fireEvent.change(screen.getByLabelText("Accent (optional)"), { target: { value: "#1F6F43" } });
    fireEvent.click(screen.getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ primary: "e0a526", accent: "#1F6F43", theme: null });
  });

  it("say what's wrong with a code that isn't a colour, and don't send it", () => {
    const sent = server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    fireEvent.change(screen.getByLabelText("Main colour"), { target: { value: "#12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save colours" }));
    expect(screen.getByRole("alert").textContent).toBe("Use a colour code like #1F6F43.");
    expect(sent).toEqual([]);
    // The preview stays as it was meanwhile.
    expect(bg(preview("Invoice", "band"))).toBe("rgb(186, 34, 52)");
  });

  it("choose a ready theme's two colours, and go back to Fowlex's", async () => {
    const sent = server();
    render(
      <BrandForm initial={{ primary: "#5B2A6E", accent: null, theme: null }} name="Green Acres" logoUrl={null} />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /Meadow/ }));
    expect(screen.getByRole("radio", { name: /Meadow/ }).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("Accent (optional)") as HTMLInputElement).value).toBe("#E0A526");
    expect(bg(preview("Order page", "cta"))).not.toBe("rgb(186, 34, 52)");
    fireEvent.click(screen.getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(sent).toEqual([{ primary: "#1F6F43", accent: "#E0A526", theme: "meadow" }]));

    fireEvent.click(screen.getByRole("radio", { name: /Fowlex/ }));
    expect(bg(preview("Invoice", "band"))).toBe("rgb(186, 34, 52)");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(bg(preview("Invoice", "band"))).toBe("rgb(31, 111, 67)");
  });

  it("suggest the colour in their logo, or say when there isn't one", async () => {
    server();
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl="https://cdn.example.com/logo.png" />);
    colourFromLogo.mockResolvedValueOnce("#1D3F6E").mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole("button", { name: /Suggest from my logo/ }));
    expect(await screen.findByText("Your logo's main colour is #1D3F6E.")).toBeTruthy();
    expect(colourFromLogo).toHaveBeenCalledWith("https://cdn.example.com/logo.png");
    expect((screen.getByLabelText("Main colour") as HTMLInputElement).value).toBe("#1D3F6E");
    fireEvent.click(screen.getByRole("button", { name: /Suggest from my logo/ }));
    expect(await screen.findByText(/couldn't find a colour in your logo/)).toBeTruthy();
    expect((screen.getByLabelText("Main colour") as HTMLInputElement).value).toBe("#1D3F6E");
  });

  it("show the server's refusal on the field it names, or as a message", async () => {
    server({ status: 400, error: { code: "invalid_brand", message: "Choose a main colour first.", field: "accent" } });
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Teal #0F766E" }));
    fireEvent.click(screen.getByRole("button", { name: "Save colours" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a main colour first.");
    cleanup();

    server({ status: 403, error: { code: "not_in_plan", message: "Your plan doesn't include your own colours." } });
    render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Teal #0F766E" }));
    fireEvent.click(screen.getByRole("button", { name: "Save colours" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Your plan doesn't include your own colours."));
  });

  it("take a colour from the system picker beside the code", () => {
    server();
    const { container } = render(<BrandForm initial={NONE} name="Green Acres" logoUrl={null} />);
    const picker = container.querySelector('input[type="color"]') as HTMLInputElement;
    fireEvent.change(picker, { target: { value: "#2952a3" } });
    expect((screen.getByLabelText("Main colour") as HTMLInputElement).value).toBe("#2952A3");
  });
});
