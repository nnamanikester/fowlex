"use client";

// The kit page's pieces (development only): each vector screen in its device, playing its moves
// when it comes into view and again on Play, and one strip scrubbed by scroll.
import * as React from "react";

import { BatchCard, InvoiceCard, LogStep, MetricCard, ProfitChart, SellNow, StockGauge, WalletCard } from "./screens";
import { Laptop, Phone } from "./device";
import { Sidebar, TabBar, TopBar } from "./chrome";
import { count, draw, press, rise, usePlay, useScrub } from "@/components/site/motion";
import { MOTION } from "@/lib/site/motion";

function Played({ title, children }: { title: string; children: React.ReactNode }) {
  const root = React.useRef<HTMLDivElement>(null);
  const replay = usePlay(root, (tl, el) => {
    rise(tl, el);
    count(tl, el, "<");
    draw(tl, el, "<");
    press(tl, el.querySelector("[data-press]"), ">-0.1");
    const gauge = el.querySelector("[data-gauge]");
    if (gauge) tl.from(gauge, { scaleX: 1.07, duration: MOTION.scene, ease: MOTION.ease }, 0);
  });
  return (
    <section className="kit-item">
      <div className="kit-item-head">
        <h2>{title}</h2>
        <button type="button" className="s-btn s-btn-quiet" onClick={replay}>
          Play
        </button>
      </div>
      <div ref={root} className="kit-stage">
        {children}
      </div>
    </section>
  );
}

function Scrubbed() {
  const root = React.useRef<HTMLDivElement>(null);
  useScrub(root, (tl, el) => {
    draw(tl, el, 0, 1);
    count(tl, el, 0, 1);
  });
  return (
    <section className="kit-item">
      <div className="kit-item-head">
        <h2>Scrubbed by scroll</h2>
      </div>
      <div ref={root} className="kit-stage kit-stage-wide">
        <Laptop label="The overview on a laptop">
          <Sidebar active="Overview" />
          <div className="kit-laptop-body">
            <div className="kit-metrics">
              <MetricCard label="Income this month" valueKobo={2_370_000_000} points={[3, 3, 3, 3, 8, 9, 4, 10]} />
              <MetricCard label="Costs this month" valueKobo={1_260_000_000} points={[2, 2, 3, 3, 5, 6, 6, 7]} />
            </div>
            <ProfitChart />
          </div>
        </Laptop>
      </div>
    </section>
  );
}

export function KitShowcase() {
  return (
    <div className="kit-grid">
      <Played title="The daily log">
        <Phone label="The daily log on a phone: how many birds died today, 3">
          <TopBar title="Daily log" />
          <LogStep />
          <TabBar active="log" />
        </Phone>
      </Played>
      <Played title="Sell now">
        <Phone label="Sell now: 20 birds at ₦8,000, cash">
          <TopBar title="Sales" />
          <SellNow />
          <TabBar active="more" />
        </Phone>
      </Played>
      <Played title="A batch">
        <BatchCard />
      </Played>
      <Played title="An invoice, paid">
        <InvoiceCard paid />
      </Played>
      <Played title="The wallet">
        <WalletCard />
      </Played>
      <Played title="The store">
        <StockGauge />
      </Played>
      <Played title="Income and costs">
        <ProfitChart />
      </Played>
      <Scrubbed />
    </div>
  );
}
