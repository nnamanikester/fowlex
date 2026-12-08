// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BatchesTogether } from "./batches-together";
import { type BatchLine, moneyLine } from "@/lib/batches/together";

afterEach(cleanup);

const line = (over: Partial<BatchLine>): BatchLine => ({
  id: "a",
  code: "B-2026-01",
  houseName: "House 1",
  phase: "active",
  placedOn: "2026-11-01",
  ageDays: 30,
  placed: 1000,
  liveBirds: 950,
  lost: 50,
  sick: 0,
  diedPct: 5,
  fcr: null,
  weightGrams: null,
  targetWeightGrams: 2200,
  money: null,
  ...over,
});
const priced = (b: BatchLine, costKobo: number, salesKobo: number): BatchLine => ({
  ...b,
  money: moneyLine(b, costKobo, salesKobo),
});

const growing = priced(
  line({ id: "a", code: "B-2026-03", diedPct: 2, lost: 20, liveBirds: 980, sick: 6, weightGrams: 1800, fcr: 1.55 }),
  2_000_000_00,
  0,
);
const selling = priced(
  line({
    id: "b",
    code: "B-2026-02",
    phase: "selling",
    diedPct: 8,
    lost: 80,
    liveBirds: 420,
    weightGrams: 2100,
    fcr: 1.8,
  }),
  2_500_000_00,
  2_000_000_00,
);
const closed = priced(
  line({ id: "c", code: "B-2026-01", phase: "closed", diedPct: 4, lost: 40, liveBirds: 0 }),
  2_200_000_00,
  3_000_000_00,
);

describe("how the batches are doing", () => {
  it("says all of them together in one sentence, then the numbers that matter", () => {
    render(<BatchesTogether lines={[growing, selling, closed]} />);
    expect(screen.getByRole("heading", { name: "All 3 batches, as one" })).toBeTruthy();
    expect(
      screen.getByText(
        "3,000 chicks placed, 1,400 alive now, 4.7% died or culled. They've cost ₦6,700,000 (₦2,233 a chick) and sold ₦5,000,000. To break even, sell the 1,400 birds left at ₦1,215 or more each.",
      ),
    ).toBeTruthy();
    const numbers = screen.getByRole("heading", { name: "All 3 batches, as one" }).closest("section")!;
    expect(within(numbers).getByText("Still to make back")).toBeTruthy();
    expect(within(numbers).getByText("₦1,215 a bird")).toBeTruthy();
    expect(within(numbers).getByText("140 birds · 6 fell sick")).toBeTruthy();
  });

  it("marks the best and worst batch on each number, and links each to its page", () => {
    render(<BatchesTogether lines={[growing, selling, closed]} />);
    const card = (code: string) => screen.getByRole("link", { name: new RegExp(code) });
    expect(card("B-2026-03").getAttribute("href")).toBe("/batches/a");
    // Fewest deaths and cheapest chicks; the most deaths and a loss.
    expect(within(card("B-2026-03")).getAllByText("Best")).toHaveLength(2);
    expect(within(card("B-2026-02")).getAllByText("Worst").length).toBeGreaterThan(0);
    expect(within(card("B-2026-01")).getByText("Made back")).toBeTruthy();
  });

  it("shows the batches in the houses, the closed ones or all", () => {
    render(<BatchesTogether lines={[growing, selling, closed]} />);
    fireEvent.click(screen.getByRole("radio", { name: "In the houses (2)" }));
    expect(screen.getByRole("heading", { name: "All 2 batches, as one" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /B-2026-01/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Closed (1)" }));
    expect(screen.getByRole("heading", { name: "This batch" })).toBeTruthy();
    // Made back, together and on the batch.
    expect(screen.getAllByText("Made back")).toHaveLength(2);
    expect(screen.getByText(/The birds left are all profit/)).toBeTruthy();
  });

  it("shows only the birds to those who don't see money", () => {
    render(<BatchesTogether lines={[line({ id: "a" }), line({ id: "b", code: "B-2026-02" })]} />);
    expect(screen.getByText("2,000 chicks placed, 1,900 alive now, 5% died or culled.")).toBeTruthy();
    expect(screen.queryByText("Spent")).toBeNull();
    expect(screen.queryByText("Cost a chick")).toBeNull();
    expect(screen.getAllByText("Weigh birds to see it")).toHaveLength(2);
  });

  it("says when no costs or sales are recorded yet, and when nothing's there to compare", () => {
    render(<BatchesTogether lines={[priced(line({}), 0, 0)]} />);
    expect(screen.getByText(/No costs or sales recorded for them yet\.$/)).toBeTruthy();
    expect(screen.getByText("Once costs are recorded")).toBeTruthy();
    cleanup();
    render(<BatchesTogether lines={[]} />);
    expect(screen.getByText("No batches to compare yet")).toBeTruthy();
    cleanup();
    render(<BatchesTogether lines={[closed]} />);
    fireEvent.click(screen.getByRole("radio", { name: "In the houses (0)" }));
    expect(screen.getByText("No batches in the houses right now.")).toBeTruthy();
  });
});
