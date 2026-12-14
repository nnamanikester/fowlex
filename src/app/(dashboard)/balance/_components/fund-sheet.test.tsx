// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FundSheet } from "./fund-sheet";
import type { BalanceSummary } from "@/lib/balance/service";
import { WorkspaceProvider } from "@/lib/workspace";

const SUMMARY: BalanceSummary = {
  mode: "live",
  opened: true,
  paystackKobo: 0,
  fowlexKobo: 0,
  differenceKobo: 0,
  pending: 0,
  syncedAt: null,
  topUp: null,
};

afterEach(cleanup);
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

function sheet() {
  return (
    <FundSheet
      summary={SUMMARY}
      canSetTopUp
      canAddTestMoney={false}
      onClose={vi.fn()}
      onFunded={vi.fn()}
      onSaved={vi.fn()}
    />
  );
}

describe("funding the balance", () => {
  it("shows the top-up account's name as Paystack writes it for this business", () => {
    render(
      <WorkspaceProvider
        me={{ id: "u1", name: "Ada", email: "ada@greenacres.ng", role: "owner" }}
        farmName="Green Acres"
        batches={[]}
      >
        {sheet()}
      </WorkspaceProvider>,
    );
    expect(screen.getByLabelText("Account name").getAttribute("placeholder")).toBe("Paystack / Green Acres");
  });

  it("falls back to a plain example without a name", () => {
    render(sheet());
    expect(screen.getByLabelText("Account name").getAttribute("placeholder")).toBe("Paystack / your business");
  });
});
