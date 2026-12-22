// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { buildFarm } from "./farm-motion";
import { buildLift, rollPrices } from "./teaser-motion";

function timeline() {
  const calls: { kind: string; target: unknown; vars: Record<string, unknown>; at: unknown }[] = [];
  const tl = {} as Record<string, unknown>;
  for (const kind of ["from", "to"])
    tl[kind] = vi.fn((target, vars, at) => (calls.push({ kind, target, vars, at }), tl));
  return { tl: tl as unknown as gsap.core.Timeline, calls };
}
const html = (s: string) => {
  const d = document.createElement("div");
  d.innerHTML = s;
  return d;
};

describe("a farm card's drawing", () => {
  it("draws its lines, then pops its parts in one after another, and the chick climbs out", () => {
    const { tl, calls } = timeline();
    buildFarm(
      tl,
      html('<svg><path data-draw d="M0 0"/><ellipse data-pop/><ellipse data-pop/><g data-hatch></g></svg>'),
    );
    expect(calls.map((c) => c.at)).toEqual([0, 0.35, 0.55]);
    expect((calls[1].target as NodeList).length).toBe(2);
    expect(calls[1].vars).toMatchObject({ scale: 0, stagger: 0.05 });
  });
});

describe("the plans in brief", () => {
  it("lifts the recommended plan from the row", () => {
    const { tl, calls } = timeline();
    const root = html("<li>Starter</li><li data-recommended>Growth</li>");
    buildLift(tl, root);
    expect(calls[0].target).toBe(root.querySelector("[data-recommended]"));
    expect(calls[0].vars.y).toBe(0);
  });

  it("rolls in only the prices for the interval chosen", () => {
    const from = vi.fn();
    const root = html(
      '<span class="s-when-monthly"><span data-price>₦25,000</span></span><span class="s-when-yearly"><span data-price>₦250,000</span></span>',
    );
    rollPrices({ from } as never, root, "yearly");
    const targets = from.mock.calls[0][0] as NodeList;
    expect([...targets].map((t) => t.textContent)).toEqual(["₦250,000"]);
  });
});
