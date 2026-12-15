import { describe, expect, it, vi } from "vitest";

import BalancePage from "./page";

const redirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw new Error(`redirect ${to}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect }));

describe("the farm's old Paystack balance page", () => {
  it("is gone: its address goes to Finance, where the wallet is", () => {
    expect(() => BalancePage()).toThrow("redirect /finance");
    expect(redirect).toHaveBeenCalledWith("/finance");
  });
});
