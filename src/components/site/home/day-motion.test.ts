// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { buildDay, DAY_LENGTH } from "./day-motion";
import { DAY_MARKS } from "@/lib/site/day-arc";

function timeline() {
  const calls: { kind: string; target: unknown; vars: Record<string, unknown>; at: number }[] = [];
  const tl = {} as Record<string, unknown>;
  for (const kind of ["from", "to"])
    tl[kind] = vi.fn((target, vars, at) => (calls.push({ kind, target, vars, at }), tl));
  return { tl: tl as unknown as gsap.core.Timeline, calls };
}

const story = () => {
  const div = document.createElement("div");
  div.innerHTML = `<svg><g data-stars></g><path data-arc d="M0 0"/><g data-sun></g></svg>
    ${[0, 1, 2, 3]
      .map(
        (i) =>
          `<li data-hour><span data-who>w${i}</span><div data-phone><span data-tick data-to="${i + 1}">${i + 1}</span></div><p data-text>t${i}</p></li>`,
      )
      .join("")}`;
  return div;
};

describe("the day by scroll", () => {
  it("draws the path and carries the sun along it for the whole day, the stars out after the last hour", () => {
    const { tl, calls } = timeline();
    const root = story();
    buildDay(tl, root);
    const arc = calls.find((c) => c.target === root.querySelector("[data-arc]"))!;
    expect(arc).toMatchObject({ kind: "from", at: 0, vars: { drawSVG: "0%", duration: DAY_LENGTH } });
    const sun = calls.find((c) => c.target === root.querySelector("[data-sun]"))!;
    expect(sun).toMatchObject({ kind: "to", at: 0, vars: { duration: DAY_LENGTH, immediateRender: true } });
    const stars = calls.find((c) => c.target === root.querySelector("[data-stars]"))!;
    expect(stars.at).toBeCloseTo(DAY_LENGTH * DAY_MARKS[3].progress);
  });

  it("brings each hour's person and phone as the sun reaches its mark, in order, and counts its numbers", () => {
    const { tl, calls } = timeline();
    const root = story();
    buildDay(tl, root);
    const phones = [...root.querySelectorAll("[data-phone]")].map((p) => calls.find((c) => c.target === p)!.at);
    expect([...phones].sort((a, b) => a - b)).toEqual(phones);
    phones.forEach((at, i) => expect(at).toBeCloseTo(Math.max(0.05, DAY_LENGTH * DAY_MARKS[i].progress - 0.25)));
    // Each hour's numbers start counting once its phone has arrived.
    const counts = calls.filter((c) => typeof (c.target as { n?: number }).n === "number");
    expect(counts).toHaveLength(4);
    counts.forEach((c, i) => expect(c.at).toBeGreaterThan(phones[i]));
  });
});
