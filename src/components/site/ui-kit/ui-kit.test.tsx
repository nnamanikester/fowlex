// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Laptop, Phone } from "./device";
import { BatchCard, InvoiceCard, LogStep, ProfitChart, SellNow, StockGauge, WalletCard } from "./screens";
import { usePlay } from "@/components/site/motion";
import { SiteLevelProvider } from "@/components/site/scene/level";
import { batchOn, INVOICE, PAYMENT, PAYOUT, SALE, STORE } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

const loadGsap = vi.hoisted(() => vi.fn());
vi.mock("@/components/site/motion/gsap", () => ({ loadGsap }));

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.level;
});

const ticks = (el: Element) =>
  [...el.querySelectorAll<HTMLElement>("[data-tick]")].map((t) => ({ shown: t.textContent, to: Number(t.dataset.to) }));

describe("the vector screens", () => {
  it("show their finished state, every counted number already at its value", () => {
    const { container } = render(
      <>
        <BatchCard />
        <SellNow />
        <InvoiceCard paid />
        <WalletCard />
        <StockGauge />
        <LogStep />
      </>,
    );
    for (const t of container.querySelectorAll<HTMLElement>("[data-tick]"))
      expect(t.textContent).toBe(formatTick(Number(t.dataset.to), (t.dataset.format ?? "int") as never));
    const b = batchOn(26);
    expect(ticks(container)).toContainEqual({ shown: formatTick(b.alive), to: b.alive });
    expect(container.textContent).toContain(`Sold: ${formatTick(SALE.totalKobo, "naira")} cash`);
    expect(container.textContent).toContain(INVOICE.number);
    expect(screen.getByText("Paid").dataset.status).toBe("paid");
    expect(container.textContent).toContain(`${STORE.daysLeft} days of feed left`);
  });

  it("show the money split exactly as the app makes it", () => {
    const { container } = render(<WalletCard />);
    for (const l of [...PAYMENT.lines, ...PAYOUT.lines])
      expect(container.textContent).toContain(`${l.label}: ${formatTick(l.amount, "naira")}`);
  });

  it("mark the parts a section moves", () => {
    const { container } = render(
      <>
        <ProfitChart />
        <SellNow />
      </>,
    );
    expect(container.querySelectorAll("path[data-draw]")).toHaveLength(2);
    expect(container.querySelectorAll("[data-press]").length).toBeGreaterThan(0);
    expect(container.querySelectorAll("[data-rise]").length).toBeGreaterThan(0);
  });

  it("are pictures to a screen reader, named by what they show", () => {
    render(
      <>
        <Phone label="The daily log on a phone">
          <LogStep />
        </Phone>
        <Laptop label="The overview on a laptop">
          <ProfitChart />
        </Laptop>
      </>,
    );
    expect(screen.getByRole("img", { name: "The daily log on a phone" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "The overview on a laptop" })).toBeTruthy();
  });
});

function Played() {
  const root = React.useRef<HTMLDivElement>(null);
  usePlay(root, () => {});
  return (
    <div ref={root}>
      <SellNow />
    </div>
  );
}

describe("the motion layer", () => {
  it("loads nothing and moves nothing on a visit that shows the end picture (level 0)", async () => {
    document.documentElement.dataset.level = "0";
    render(
      <SiteLevelProvider>
        <Played />
      </SiteLevelProvider>,
    );
    await act(async () => {});
    expect(loadGsap).not.toHaveBeenCalled();
  });

  it("loads GSAP once the visit animates", async () => {
    document.documentElement.dataset.level = "2";
    loadGsap.mockReturnValue(new Promise(() => {}));
    render(
      <SiteLevelProvider>
        <Played />
      </SiteLevelProvider>,
    );
    await act(async () => {});
    expect(loadGsap).toHaveBeenCalled();
  });
});
