// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type SpendProps, useSpending } from "./expenses-board";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
afterEach(cleanup);

const SPEND = {
  categories: [{ key: "transport", name: "Transport" }],
  suppliers: [],
  items: [],
  batches: [],
  today: "2026-12-02",
  canWrite: true,
  canPay: false,
} as unknown as SpendProps;

function Spending({ start }: { start: Parameters<ReturnType<typeof useSpending>["spend"]>[0] }) {
  const { spend, sheets } = useSpending(SPEND);
  return (
    <>
      <button type="button" onClick={() => spend(start)}>
        Start
      </button>
      {sheets}
    </>
  );
}

describe("spending on equipment", () => {
  it("opens the equipment flow from Spend money's Equipment, and from Buy equipment", () => {
    render(<Spending start={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: /^Equipment/ }));
    expect(screen.getByRole("heading", { name: "What did you buy?" })).toBeTruthy();
    cleanup();

    render(<Spending start={{ kind: "other", category: "equipment" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("heading", { name: "What did you buy?" })).toBeTruthy();
  });

  it("still hands several things at once to the full form", () => {
    render(<Spending start={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: /Use the full form/ }));
    expect(screen.queryByRole("heading", { name: "What did you buy?" })).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
