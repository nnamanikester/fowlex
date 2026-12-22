// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { buildChain, buildMoney } from "./flow-motion";
import { WALLET_DAY } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

function timeline() {
  const calls: { kind: string; target: unknown; vars: Record<string, unknown>; at: number }[] = [];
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

describe("one sale into everything it records", () => {
  it("draws the line down the spine, and wakes each card as its branch arrives, in order", () => {
    const { tl, calls } = timeline();
    const root =
      html(`<div data-sale><span data-press>Sold</span></div><span data-line></span><ol><span data-spine></span>
      ${[0, 1, 2, 3].map((i) => `<li data-dest><span data-branch></span><div data-card><span data-tick data-to="${i}">${i}</span></div></li>`).join("")}</ol>`);
    buildChain(tl, root);
    const at = (el: Element | null) => calls.find((c) => c.target === el)!.at;
    const spine = at(root.querySelector("[data-spine]"));
    expect(spine).toBeGreaterThan(at(root.querySelector("[data-line]")));
    const branches = [...root.querySelectorAll("[data-branch]")].map(at);
    expect([...branches].sort((a, b) => a - b)).toEqual(branches);
    expect(branches[0]).toBeGreaterThan(spine);
    [...root.querySelectorAll("[data-card]")].forEach((card, i) => expect(at(card)).toBeGreaterThan(branches[i]));
  });
});

describe("the wallet's day", () => {
  it("opens on the morning balance, rises as the payment lands and falls as the feed mill is paid", () => {
    const { tl, calls } = timeline();
    const root = html(
      `<span data-balance data-start="${WALLET_DAY.start}" data-landed="${WALLET_DAY.landed}" data-end="${WALLET_DAY.end}">end</span><div data-in><small data-charge>a</small></div><div data-out><i data-leave></i><small data-charge>b</small></div>`,
    );
    buildMoney(tl, root);
    const balance = root.querySelector("[data-balance]")!;
    expect(balance.textContent).toBe(formatTick(WALLET_DAY.start, "naira"));
    const moves = calls.filter((c) => c.kind === "to");
    expect(moves.map((m) => m.vars.n)).toEqual([WALLET_DAY.landed, WALLET_DAY.end]);
    expect(moves[1].at).toBeGreaterThan(moves[0].at);
    const value = moves[0].target as { n: number };
    value.n = WALLET_DAY.landed;
    (moves[0].vars.onUpdate as () => void)();
    expect(balance.textContent).toBe(formatTick(WALLET_DAY.landed, "naira"));
  });
});
