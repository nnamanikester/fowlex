// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// WebGL doesn't run in jsdom: the scene is a stand-in that shows what it was given and reports a frame rate.
vi.mock("next/dynamic", () => ({
  default: () =>
    function Scene({
      mood,
      shot,
      flock,
      onFps,
    }: {
      mood: string;
      shot: string;
      flock: number;
      onFps: (n: number) => void;
    }) {
      return (
        <button type="button" data-testid="scene" onClick={() => onFps(58)}>
          {`${mood} ${shot} ${flock}`}
        </button>
      );
    },
}));

import { LookDev } from "./look-dev";

describe("the look-dev workbench", () => {
  afterEach(cleanup);

  it("opens on the mood and shot it was given", () => {
    render(<LookDev mood="golden" shot="hero" flock={60} />);
    expect(screen.getByTestId("scene").textContent).toBe("golden hero 60");
    expect(screen.getByRole("button", { name: "Golden hour" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("switches the time of day and the shot", () => {
    render(<LookDev mood="golden" shot="hero" flock={60} />);
    fireEvent.click(screen.getByRole("button", { name: "Night" }));
    fireEvent.click(screen.getByRole("button", { name: "inside" }));
    expect(screen.getByTestId("scene").textContent).toBe("night inside 60");
    expect(screen.getByRole("button", { name: "Night" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Golden hour" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("shows the frame rate the scene reports", () => {
    render(<LookDev mood="noon" shot="hero" flock={10} />);
    fireEvent.click(screen.getByTestId("scene"));
    expect(screen.getByText("58 fps")).toBeTruthy();
  });

  it("hides its controls for screenshots", () => {
    render(<LookDev mood="dawn" shot="hero" flock={0} chrome={false} />);
    expect(screen.queryByRole("group", { name: "Time of day" })).toBeNull();
    expect(screen.getByTestId("scene").textContent).toBe("dawn hero 0");
  });
});
