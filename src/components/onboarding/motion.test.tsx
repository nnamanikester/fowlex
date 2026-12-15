// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OnboardingShell, Screen } from "./flow";
import { CountUp, prefersLessMotion, RollingNumber, Stagger } from "./motion";

vi.mock("next/image", () => ({ default: (p: { alt: string }) => <span>{p.alt}</span> }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ORDER = ["name", "phone", "email"];

function Flow({ at, onSubmit = () => {}, loading = false }: { at: string; onSubmit?: () => void; loading?: boolean }) {
  return (
    <OnboardingShell screen={at} order={ORDER}>
      <Screen id={at} section="You" title={`On ${at}`} primary={{ label: "Continue", loading }} onSubmit={onSubmit}>
        <Stagger>
          <span>One</span>
          <span>Two</span>
        </Stagger>
      </Screen>
    </OnboardingShell>
  );
}

const main = () => document.querySelector("main")!;

describe("onboarding motion", () => {
  it("slides a screen in from the right going on, from the left going back, and rises on the first", () => {
    const { rerender } = render(<Flow at="name" />);
    expect(main().className).toContain("ob-enter-rise");
    rerender(<Flow at="email" />);
    expect(main().className).toContain("ob-enter-forward");
    rerender(<Flow at="phone" />);
    expect(main().className).toContain("ob-enter-back");
  });

  it("shows the small mark at the top, except on the welcome, which shows it big", () => {
    const { container, rerender } = render(
      <OnboardingShell screen="name" order={ORDER}>
        <p>Question</p>
      </OnboardingShell>,
    );
    const mark = () => within(container.querySelector("header")!).getAllByText("Fowlex")[0].parentElement!;
    expect(mark().className).not.toMatch(/(^| )invisible/);
    rerender(
      <OnboardingShell glow>
        <p>Welcome</p>
      </OnboardingShell>,
    );
    expect(mark().className).toMatch(/(^| )invisible/);
    expect(mark().getAttribute("aria-hidden")).toBe("true");
  });

  it("brings the answers in one after another, after the question", () => {
    render(<Flow at="name" />);
    const items = [screen.getByText("One").parentElement!, screen.getByText("Two").parentElement!];
    expect(items.map((el) => el.className)).toEqual(["ob-item", "ob-item"]);
    expect(items.map((el) => el.style.getPropertyValue("--ob-i"))).toEqual(["3", "4"]);
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("ob-item");
  });

  it("never holds anything up: focus is on the new question at once, and Continue answers straight away", () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<Flow at="name" onSubmit={onSubmit} />);
    rerender(<Flow at="phone" onSubmit={onSubmit} />);
    // Mid-entrance: the question already has focus, and the button works.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "On phone" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("turns the spinner into a drawn tick when a save keeps the screen, then back", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Flow at="name" loading />);
    rerender(<Flow at="name" />);
    expect(document.querySelector("button[type=submit] .ob-tick")).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(document.querySelector("button[type=submit] .ob-tick")).toBeNull();
    // Moving on is its own answer: no tick.
    rerender(<Flow at="name" loading />);
    rerender(<Flow at="phone" />);
    expect(document.querySelector("button[type=submit] .ob-tick")).toBeNull();
  });

  it("rolls only the digits that changed, and reads the number whole", () => {
    const { rerender } = render(<RollingNumber value={12} />);
    const before = screen.getByLabelText("12").querySelectorAll(".ob-roll");
    rerender(<RollingNumber value={13} />);
    const after = screen.getByLabelText("13").querySelectorAll(".ob-roll");
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  it("never shows a step before the first, even when a frame's time is a touch before the start (a slow phone)", async () => {
    let calls = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      calls += 1;
      // The first frame stamped just before the count began, then frames well after.
      setTimeout(() => cb(performance.now() + (calls === 1 ? -50 : 10_000)), 0);
      return calls;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    render(<CountUp to={1000} format={(n) => `₦${n.toFixed(0)}`} />);
    expect(await screen.findByText("₦1000")).toBeTruthy();
    expect(screen.queryByText(/NaN|undefined/)).toBeNull();
  });

  it("counts money up to the exact amount, and shows it at once for reduced motion", async () => {
    const format = (n: number) => `₦${n}`;
    const { unmount } = render(<CountUp to={1000} format={format} durationMs={30} />);
    expect(screen.getByLabelText("₦1000").textContent).toBe("₦0");
    // Frames come slowly on a busy machine: wait for the count to land, however long the frames take.
    await screen.findByText("₦1000", undefined, { timeout: 8000 });
    unmount();
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("reduce"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    expect(prefersLessMotion()).toBe(true);
    render(<CountUp to={2500} format={format} />);
    expect(screen.getByLabelText("₦2500").textContent).toBe("₦2500");
  });
});
