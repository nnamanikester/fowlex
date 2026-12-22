// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FAST_SCROLL, Pausing, SETTLE_MS } from "./scene-canvas";
import { resetScrollSpeed, sample, startSmoothScroll } from "./scroll";

const setFrameloop = vi.hoisted(() => vi.fn());
vi.mock("@react-three/fiber", () => ({
  useThree: (pick: (s: unknown) => unknown) =>
    pick({ gl: { domElement: document.createElement("canvas") }, setFrameloop }),
  Canvas: () => null,
}));
vi.mock("@react-three/drei", () => ({ PerformanceMonitor: () => null }));

const lenis = vi.hoisted(() => ({ on: vi.fn(), raf: vi.fn(), destroy: vi.fn() }));
vi.mock("lenis", () => ({
  default: class {
    constructor() {
      return lenis;
    }
  },
}));
const ticker = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn(), lagSmoothing: vi.fn() }));
vi.mock("gsap", () => ({ gsap: { registerPlugin: vi.fn(), ticker } }));
vi.mock("gsap/ScrollTrigger", () => ({ ScrollTrigger: { update: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the scene's frame loop", () => {
  it("stops off screen and during fast scrolls, and starts again", () => {
    let seen: (on: boolean) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (e: { isIntersecting: boolean }[]) => void) {
          seen = (on) => act(() => cb([{ isIntersecting: on }]));
        }
        observe() {}
        disconnect() {}
      },
    );
    resetScrollSpeed();
    render(<Pausing />);
    seen(false);
    expect(setFrameloop).toHaveBeenLastCalledWith("never");
    seen(true);
    expect(setFrameloop).toHaveBeenLastCalledWith("always");
    // Faster than FAST_SCROLL holds; it draws again only below half of it.
    sample(1000, 0);
    sample(1100, (FAST_SCROLL / 1000) * 100 + 50);
    expect(setFrameloop).toHaveBeenLastCalledWith("never");
    setFrameloop.mockClear();
    sample(1200, (FAST_SCROLL / 1000) * 100 + 50 + 200);
    expect(setFrameloop).not.toHaveBeenCalled();
    sample(1300, (FAST_SCROLL / 1000) * 100 + 50 + 250);
    expect(setFrameloop).toHaveBeenLastCalledWith("always");
  });
});

describe("after a jump down the page", () => {
  it("draws again once the page is still, with no further scroll to say so", () => {
    vi.useFakeTimers();
    resetScrollSpeed();
    setFrameloop.mockClear();
    render(<Pausing />);
    sample(1000, 0);
    sample(1010, 5000);
    expect(setFrameloop).toHaveBeenLastCalledWith("never");
    vi.advanceTimersByTime(SETTLE_MS - 10);
    expect(setFrameloop).toHaveBeenLastCalledWith("never");
    vi.advanceTimersByTime(20);
    expect(setFrameloop).toHaveBeenLastCalledWith("always");
    vi.useRealTimers();
  });
});

describe("smooth scrolling on a desktop", () => {
  it("drives GSAP's ScrollTrigger from Lenis, and stops cleanly", async () => {
    const win = { matchMedia: (q: string) => ({ matches: q === "(pointer: fine)" }) } as unknown as Window;
    const stop = await startSmoothScroll(win);
    expect(lenis.on).toHaveBeenCalledWith("scroll", expect.any(Function));
    const tick = ticker.add.mock.calls[0][0] as (t: number) => void;
    tick(2);
    expect(lenis.raf).toHaveBeenCalledWith(2000);
    stop();
    expect(ticker.remove).toHaveBeenCalledWith(tick);
    expect(lenis.destroy).toHaveBeenCalled();
  });
});
