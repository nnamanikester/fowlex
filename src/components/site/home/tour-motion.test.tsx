// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildScreen, TourMotion } from "./tour-motion";
import { SiteLevelProvider } from "@/components/site/scene/level";

const kit = vi.hoisted(() => {
  const timelines: { from: ReturnType<typeof vi.fn>; to: ReturnType<typeof vi.fn> }[] = [];
  const triggers: { onEnter: () => void }[] = [];
  const timeline = () => {
    const tl = { from: vi.fn(), to: vi.fn(), progress: vi.fn(), kill: vi.fn() };
    tl.from.mockReturnValue(tl);
    tl.to.mockReturnValue(tl);
    tl.progress.mockReturnValue(tl);
    timelines.push(tl);
    return tl;
  };
  return {
    timelines,
    triggers,
    load: vi.fn(async () => ({
      gsap: { timeline },
      ScrollTrigger: { create: (o: { onEnter: () => void }) => (triggers.push(o), { kill: vi.fn() }) },
    })),
  };
});
vi.mock("@/components/site/motion/gsap", () => ({ loadGsap: kit.load }));

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.level;
  kit.timelines.length = 0;
  kit.triggers.length = 0;
});

const tour = () =>
  render(
    <SiteLevelProvider>
      <TourMotion>
        <label>
          <input type="radio" name="tour" value="a" defaultChecked /> A
        </label>
        <label>
          <input type="radio" name="tour" value="b" /> B
        </label>
        <div data-tab="a">
          <div className="t-art">
            <span data-rise>a</span>
          </div>
        </div>
        <div data-tab="b">
          <div className="t-art">
            <span data-rise>b</span>
            <span data-press>Go</span>
            <div data-slide>invoice</div>
          </div>
        </div>
      </TourMotion>
    </SiteLevelProvider>,
  );

describe("the tour's screens", () => {
  it("play the open tab when the tour comes into view, and a tab again each time it's chosen", async () => {
    document.documentElement.dataset.level = "2";
    const { getByLabelText } = tour();
    await act(async () => {});
    expect(kit.timelines).toHaveLength(0);
    act(() => kit.triggers[0].onEnter());
    expect(kit.timelines).toHaveLength(1);
    fireEvent.click(getByLabelText("B"));
    expect(kit.timelines).toHaveLength(2);
    // The screen it played was B's: its card slid out and its button was pressed.
    const tl = kit.timelines[1];
    expect(tl.from.mock.calls.some(([t]) => (t as Element).textContent === "invoice")).toBe(true);
    expect(tl.to.mock.calls.some(([t]) => (t as Element).textContent === "Go")).toBe(true);
  });

  it("never load motion on a visit that shows the end picture", async () => {
    document.documentElement.dataset.level = "0";
    tour();
    await act(async () => {});
    expect(kit.load).not.toHaveBeenCalled();
  });

  it("build each screen from its own parts", () => {
    const tl = { from: vi.fn(), to: vi.fn() };
    tl.from.mockReturnValue(tl);
    tl.to.mockReturnValue(tl);
    const panel = document.createElement("div");
    panel.innerHTML = '<span data-rise>x</span><span data-tick data-to="5">5</span>';
    buildScreen(tl as never, panel);
    expect(tl.from).toHaveBeenCalled();
    expect(tl.to).toHaveBeenCalled();
  });
});
