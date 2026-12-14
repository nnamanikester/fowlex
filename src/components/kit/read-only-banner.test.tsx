// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReadOnlyBanner } from "./read-only-banner";

afterEach(cleanup);

describe("the read-only banner", () => {
  it("tells an owner calmly that nothing is lost, with the way to pay", () => {
    render(<ReadOnlyBanner canPay />);
    const banner = screen.getByRole("status", { name: "Read-only" });
    expect(banner.textContent).toContain("Read-only until the subscription is paid.");
    expect(banner.textContent).toContain("Everything you recorded is here.");
    expect(screen.getByRole("link", { name: "Pay now" }).getAttribute("href")).toBe("/settings/billing");
  });

  it("tells anyone else that an owner can pay, with no link", () => {
    render(<ReadOnlyBanner canPay={false} />);
    expect(screen.getByRole("status").textContent).toContain("An owner can pay.");
    expect(screen.queryByRole("link")).toBeNull();
  });
});
