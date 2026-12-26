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
    // Sized by its length against the card's width (cqi), capped at the old full size.
    expect(figure.className).toContain("calc(182*1cqi/var(--chars,8))");
    expect(figure.className).toContain(",1.875rem)");
    expect(figure.style.getPropertyValue("--chars")).toBe("14");
    expect(figure.parentElement!.className).toContain("[container-type:inline-size]");
  });

  it("keeps a short figure at full size: few characters, so the cap wins", () => {
    render(<StatCard label="Live birds" value="2,196" />);
    const figure = screen.getByText("2,196");
    expect(figure.style.getPropertyValue("--chars")).toBe("5");
    // 182cqi over 5 characters is about 36cqi: on any card wider than 52px that's above the 1.875rem cap.
    expect(figure.className).toMatch(/clamp\(0\.875rem,calc\(182\*1cqi\/var\(--chars,8\)\),1\.875rem\)/);
  });

  it("sizes a drawn figure (₦12.4M) by the default count, not its long words", () => {
    render(<MetricCard label="Spent" icon={null} value={<span>₦12.4M</span>} valueText="₦12,345,678.90" />);
    expect(screen.getByText("₦12.4M").parentElement!.style.getPropertyValue("--chars")).toBe("");
  });

  it("does the same on a metric card, dense on a phone or not, keeping formatNaira's format", () => {
    for (const dense of [false, true]) {
      render(<MetricCard label="Spent" icon={null} value={BIG} dense={dense} />);
      const figure = screen.getByText("₦12,345,678.90");
      expect(figure.className).toMatch(/(^| )whitespace-nowrap( |$)/);
      expect(figure.className).toContain("var(--chars,8)");
      expect(figure.style.getPropertyValue("--chars")).toBe("14");
      expect(figure.closest("[class*='container-type:inline-size']")).toBeTruthy();
      cleanup();
    }
  });
});
