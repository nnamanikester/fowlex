// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { buildFarm, buildPayments, buildStock } from "./feature-motion";
import { LOG, STORE } from "@/lib/site/kit-data";

function timeline() {
  const calls: { kind: string; target: unknown; a: unknown; b: unknown; c: unknown }[] = [];
  const tl = {} as Record<string, unknown>;
  for (const kind of ["from", "to", "fromTo", "set", "call", "add"])
    tl[kind] = vi.fn((target, a, b, c) => (calls.push({ kind, target, a, b, c }), tl));
  return { tl: tl as unknown as gsap.core.Timeline, calls };
}
const html = (s: string) => {
  const d = document.createElement("div");
  d.innerHTML = s;
  return d;
};
const kit = { gsap: { timeline: () => timeline().tl } } as never;

describe("the store's flow", () => {
  it("opens empty, fills with the delivery, then the morning's log takes its bags", () => {
    const { tl, calls } = timeline();
    const root = html(
      `<div data-delivery><i data-bag></i></div><div data-store data-store-bought="${STORE.bought}" data-store-left="${STORE.bags}" data-store-per-day="${LOG.bags}"><i data-gauge></i><span data-bags>168</span><span data-days>14</span></div><div data-log></div>`,
    );
    buildStock(tl, root, kit);
    expect(root.querySelector("[data-bags]")!.textContent).toBe("0");
    const counts = calls.filter((c) => c.kind === "fromTo" && (c.target as { n?: number }).n !== undefined);
    expect(counts.map((c) => [(c.a as { n: number }).n, (c.b as { n: number }).n])).toEqual([
      [0, STORE.bought],
      [STORE.bought, STORE.bags],
      [0, STORE.bought / LOG.bags],
      [STORE.bought / LOG.bags, STORE.daysLeft],
    ]);
    const log = calls.find((c) => c.target === root.querySelector("[data-log]"))!;
    expect(log.b as number).toBeLessThan(counts[1].c as number);
  });
});

describe("the payments flow", () => {
  it("shows the invoice sent, marks it paid, then plays the wallet's day", () => {
    const { tl, calls } = timeline();
    const root = html(
      '<div data-invoice><span class="vk-pill" data-status="paid">Paid</span></div><figure class="m-wallet"><span data-balance></span></figure>',
    );
    buildPayments(tl, root, kit);
    const pill = root.querySelector<HTMLElement>(".vk-pill")!;
    expect([pill.textContent, pill.dataset.status]).toEqual(["Sent", "sent"]);
    (calls.filter((c) => c.kind === "call")[1].target as () => void)();
    expect([pill.textContent, pill.dataset.status]).toEqual(["Paid", "paid"]);
    expect(calls.some((c) => c.kind === "add")).toBe(true);
  });
});

describe("the farm's flow", () => {
  it("brings the houses into the farm, then books the batch into the empty one", () => {
    const { tl, calls } = timeline();
    const root = html(
      "<div data-farm><div data-house></div><div data-house></div><div data-house><span data-batch></span></div></div>",
    );
    buildFarm(tl, root, kit);
    const houses = [...root.querySelectorAll("[data-house]")].map(
      (h) => calls.find((c) => c.target === h)!.b as number,
    );
    const batch = calls.find((c) => c.target === root.querySelector("[data-batch]"))!.b as number;
    expect(Math.max(...houses)).toBeLessThan(batch);
  });
});
