"use client";

// Plays a feature page's opening flow (remodel R7) once it's in view, and again when tapped.
// Each job has its own story; any other uses the tour's (parts rise, numbers count, lines draw).
import * as React from "react";

import { buildMoney } from "@/components/site/home/flow-motion";
import { buildScreen } from "@/components/site/home/tour-motion";
import { type Build, usePlay } from "@/components/site/motion";
import { MOTION } from "@/lib/site/motion";

/** A number shown in `el` stepping through `values`, each step starting at its time (from its own start, so a replay begins right). */
function steps(tl: gsap.core.Timeline, el: HTMLElement | null, values: number[], times: number[]) {
  if (!el) return;
  const v = { n: values[0] };
  const show = () => {
    el.textContent = Math.round(v.n).toLocaleString("en-NG");
  };
  show();
  tl.call(() => ((v.n = values[0]), show()), [], 0);
  values
    .slice(1)
    .forEach((to, i) =>
      tl.fromTo(
        v,
        { n: values[i] },
        { n: to, duration: 0.5, ease: MOTION.ease, onUpdate: show, immediateRender: false },
        times[i],
      ),
    );
}

/** The store: a delivery fills it, then the morning's log takes its bags. */
export const buildStock: Build = (tl, root) => {
  const q = (s: string) => root.querySelector<HTMLElement>(s);
  const delivery = q("[data-delivery]");
  if (delivery) tl.from(delivery, { x: -30, autoAlpha: 0, duration: 0.4, ease: MOTION.ease }, 0);
  const bags = root.querySelectorAll("[data-bag]");
  if (bags.length) tl.from(bags, { y: -14, autoAlpha: 0, duration: 0.25, stagger: 0.06, ease: "back.out(2)" }, 0.25);
  // The store's figures ride on the finished markup, so no money or batch rules load here.
  const store = q("[data-store]")?.dataset ?? {};
  const bought = Number(store.storeBought);
  const left = Number(store.storeLeft);
  const perDay = Number(store.storePerDay);
  const full = bought / left;
  const gauge = q("[data-gauge]");
  if (gauge) {
    tl.set(gauge, { scaleX: 0 }, 0);
    tl.fromTo(gauge, { scaleX: 0 }, { scaleX: full, duration: 0.6, ease: MOTION.ease, immediateRender: false }, 0.6);
  }
  steps(tl, q("[data-bags]"), [0, bought, left], [0.6, 1.9]);
  steps(tl, q("[data-days]"), [0, bought / perDay, Math.floor(left / perDay)], [0.6, 1.9]);
  const log = q("[data-log]");
  if (log) tl.from(log, { y: 14, autoAlpha: 0, duration: 0.35, ease: MOTION.ease }, 1.5);
  if (gauge)
    tl.fromTo(gauge, { scaleX: full }, { scaleX: 1, duration: 0.5, ease: MOTION.ease, immediateRender: false }, 1.9);
};

/** An invoice paid by transfer, then the wallet's day. */
export const buildPayments: Build = (tl, root, kit) => {
  const invoice = root.querySelector("[data-invoice]");
  const pill = root.querySelector<HTMLElement>("[data-invoice] .vk-pill");
  if (invoice) tl.from(invoice, { y: 16, autoAlpha: 0, duration: 0.4, ease: MOTION.ease }, 0);
  if (pill) {
    const mark = (paid: boolean) => () => {
      pill.textContent = paid ? "Paid" : "Sent";
      pill.dataset.status = paid ? "paid" : "sent";
    };
    mark(false)();
    tl.call(mark(false), [], 0).call(mark(true), [], 0.8);
    tl.from(pill, { scale: 0.6, duration: 0.3, ease: "back.out(2.5)" }, 0.8);
  }
  const wallet = root.querySelector(".m-wallet");
  if (wallet) tl.add(buildMoney(kit.gsap.timeline(), wallet), 1.1);
};

/** Houses join into one farm, then a batch is booked into the empty house. */
export const buildFarm: Build = (tl, root) => {
  const farm = root.querySelector("[data-farm]");
  if (farm) tl.from(farm, { y: 16, autoAlpha: 0, duration: 0.4, ease: MOTION.ease }, 0);
  root
    .querySelectorAll("[data-house]")
    .forEach((house, i) =>
      tl.from(house, { x: (i - 1) * 60, y: 24, autoAlpha: 0, duration: 0.5, ease: MOTION.ease }, 0.3 + i * 0.12),
    );
  const batch = root.querySelector("[data-batch]");
  if (batch) tl.from(batch, { scale: 0, duration: 0.35, ease: "back.out(2.5)" }, 1.2);
};

const BUILDS: Record<string, Build> = {
  "stock-feed": buildStock,
  "payments-wallet": buildPayments,
  broilers: buildFarm,
};

export function FeatureMotion({ slug, children }: { slug: string; children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const build: Build = BUILDS[slug] ?? ((tl, el) => void buildScreen(tl, el));
  const replay = usePlay(root, build, { start: "top 90%" });
  return (
    <div ref={root} className="ff-stage" onClick={replay}>
      {children}
    </div>
  );
}
