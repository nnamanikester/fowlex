// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteLevelProvider, useSiteLevel } from "./level";
import { LiteSwitch } from "./lite-switch";
import { startSmoothScroll } from "./scroll";
import { LITE_KEY } from "@/lib/site/tier";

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

/** A browser like the visitor's: reduced motion or not, and a GPU WebGL names. */
function browser({ reduce = false, gpu = "Apple M2" }: { reduce?: boolean; gpu?: string } = {}) {
  window.matchMedia = vi
    .fn()
    .mockReturnValue({ matches: reduce, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const ctx = {
    getExtension: (n: string) =>
      n === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 1 } : { loseContext: () => {} },
    getParameter: () => gpu,
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  Object.defineProperty(navigator, "deviceMemory", { value: 8, configurable: true });
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.level;
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Level = () => <output data-testid="level">{useSiteLevel().level}</output>;

describe("the level chosen before the first paint", () => {
  it("is kept, so the layout doesn't move", () => {
    browser();
    document.documentElement.dataset.level = "1";
    render(
      <SiteLevelProvider>
        <Level />
      </SiteLevelProvider>,
    );
    expect(screen.getByTestId("level").textContent).toBe("1");
    expect(document.documentElement.dataset.level).toBe("1");
  });
});

describe("Lite mode", () => {
  it("is a remembered switch that stops all motion, and back", () => {
    browser();
    render(
      <SiteLevelProvider>
        <LiteSwitch />
        <Level />
      </SiteLevelProvider>,
    );
    const lite = screen.getByRole("switch", { name: /Lite mode/ });
    expect(lite.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(lite);
    expect(lite.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("level").textContent).toBe("0");
    expect(localStorage.getItem(LITE_KEY)).toBe("1");
    fireEvent.click(lite);
    expect(screen.getByTestId("level").textContent).toBe("3");
    expect(localStorage.getItem(LITE_KEY)).toBeNull();
  });

  it("still switches when the browser keeps nothing", () => {
    browser();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(
      <SiteLevelProvider>
        <LiteSwitch />
        <Level />
      </SiteLevelProvider>,
    );
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.getByTestId("level").textContent).toBe("0");
  });
});

describe("smooth scrolling", () => {
  it("doesn't smooth-scroll a touch screen", async () => {
    const win = { matchMedia: () => ({ matches: false }) } as unknown as Window;
    const stop = await startSmoothScroll(win);
    expect(typeof stop).toBe("function");
    stop();
  });

  it("drives GSAP's ScrollTrigger from Lenis on a desktop, and stops cleanly", async () => {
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
