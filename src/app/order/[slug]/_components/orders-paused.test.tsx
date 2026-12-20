// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { OrdersPaused } from "./orders-paused";

afterEach(cleanup);

describe("the order page while orders are paused", () => {
  it("says plainly that it isn't taking orders, and how to order instead", () => {
    render(<OrdersPaused name="Green Acres" phone="0803 000 1111" />);
    expect(screen.getByRole("heading", { name: "Green Acres isn't taking orders here right now" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "0803 000 1111" }).getAttribute("href")).toBe("tel:08030001111");
    // Nothing about Fowlex's billing: that's between the farm and Fowlex.
    expect(document.body.textContent).not.toMatch(/subscription|Fowlex/i);
  });

  it("without a phone, just asks them to contact the farm", () => {
    render(<OrdersPaused name="Green Acres" />);
    expect(document.body.textContent).toContain("Please contact them directly to order.");
    expect(screen.queryByRole("link")).toBeNull();
  });
});
