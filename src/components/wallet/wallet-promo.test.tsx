// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WalletPromo } from "./wallet-promo";

afterEach(cleanup);

describe("the card for a business that records payments by hand", () => {
  it("says what online payments and the wallet add, and links an owner to the plans", () => {
    render(<WalletPromo canChangePlan />);
    const card = screen.getByRole("region", { name: "Get paid online" });
    expect(card.textContent).toContain("the money lands in a Fowlex wallet");
    expect(within(card).getByRole("link", { name: "See the plans with online payments" }).getAttribute("href")).toBe(
      "/settings/billing?feature=online_payments",
    );
  });

  it("points anyone else to an owner", () => {
    render(<WalletPromo canChangePlan={false} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("An owner can add it from Billing.")).toBeTruthy();
  });
});
