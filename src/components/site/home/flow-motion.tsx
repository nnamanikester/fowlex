"use client";

// Plays R5's two sections, scrubbed by scroll: "Do it once" (the lines from one sale to everything it
// records) and "Your money" (the wallet through a payment in and a payout). Level 0 shows them finished.
import * as React from "react";

import { useScrub } from "@/components/site/motion";
import { count, press } from "@/components/site/motion/tweens";
import { formatTick, MOTION } from "@/lib/site/motion";

/** One sale, then a line to each thing it records; each card wakes and counts as its line arrives. */
export function buildChain(tl: gsap.core.Timeline, root: Element) {
  const sale = root.querySelector("[data-sale]");
  if (sale) tl.from(sale, { y: 20, autoAlpha: 0, duration: 0.4, ease: MOTION.ease }, 0);
  press(tl, root.querySelector("[data-sale] [data-press]"), 0.45);
  const feed = root.querySelector("[data-line]");
  if (feed) tl.from(feed, { scale: 0, duration: 0.3, ease: "none" }, 0.75);
  const spine = root.querySelector("[data-spine]");
  if (spine) tl.from(spine, { scale: 0, duration: 1.7, ease: "none" }, 1.05);
  root.querySelectorAll("[data-dest]").forEach((dest, i) => {
    const at = 1.15 + i * 0.45;
    const branch = dest.querySelector("[data-branch]");
    const card = dest.querySelector("[data-card]");
    if (branch) tl.from(branch, { scale: 0, duration: 0.2, ease: "none" }, at);
    if (card) tl.from(card, { x: -14, autoAlpha: 0.25, duration: 0.3, ease: MOTION.ease }, at + 0.15);
    count(tl, dest, at + 0.2, 0.5);
  });
  return tl;
}

/** The wallet's day: the payment lands with its charges, the balance rises; the feed mill is paid, it falls. */
export function buildMoney(tl: gsap.core.Timeline, root: Element) {
  const balance = root.querySelector<HTMLElement>("[data-balance]");
  // The day's balances ride on the finished markup (data-start, -landed, -end), so no money rules load here.
  const day = {
    start: Number(balance?.dataset.start),
    landed: Number(balance?.dataset.landed),
    end: Number(balance?.dataset.end),
  };
  const show = (n: number) => {
    if (balance) balance.textContent = formatTick(n, "naira");
  };
  const value = { n: day.start };
  show(day.start);
  const rows: [string, number][] = [
    ["[data-in]", day.landed],
    ["[data-out]", day.end],
  ];
  rows.forEach(([sel, to], i) => {
    const row = root.querySelector(sel);
    const at = i * 1.4;
    if (!row) return;
    tl.from(row, { y: -12, autoAlpha: 0, duration: 0.35, ease: MOTION.ease }, at);
    const charges = row.querySelectorAll("[data-charge]");
    if (charges.length) tl.from(charges, { x: -8, autoAlpha: 0, duration: 0.2, stagger: 0.12 }, at + 0.25);
    tl.to(value, { n: to, duration: 0.6, ease: MOTION.ease, onUpdate: () => show(value.n) }, at + 0.5);
  });
  const leave = root.querySelector("[data-leave]");
  if (leave) tl.from(leave, { x: -10, y: 10, duration: 0.4, ease: MOTION.ease }, 1.8);
  return tl;
}

export function ChainMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  useScrub(root, buildChain, { start: "top 80%", end: "bottom 60%" });
  return <div ref={root}>{children}</div>;
}

export function MoneyMotion({ children }: { children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  useScrub(root, buildMoney, { start: "top 85%", end: "bottom 55%" });
  return (
    <div ref={root} className="m-stage">
      {children}
    </div>
  );
}
