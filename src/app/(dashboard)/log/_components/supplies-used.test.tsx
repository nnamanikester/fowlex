// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SuppliesUsed } from "./log-form";

afterEach(cleanup);

const stock = [
  { id: "a".repeat(24), name: "Wood shavings", unit: "bag", category: "litter", onHand: 10, logDaily: true },
  { id: "b".repeat(24), name: "Virkon", unit: "sachet", category: "disinfectant", onHand: 4 },
];

function Harness({ onChange }: { onChange: (v: unknown) => void }) {
  const [supplies, setSupplies] = React.useState<{ itemId: string; quantity: number }[]>([]);
  return (
    <SuppliesUsed
      stock={stock}
      supplies={supplies}
      onChange={(next) => {
        setSupplies(next);
        onChange(next);
      }}
      over=""
    />
  );
}

describe("SuppliesUsed", () => {
  it("adds a row for each thing in the store, then says to add more to the store", () => {
    render(<Harness onChange={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Add something used" }));
    fireEvent.click(screen.getByRole("button", { name: "Add something used" }));
    expect(screen.queryByRole("button", { name: "Add something used" })).toBeNull();
    expect(screen.getByText(/That's everything in the store/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add it to the store" }).getAttribute("href")).toBe("/inventory");
    fireEvent.click(screen.getByRole("button", { name: "Remove thing used 2" }));
    expect(screen.getByRole("button", { name: "Add something used" })).toBeTruthy();
  });

  it("keeps a half-filled row, so the log can say what's missing", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Add something used" }));
    fireEvent.change(screen.getByLabelText("How much of thing 1"), { target: { value: "3" } });
    // An amount with no thing chosen stays in, as a thing of "" for validation to flag.
    expect(onChange).toHaveBeenLastCalledWith([{ itemId: "", quantity: 3 }]);
    fireEvent.change(screen.getByLabelText("How much of thing 1"), { target: { value: "" } });
    // Emptied again: it drops out.
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
