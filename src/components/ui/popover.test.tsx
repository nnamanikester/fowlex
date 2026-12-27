// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Popover } from "./popover";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Shown({ align }: { align?: "start" | "end" }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label="About this"
      align={align}
      anchor={
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      }
    >
      Inside
    </Popover>
  );
}

const at = (left: number, width = 352) =>
  vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ left, right: left + width, top: 0, bottom: 0, width, height: 0, x: left, y: 0 } as DOMRect);

describe("a popover", () => {
  it("moves in to stay on a phone's screen when its trigger is mid-header", () => {
    at(-120);
    render(<Shown />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "About this" }).style.right).toBe("-132px");
  });

  it("stays where it is when it fits, and closes on Escape", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    at(400);
    render(<Shown align="start" />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog").style.left).toBe("");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
