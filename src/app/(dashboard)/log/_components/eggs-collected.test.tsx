// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EggsCollected } from "./log-form";
import type { Eggs } from "@/lib/logs/rules";

afterEach(cleanup);

function Harness({ onChange, start = null }: { onChange: (v: Eggs | null) => void; start?: Eggs | null }) {
  const [eggs, setEggs] = React.useState<Eggs | null>(start);
  return (
    <EggsCollected
      eggs={eggs}
      onChange={(next) => {
        setEggs(next);
        onChange(next);
      }}
      error={eggs && eggs.cracked > eggs.collected ? "Too many cracked." : undefined}
    />
  );
}

describe("EggsCollected", () => {
  it("counts trays of 30 and loose eggs, cracked ones, and grades by size", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Trays"), { target: { value: "29" } });
    fireEvent.change(screen.getByLabelText("Loose eggs"), { target: { value: "12" } });
    expect(onChange).toHaveBeenLastCalledWith({ collected: 882, cracked: 0, sizes: null });
    expect(screen.getByText("29 trays and 12 eggs in all.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cracked"), { target: { value: "2" } });
    expect(screen.getByText("882 eggs · 880 good")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Graded by size"));
    fireEvent.change(screen.getByLabelText("Large"), { target: { value: "500" } });
    expect(onChange).toHaveBeenLastCalledWith({
      collected: 882,
      cracked: 2,
      sizes: { small: 0, medium: 0, large: 500, jumbo: 0 },
    });
    // Ungrading drops the sizes; clearing everything is no eggs.
    fireEvent.click(screen.getByLabelText("Graded by size"));
    expect(onChange).toHaveBeenLastCalledWith({ collected: 882, cracked: 2, sizes: null });
    fireEvent.change(screen.getByLabelText("Cracked"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Trays"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Loose eggs"), { target: { value: "x" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("opens an edited day as it was, and shows the error", () => {
    render(
      <Harness
        onChange={() => {}}
        start={{ collected: 30, cracked: 40, sizes: { small: 1, medium: 0, large: 0, jumbo: 0 } }}
      />,
    );
    expect((screen.getByLabelText("Trays") as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText("Small") as HTMLInputElement).value).toBe("1");
    expect(screen.getByRole("alert").textContent).toBe("Too many cracked.");
  });
});
