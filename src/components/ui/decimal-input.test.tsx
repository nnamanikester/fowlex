// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DecimalInput } from "./decimal-input";

afterEach(cleanup);

function Weight({ start = null as number | null, onValue = vi.fn() }) {
  const [value, setValue] = React.useState<number | null>(start);
  return (
    <>
      <label htmlFor="w">Weight (kg)</label>
      <DecimalInput
        id="w"
        value={value}
        onValueChange={(n) => {
          setValue(n);
          onValue(n);
        }}
      />
      <button type="button" onClick={() => setValue(2.5)}>
        Load
      </button>
    </>
  );
}

describe("DecimalInput", () => {
  it("takes a comma as the decimal point, and never loses a point while typing", () => {
    const onValue = vi.fn();
    render(<Weight onValue={onValue} />);
    const box = screen.getByLabelText("Weight (kg)") as HTMLInputElement;
    expect(box.inputMode).toBe("decimal");
    fireEvent.change(box, { target: { value: "1," } });
    expect(box.value).toBe("1.");
    expect(onValue).toHaveBeenLastCalledWith(1);
    fireEvent.change(box, { target: { value: "1.8" } });
    expect(onValue).toHaveBeenLastCalledWith(1.8);
    fireEvent.change(box, { target: { value: "87." } });
    expect(box.value).toBe("87.");
    fireEvent.change(box, { target: { value: "" } });
    expect(onValue).toHaveBeenLastCalledWith(null);
  });

  it("shows a value set from outside, and a loaded one", () => {
    render(<Weight start={1.25} />);
    const box = screen.getByLabelText("Weight (kg)") as HTMLInputElement;
    expect(box.value).toBe("1.25");
    fireEvent.click(screen.getByRole("button", { name: "Load" }));
    expect(box.value).toBe("2.5");
  });
});
