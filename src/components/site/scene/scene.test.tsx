// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteLevelProvider, useSiteLevel } from "./level";
import { LiteSwitch } from "./lite-switch";
import { SceneSlot } from "./scene-slot";
import { onScrollSpeed, resetScrollSpeed, sample, startSmoothScroll } from "./scroll";
import { LITE_KEY } from "@/lib/site/tier";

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

/** IntersectionObserver that says the slot is near (or not), on demand. */
let near: (on: boolean) => void = () => {};
beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.level;
  window.history.replaceState(null, "", "/");
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {
        near = (on) => act(() => this.cb([{ isIntersecting: on }]));
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Scene = () => <canvas data-testid="scene" />;
const slot = (load = vi.fn(async () => ({ default: Scene })), keepPoster = false) => {
  render(
    <SiteLevelProvider>
      <SceneSlot
        poster={<div role="img" aria-label="The farm at dawn" />}
        load={load}
        sequence={<p>sequence</p>}
        keepPoster={keepPoster}
      />
      <Level />
    </SiteLevelProvider>,
  );
  return load;
};
const Level = () => <output data-testid="level">{useSiteLevel().level}</output>;

describe("a 3D scene's place on the page", () => {
  it("draws the poster always, and fetches the scene only near the screen at level 2 or more", async () => {
    browser();
    const load = slot();
    expect(screen.getByRole("img", { name: "The farm at dawn" })).toBeTruthy();
    expect(screen.getByTestId("level").textContent).toBe("3");
    expect(load).not.toHaveBeenCalled();
    near(true);
    expect(await screen.findByTestId("scene")).toBeTruthy();
    expect(load).toHaveBeenCalledOnce();
    // Well past it: dropped again.
    near(false);
    expect(screen.queryByTestId("scene")).toBeNull();
  });

  it("hides the poster under a running scene, unless the scene reveals it itself (the hero)", async () => {
    browser();
    slot();
    near(true);
    await screen.findByTestId("scene");
    expect(document.querySelector(".s-scene-poster")!.hasAttribute("data-hidden")).toBe(true);
    cleanup();
    slot(undefined, true);
    near(true);
    await screen.findByTestId("scene");
    expect(document.querySelector(".s-scene-poster")!.hasAttribute("data-hidden")).toBe(false);
  });

  it("renders no canvas and fetches nothing with reduced motion", () => {
    browser({ reduce: true });
    const load = slot();
    near(true);
    expect(screen.getByTestId("level").textContent).toBe("0");
    expect(screen.queryByTestId("scene")).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(screen.getByRole("img", { name: "The farm at dawn" })).toBeTruthy();
  });

  it("shows the sequence instead of the poster at level 1 (a weak GPU)", () => {
    browser({ gpu: "Mali-G52 MC2" });
    const load = slot();
    expect(screen.getByTestId("level").textContent).toBe("1");
    expect(screen.getByText("sequence")).toBeTruthy();
    near(true);
    expect(load).not.toHaveBeenCalled();
  });
});

describe("the level chosen before the first paint", () => {
  it("is kept, so the layout doesn't move", () => {
    browser();
    document.documentElement.dataset.level = "1";
    slot();
    expect(screen.getByTestId("level").textContent).toBe("1");
    expect(document.documentElement.dataset.level).toBe("1");
  });
});

describe("Lite mode", () => {
  it("is a remembered switch that drops to posters, and back", () => {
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

describe("scroll", () => {
  it("tells listeners how fast the page moves, and stops when asked", () => {
    resetScrollSpeed();
    const heard: number[] = [];
    const stop = onScrollSpeed((s) => heard.push(Math.round(s)));
    sample(1000, 0);
    sample(1100, 300);
    stop();
    sample(1200, 400);
    expect(heard).toEqual([0, 3000]);
  });

  it("doesn't smooth-scroll a touch screen", async () => {
    const win = { matchMedia: () => ({ matches: false }) } as unknown as Window;
    const stop = await startSmoothScroll(win);
    expect(typeof stop).toBe("function");
    stop();
  });
});
