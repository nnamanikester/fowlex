// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { buildHero } from "./hero-motion";

/** A stand-in timeline that records each tween with where it starts. */
function timeline() {
  const calls: { kind: string; target: Element | object; vars: Record<string, unknown>; at: unknown }[] = [];
  const tl = {} as Record<string, unknown>;
  for (const kind of ["set", "to", "from", "fromTo"])
    tl[kind] = vi.fn((target, vars, b, c) => {
      calls.push({ kind, target, vars: kind === "fromTo" ? b : vars, at: kind === "fromTo" ? c : b });
      return tl;
    });
  return { tl: tl as unknown as gsap.core.Timeline, calls };
}

const art = () => {
  const div = document.createElement("div");
  div.innerHTML = `
    <div data-layer="deaths"><span data-tick data-to="3">3</span><span data-press>Next</span></div>
    <div data-layer="bags"><span data-tick data-to="12">12</span><span data-press>Save</span></div>
    <div data-layer="saved">Saved</div>
    <svg><circle data-link-start/><path data-link/><circle data-link-end/></svg>
    <div data-toast>Musa logged</div>
    <div data-stats><span data-tick data-from="2889" data-to="2886">2,886</span></div>
    <div data-chart><path class="vk-line-income"/></div>`;
  return div;
};

describe("the hero's story", () => {
  it("opens on the first question, then plays phone, line and laptop in that order", () => {
    const { tl, calls } = timeline();
    const root = art();
    buildHero(tl, root);
    const at = (sel: string) =>
      calls.filter((c) => c.target === root.querySelector(sel) && c.kind !== "set").map((c) => c.at as number)[0];
    // The first question shows at the start; the others wait.
    const sets = calls.filter((c) => c.kind === "set");
    expect(sets.map((c) => [(c.target as Element).getAttribute("data-layer"), c.vars.autoAlpha])).toEqual([
      ["deaths", 1],
      ["bags", 0],
      ["saved", 0],
    ]);
    expect(sets.every((c) => c.vars.immediateRender)).toBe(true);
    // In order: the deaths question leaves, the bags question, saved, the line, the banner, the chart.
    const order = [
      at('[data-layer="deaths"]'),
      at('[data-layer="bags"]'),
      at('[data-layer="saved"]'),
      at("[data-link]"),
      at("[data-toast]"),
      at(".vk-line-income"),
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The overview's figures count only once the banner has arrived.
    const figures = calls.find((c) => (c.target as { n?: number }).n === 2889)!;
    expect(figures.at as number).toBeGreaterThan(at("[data-toast]"));
    expect(root.querySelector("[data-stats] [data-tick]")!.textContent).toBe("2,889");
  });
});
