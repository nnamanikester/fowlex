// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { count, draw, press, rise } from "./tweens";

/** A stand-in timeline that records each tween, and can play one to its end. */
function timeline() {
  const calls: { kind: string; targets: unknown; vars: Record<string, unknown>; at: unknown }[] = [];
  const tl = {
    from: vi.fn((targets, vars, at) => (calls.push({ kind: "from", targets, vars, at }), tl)),
    to: vi.fn((targets, vars, at) => (calls.push({ kind: "to", targets, vars, at }), tl)),
  };
  return { tl: tl as unknown as gsap.core.Timeline, calls };
}

const html = (s: string) => {
  const div = document.createElement("div");
  div.innerHTML = s;
  return div;
};

describe("the site's moves", () => {
  it("draw lines and raise parts from their start, so they end as the markup shows", () => {
    const { tl, calls } = timeline();
    const root = html('<svg><path data-draw d="M0 0"/><path data-draw d="M1 1"/></svg><p data-rise>a</p>');
    draw(tl, root, 0);
    rise(tl, root, "<");
    expect(calls.map((c) => [c.kind, (c.targets as NodeList).length])).toEqual([
      ["from", 2],
      ["from", 1],
    ]);
    expect(calls[0].vars.drawSVG).toBe("0%");
    expect(calls[1].vars).toMatchObject({ y: 16, autoAlpha: 0 });
  });

  it("does nothing when a section has nothing to draw or raise", () => {
    const { tl, calls } = timeline();
    draw(tl, html("<p>still</p>"));
    rise(tl, html("<p>still</p>"));
    press(tl, null);
    expect(calls).toHaveLength(0);
  });

  it("counts numbers from where they start to what's shown, written as the screen writes them", () => {
    const { tl, calls } = timeline();
    const root = html(
      '<span data-tick data-from="3000" data-to="2886">2,886</span><span data-tick data-to="64000000" data-format="naira">₦640,000</span>',
    );
    count(tl, root, 0.2);
    // Each shows where it starts at once.
    expect([...root.querySelectorAll("span")].map((e) => e.textContent)).toEqual(["3,000", "₦0"]);
    expect(calls).toHaveLength(2);
    expect(calls[0].at).toBe(0.2);
    expect(calls[1].at).toBe("<");
    const [first, second] = root.querySelectorAll("span");
    const play = (i: number, n: number) => {
      const c = calls[i];
      (c.targets as { n: number }).n = n;
      (c.vars.onUpdate as () => void)();
    };
    play(0, 2943.4);
    expect(first.textContent).toBe("2,943");
    play(1, 32_000_000);
    expect(second.textContent).toBe("₦320,000");
    expect(calls[1].vars.n).toBe(64_000_000);
    // Scrolled back past its start, it shows where it started again.
    (calls[0].vars.onReverseComplete as () => void)();
    expect(first.textContent).toBe("3,000");
  });

  it("presses a button down and back", () => {
    const { tl, calls } = timeline();
    const button = document.createElement("span");
    press(tl, button, 1);
    expect(calls[0]).toMatchObject({ kind: "to", targets: button, at: 1, vars: { yoyo: true, repeat: 1 } });
  });
});
