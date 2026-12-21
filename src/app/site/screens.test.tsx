// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import Missing from "./[...missing]/page";
import SiteError from "./error";
import SiteNotFound from "./not-found";
import RootError from "../error";

const reported = vi.hoisted(() => vi.fn(async () => false));
vi.mock("@/lib/observability/report", () => ({ reportError: reported }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

afterEach(cleanup);

describe("when a site page goes wrong", () => {
  it("says it didn't load, reports it, and tries again on a tap", () => {
    const retry = vi.fn();
    const error = new Error("boom");
    render(<SiteError error={error} retry={retry} />);
    expect(screen.getByRole("alert").textContent).toContain("This page didn't load");
    expect(reported).toHaveBeenCalledWith(error);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("leads home or to us from an address the site doesn't have", () => {
    render(<SiteNotFound />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("We couldn't find that page");
    expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Talk to us" }).getAttribute("href")).toBe("/contact");
    expect(() => Missing()).toThrow("NEXT_NOT_FOUND");
  });
});

describe("the root's last error screen", () => {
  it("is plain words and a way to try again, reported", () => {
    const retry = vi.fn();
    const error = new Error("frame");
    render(<RootError error={error} retry={retry} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("This page didn't load");
    expect(reported).toHaveBeenCalledWith(error);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
