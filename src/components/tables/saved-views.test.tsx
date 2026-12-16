// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { type Column, DataTable } from "./data-table";
import { sameFilters, type SavedView, SavedViews } from "./saved-views";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const VIEWS: SavedView[] = [
  { id: "all", label: "All", filters: {}, count: 12 },
  { id: "past-due", label: "Past due", filters: { status: "past_due" }, count: 2 },
];

function Harness() {
  const [filters, setFilters] = React.useState<Record<string, string>>({});
  return (
    <>
      <SavedViews views={VIEWS} current={filters} onApply={setFilters} storageKey="businesses" />
      <button onClick={() => setFilters({ status: "trialing", plan: "growth" })}>Filter by hand</button>
      <output>{JSON.stringify(filters)}</output>
    </>
  );
}

const chip = (name: RegExp) => screen.getByRole("button", { name });

describe("saved views over a list", () => {
  it("marks the view whose filters are on, and applies one when chosen", () => {
    render(<Harness />);
    expect(chip(/^All/).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip(/^Past due/));
    expect(screen.getByRole("status").textContent).toBe('{"status":"past_due"}');
    expect(chip(/^Past due/).getAttribute("aria-pressed")).toBe("true");
    expect(chip(/^All/).getAttribute("aria-pressed")).toBe("false");
    expect(within(chip(/^Past due/)).getByText("2")).toBeTruthy();
  });

  it("saves the filters on now under a name, in this browser, and removes it again", () => {
    render(<Harness />);
    // The filters match a view: nothing to save.
    expect(screen.queryByRole("button", { name: "Save view" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filter by hand" }));
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    fireEvent.change(screen.getByLabelText("Name this view"), { target: { value: "Growth trials" } });
    fireEvent.submit(screen.getByLabelText("Name this view").closest("form")!);
    expect(chip(/^Growth trials/).getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(window.localStorage.getItem("fowlex:views:businesses")!)[0].filters).toEqual({
      status: "trialing",
      plan: "growth",
    });

    fireEvent.click(chip(/^All/));
    fireEvent.click(chip(/^Growth trials/));
    expect(screen.getByRole("status").textContent).toBe('{"status":"trialing","plan":"growth"}');
    fireEvent.click(screen.getByRole("button", { name: "Remove the Growth trials view" }));
    expect(screen.queryByRole("button", { name: /^Growth trials/ })).toBeNull();
  });

  it("ignores a stored list it can't read, and compares filters without empty ones", () => {
    window.localStorage.setItem("fowlex:views:businesses", "not json");
    render(<Harness />);
    expect(chip(/^All/)).toBeTruthy();
    expect(sameFilters({ status: "" }, {})).toBe(true);
    expect(sameFilters({ status: "a" }, { status: "b" })).toBe(false);
    cleanup();
    window.localStorage.setItem("fowlex:views:businesses", JSON.stringify({ not: "a list" }));
    render(<Harness />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});

type Row = { id: string; name: string; farms: number; plan: string; status: string };
const COLUMNS: Column<Row>[] = [
  { id: "name", header: "Business", cell: (r) => r.name, csv: (r) => r.name },
  { id: "farms", header: "Farms", cell: (r) => r.farms, align: "right" },
  { id: "plan", header: "Plan", cell: (r) => r.plan },
  { id: "status", header: "Status", cell: (r) => r.status },
];

describe("a table's density", () => {
  it("turns compact under Columns, remembered for that table", () => {
    render(
      <DataTable
        label="Businesses"
        rows={[{ id: "1", name: "Harbour Birds", farms: 2, plan: "Growth", status: "Active" }]}
        columns={COLUMNS}
        getRowId={(r) => r.id}
      />,
    );
    const cell = () => screen.getAllByText("Harbour Birds").find((el) => el.tagName === "TD")!;
    expect(cell().className).toMatch(/py-3/);
    fireEvent.click(screen.getByRole("button", { name: /Columns/ }));
    fireEvent.click(screen.getByLabelText("Compact rows"));
    expect(cell().className).toMatch(/py-2/);
    expect(window.localStorage.getItem("fowlex:density:Businesses")).toBe("compact");
  });
});
