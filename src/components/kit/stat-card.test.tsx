// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MetricCard } from "./metric-card";
import { StatCard } from "./stat-card";
import { formatNaira } from "@/lib/money";

afterEach(cleanup);

const BIG = formatNaira(1_234_567_890);

describe("a card's headline figure", () => {
  it("never breaks inside a number, and shrinks to its card", () => {
    render(<StatCard label="To pay" value={BIG} hint="2 people" />);
    const figure = screen.getByText("₦12,345,678.90");
    expect(figure.className).toMatch(/(^| )whitespace-nowrap( |$)/);
    expect(figure.className).not.toContain("overflow-wrap");
    // Sized by the card's width (cqi), so the card is the size container.
    expect(figure.className).toContain("cqi");
    expect(figure.parentElement!.className).toContain("[container-type:inline-size]");
  });

  it("does the same on a metric card, dense on a phone or not, keeping formatNaira's format", () => {
    for (const dense of [false, true]) {
      render(<MetricCard label="Spent" icon={null} value={BIG} dense={dense} />);
      const figure = screen.getByText("₦12,345,678.90");
      expect(figure.className).toMatch(/(^| )whitespace-nowrap( |$)/);
      expect(figure.className).toContain("cqi");
      expect(figure.closest("[class*='container-type:inline-size']")).toBeTruthy();
      cleanup();
    }
  });
});
