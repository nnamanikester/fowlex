// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PaymentDueBanner, ReadOnlyBanner } from "./read-only-banner";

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

describe("the payment-due banner", () => {
  it("says when the card is tried again, with the way to pay for an owner", () => {
    render(
      <PaymentDueBanner
        canPay
        due={{ status: "past_due", nextRetryAt: "2027-03-15T23:00:00.000Z", graceEndsAt: null }}
      />,
    );
    const banner = screen.getByRole("status", { name: "Payment due" });
    expect(banner.textContent).toContain("didn't go through");
    expect(banner.textContent).toContain("try the card again on 16 Mar");
    expect(screen.getByRole("link", { name: "Pay now" }).getAttribute("href")).toBe("/settings/billing");
  });

  it("in grace, says the day it turns read-only; anyone else is told an owner can pay", () => {
    render(
      <PaymentDueBanner
        canPay={false}
        due={{ status: "grace", nextRetryAt: null, graceEndsAt: "2027-03-26T23:00:00.000Z" }}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("Read-only from 27 Mar");
    expect(screen.getByRole("status").textContent).toContain("An owner can pay.");
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
    render(<PaymentDueBanner canPay due={{ status: "grace", nextRetryAt: null, graceEndsAt: null }} />);
    expect(screen.getByRole("status").textContent).toContain("Read-only soon");
    cleanup();
    render(<PaymentDueBanner canPay due={{ status: "past_due", nextRetryAt: null, graceEndsAt: null }} />);
    expect(screen.getByRole("status").textContent).not.toContain("try the card");
  });
});
