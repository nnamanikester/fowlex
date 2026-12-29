// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FarmTiles, FeedTile, NeedsPanel, OwedTile, SalesTile, TodayTiles } from "./today-board";
import type { Today } from "@/lib/today/service";

const DATA: Today = {
  day: "2026-12-21",
  week: { from: "2026-12-15", to: "2026-12-21" },
  birds: { alive: 9_412, diedToday: 4 },
  logged: { farms: 2, done: 1, missing: ["South site"] },
  feed: { usedTodayKg: 120, daysLeft: 5.5 },
  eggs: null,
  sales: { kobo: 1_250_000_00, birds: 400 },
  owed: { kobo: 300_000_00, overdue: 1, overdueKobo: 50_000_00 },
  needs: [
    { key: "log", text: "South site not logged today", href: "/log" },
    { key: "overdue", text: "1 invoice overdue", href: "/invoices" },
  ],
};

afterEach(cleanup);

const tile = (name: RegExp) => screen.getByRole("link", { name });

/** Every tile, each drawn alone from its own data, in the grid the page lays them in. */
function Tiles({ data }: { data: Today }) {
  return (
    <TodayTiles>
      <FarmTiles farm={data} />
      <FeedTile feed={data.feed} />
      <SalesTile sales={data.sales} week={data.week} />
      <OwedTile owed={data.owed} />
    </TodayTiles>
  );
}

describe("Today", () => {
  it("shows each part as one number that opens its own screen", () => {
    render(<Tiles data={DATA} />);
    expect(screen.getByRole("list", { name: "The farm today" })).toBeTruthy();
    expect(tile(/Birds alive/).getAttribute("href")).toBe("/batches");
    expect(tile(/Birds alive/).textContent).toContain("9,412");
    expect(tile(/Birds alive/).textContent).toContain("4 died today");
    expect(tile(/Logged today/).getAttribute("href")).toBe("/log");
    expect(tile(/Logged today/).textContent).toContain("1 of 2");
    expect(tile(/Logged today/).textContent).toContain("South site still to log");
    expect(tile(/Feed left/).textContent).toContain("5.5 days");
    expect(tile(/Feed left/).textContent).toContain("120 kg used today");
    // Sales opens the Sales screen on the same seven days, so its total matches.
    expect(tile(/Sold, 7 days/).getAttribute("href")).toBe("/sales?period=custom&from=2026-12-15&to=2026-12-21");
    expect(tile(/Owed to you/).textContent).toMatch(/overdue/);
    expect(screen.queryByRole("link", { name: /Eggs today/ })).toBeNull();
  });

  it("lists what needs someone first, each a tap from where to do it", () => {
    render(<NeedsPanel needs={DATA.needs} />);
    const needs = within(screen.getByRole("list", { name: "Needs you" })).getAllByRole("link");
    expect(needs.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["South site not logged today", "/log"],
      ["1 invoice overdue", "/invoices"],
    ]);
  });

  it("is calm when nothing needs anyone", () => {
    render(<NeedsPanel needs={[]} />);
    expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
  });

  it("shows only the parts a farm hand may open", () => {
    render(
      <Tiles
        data={{
          ...DATA,
          logged: { farms: 1, done: 1, missing: [] },
          birds: { alive: 9_412, diedToday: 0 },
          feed: { usedTodayKg: 0, daysLeft: null },
          eggs: { today: 1_830 },
          sales: null,
          owed: null,
        }}
      />,
    );
    expect(tile(/Logged today/).textContent).toContain("Yes");
    expect(tile(/Logged today/).textContent).toContain("The farm's day is in");
    expect(tile(/Birds alive/).textContent).toContain("None died today");
    expect(tile(/Feed left/).textContent).toContain("None used today yet");
    expect(tile(/Eggs today/).textContent).toContain("1,830");
    expect(screen.queryByRole("link", { name: /Sold/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Owed to you/ })).toBeNull();
  });

  it("draws each tile alone from its own part's data", () => {
    render(
      <TodayTiles>
        <FeedTile feed={null} />
        <OwedTile owed={{ kobo: 0, overdue: 0, overdueKobo: 0 }} />
      </TodayTiles>,
    );
    expect(screen.queryByRole("link", { name: /Feed left/ })).toBeNull();
    expect(tile(/Owed to you/).textContent).toContain("Nothing overdue");
    render(<FarmTiles farm={{ birds: null, logged: { farms: 0, done: 0, missing: [] }, eggs: null }} />);
    expect(tile(/Logged today/).textContent).toContain("No birds to log");
  });

  it("speaks of one farm's day, once", () => {
    render(<FarmTiles farm={{ birds: null, logged: { farms: 1, done: 0, missing: ["Fowlex Farms"] }, eggs: null }} />);
    expect(tile(/Logged today/).textContent).toContain("Not yet");
    expect(tile(/Logged today/).textContent).toContain("The farm's day takes a minute");
    cleanup();
    render(<FarmTiles farm={{ birds: null, logged: { farms: 3, done: 3, missing: [] }, eggs: null }} />);
    expect(tile(/Logged today/).textContent).toContain("Every farm is logged");
    cleanup();
    render(<FarmTiles farm={{ birds: null, logged: { farms: 3, done: 1, missing: ["A", "B"] }, eggs: null }} />);
    expect(tile(/Logged today/).textContent).toContain("2 farms still to log");
  });
});
