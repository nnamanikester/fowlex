// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BagLevel } from "./bag-level";
import { Stepper } from "./stepper";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Bag({ start = null as number | null }) {
  const [value, setValue] = React.useState<number | null>(start);
  return <BagLevel id="bag" label="How full is the open bag now?" value={value} onChange={setValue} />;
}

describe("BagLevel", () => {
  it("asks for a level until one is set, then moves a sixteenth at a time with the buttons", () => {
    render(<Bag />);
    const bag = screen.getByRole("slider", { name: "How full is the open bag now?" });
    expect(bag.getAttribute("aria-valuetext")).toBe("Not set");
    expect(screen.getByText("Tap the bag to show how full it is")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More in the bag" }));
    expect(bag.getAttribute("aria-valuetext")).toBe("Full");
    fireEvent.click(screen.getByRole("button", { name: "Less in the bag" }));
    expect(bag.getAttribute("aria-valuetext")).toBe("Nearly full");
    fireEvent.click(screen.getByRole("button", { name: "Less in the bag" }));
    expect(bag.getAttribute("aria-valuenow")).toBe("0.875");
    expect(screen.getByText("Nearly full")).toBeTruthy();
  });

  it("takes the arrow keys, Home and End, and stops at empty and full", () => {
    render(<Bag start={0.25} />);
    const bag = screen.getByRole("slider");
    fireEvent.keyDown(bag, { key: "ArrowUp" });
    expect(bag.getAttribute("aria-valuetext")).toBe("About ¼ left");
    fireEvent.keyDown(bag, { key: "End" });
    fireEvent.keyDown(bag, { key: "ArrowRight" });
    expect(bag.getAttribute("aria-valuenow")).toBe("1");
    expect((screen.getByRole("button", { name: "More in the bag" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(bag, { key: "Home" });
    fireEvent.keyDown(bag, { key: "ArrowDown" });
    expect(bag.getAttribute("aria-valuetext")).toBe("Empty");
    expect((screen.getByRole("button", { name: "Less in the bag" }) as HTMLButtonElement).disabled).toBe(true);
    // Other keys are left alone.
    fireEvent.keyDown(bag, { key: "a" });
    expect(bag.getAttribute("aria-valuenow")).toBe("0");
  });

  it("sets the level from where the bag is tapped, to the nearest quarter", () => {
    render(<Bag />);
    const bag = screen.getByRole("slider");
    const svg = bag.querySelector("svg")!;
    svg.getBoundingClientRect = () =>
      ({ top: 0, height: 120, left: 0, width: 100, bottom: 120, right: 100 }) as DOMRect;
    // Half-way between the base (118) and the neck (18).
    fireEvent.pointerDown(bag, { clientY: 68, pointerId: 1 });
    expect(bag.getAttribute("aria-valuetext")).toBe("Half left");
    fireEvent.pointerMove(bag, { clientY: 10, pointerId: 1 });
    expect(bag.getAttribute("aria-valuetext")).toBe("Full");
    fireEvent.pointerUp(bag, { pointerId: 1 });
    // Not dragging any more: moving doesn't change it.
    fireEvent.pointerMove(bag, { clientY: 118, pointerId: 1 });
    expect(bag.getAttribute("aria-valuetext")).toBe("Full");
  });
});

describe("BagLevel for part of a bag used", () => {
  it("says it in its own words, and snaps a tap to the nearest sixteenth", () => {
    function Part() {
      const [value, setValue] = React.useState<number | null>(0);
      return (
        <BagLevel
          id="part"
          label="How much of another bag was used?"
          value={value}
          onChange={setValue}
          describe={(p) => (p ? `${p * 16}/16 used` : "None")}
        />
      );
    }
    render(<Part />);
    const bag = screen.getByRole("slider");
    expect(bag.getAttribute("aria-valuetext")).toBe("None");
    const svg = bag.querySelector("svg")!;
    svg.getBoundingClientRect = () =>
      ({ top: 0, height: 120, left: 0, width: 100, bottom: 120, right: 100 }) as DOMRect;
    // A little over a sixteenth up from the base: one sixteenth.
    fireEvent.pointerDown(bag, { clientY: 111, pointerId: 1 });
    expect(bag.getAttribute("aria-valuetext")).toBe("1/16 used");
  });
});

function Count({ max }: { max?: number }) {
  const [value, setValue] = React.useState(0);
  return <Stepper id="n" label="Death" value={value} onChange={setValue} max={max} size="lg" />;
}

describe("Stepper", () => {
  it("counts up and down, never below 0 or above the most there can be", () => {
    render(<Count max={2} />);
    const less = screen.getByRole("button", { name: "One less death" }) as HTMLButtonElement;
    const more = screen.getByRole("button", { name: "One more death" }) as HTMLButtonElement;
    const box = screen.getByRole("textbox") as HTMLInputElement;
    expect(less.disabled).toBe(true);
    fireEvent.click(more);
    fireEvent.click(more);
    expect(box.value).toBe("2");
    expect(more.disabled).toBe(true);
    fireEvent.click(less);
    expect(box.value).toBe("1");
    // Typed: only digits, and no more than the most.
    fireEvent.change(box, { target: { value: "7x" } });
    expect(box.value).toBe("2");
  });

  it("keeps counting while a button is held, without an extra count when it's let go", () => {
    vi.useFakeTimers();
    render(<Count />);
    const more = screen.getByRole("button", { name: "One more death" });
    const box = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.pointerDown(more);
    act(() => void vi.advanceTimersByTime(400 + 320 + 256));
    expect(box.value).toBe("3");
    fireEvent.pointerUp(more);
    fireEvent.click(more);
    expect(box.value).toBe("3");
    act(() => void vi.advanceTimersByTime(2000));
    expect(box.value).toBe("3");
    // A plain tap still counts one.
    fireEvent.click(more);
    expect(box.value).toBe("4");
  });
});
