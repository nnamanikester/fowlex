// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SiteHome from "./page";

describe("the site's home", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("says what Fowlex is, then walks a day on the farm in order", () => {
    render(<SiteHome />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Every bird, bag and naira, counted.");
    const day = screen.getByRole("heading", { name: "A day on the farm, kept for you" }).closest("section")!;
    expect(
      within(day)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["Log the morning", "Know what's in the store", "Sell 200 birds", "See where the money went"]);
    expect(Array.from(day.querySelectorAll("time")).map((t) => t.textContent)).toEqual([
      "6:30",
      "11:00",
      "15:00",
      "20:00",
    ]);
    // Each hour shows the real screen, described for someone who can't see it.
    for (const alt of ["The daily log", "The store's stock list", "Sell now", "The overview"])
      expect(screen.getByAltText(new RegExp(`^${alt}`))).toBeTruthy();
  });

  it("shows what one sale records without typing it twice", () => {
    render(<SiteHome />);
    const band = screen.getByRole("heading", { name: "Do it once. Fowlex records the rest." }).closest("section")!;
    expect(within(band).getAllByRole("listitem")).toHaveLength(5);
    expect(within(band).getByText("The payment lands in your wallet.")).toBeTruthy();
  });

  it("leads into the app's sign-up and to the prices", () => {
    vi.stubEnv("APP_URL", "https://dev.fowlex.com/");
    render(<SiteHome />);
    const starts = screen.getAllByRole("link", { name: "Start free" });
    expect(starts).toHaveLength(2);
    for (const link of starts) expect(link.getAttribute("href")).toBe("https://dev.fowlex.com/auth/signup");
    for (const link of screen.getAllByRole("link", { name: "See prices" }))
      expect(link.getAttribute("href")).toBe("/pricing");
  });
});
