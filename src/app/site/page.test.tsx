// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SiteHome from "./page";

describe("the site's home", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("says what Fowlex is and leads into the app to start or sign in", () => {
    vi.stubEnv("APP_URL", "https://dev.fowlex.com/");
    render(<SiteHome />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Run your poultry business in one place");
    expect(screen.getByRole("link", { name: "Start free" }).getAttribute("href")).toBe(
      "https://dev.fowlex.com/auth/signup",
    );
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(
      "https://dev.fowlex.com/auth/login",
    );
  });

  it("leads to app.fowlex.com when no app address is set", () => {
    vi.stubEnv("APP_URL", undefined);
    render(<SiteHome />);
    expect(screen.getByRole("link", { name: "Start free" }).getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/signup",
    );
  });
});
