// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Column, DataTable } from "./data-table";
import { ListPager, ListSearch, useListParams, useListSort } from "./list-params";

const replace = vi.fn();
const query = { params: "" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/invoices",
  useSearchParams: () => new URLSearchParams(query.params),
}));

beforeEach(() => {
  query.params = "";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Filters() {
  const { go } = useListParams();
  return (
    <>
      <button onClick={() => go({ show: "paid" })}>Paid</button>
      <button onClick={() => go({ show: undefined })}>All</button>
    </>
  );
}

describe("a list's filters and page in the address", () => {
  it("changes a filter from page 1, keeping the others", () => {
    query.params = "view=list&show=unpaid&page=3";
    render(<Filters />);
    fireEvent.click(screen.getByRole("button", { name: "Paid" }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list&show=paid", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list", { scroll: false });
  });

  it("drops the address's query when nothing is left", () => {
    query.params = "show=paid";
    render(<Filters />);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(replace).toHaveBeenLastCalledWith("/invoices", { scroll: false });
  });

  it("moves between pages, page 1 unsaid", () => {
    query.params = "show=paid&page=2";
    render(<ListPager page={2} size={50} total={120} />);
    expect(screen.getByText("51–100")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?show=paid&page=3", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?show=paid", { scroll: false });
  });

  it("gives a second list on the screen its own page, which the other list's filters leave alone", () => {
    query.params = "show=paid&page=2&templates=2";
    render(
      <>
        <ListPager page={2} size={20} total={45} param="templates" />
        <Filters />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?show=paid&page=2&templates=3", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?show=paid&page=2", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Paid" }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?show=paid&templates=2", { scroll: false });
  });

  it("searches a moment after typing stops, from page 1", () => {
    vi.useFakeTimers();
    query.params = "q=ad&page=4";
    render(<ListSearch label="Search invoices" placeholder="Search" />);
    const box = screen.getByRole("searchbox", { name: "Search invoices" }) as HTMLInputElement;
    expect(box.value).toBe("ad");
    fireEvent.change(box, { target: { value: " ada " } });
    expect(replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(replace).toHaveBeenLastCalledWith("/invoices?q=ada", { scroll: false });
    fireEvent.change(box, { target: { value: "" } });
    act(() => vi.advanceTimersByTime(300));
    expect(replace).toHaveBeenLastCalledWith("/invoices", { scroll: false });
  });

  type Row = { id: string; name: string; owed: number };
  const ROWS: Row[] = [
    { id: "1", name: "Zainab", owed: 5 },
    { id: "2", name: "Ade", owed: 9 },
  ];
  const COLUMNS: Column<Row>[] = [
    { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name, csv: (r) => r.name },
    { id: "owed", header: "Owed", cell: (r) => r.owed, sortValue: (r) => r.owed, csv: (r) => r.owed },
    { id: "note", header: "Note", cell: () => "–" },
    { id: "extra", header: "Extra", cell: () => "–" },
  ];
  function ServerTable() {
    const server = useListSort(["name"], "/api/invoices/csv");
    return (
      <DataTable
        label="Invoices"
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(r) => r.id}
        search={false}
        csv={{ filename: "x" }}
        server={server}
      />
    );
  }

  it("sorts the whole list on the server: only its columns sort, from page 1, the order in the address", () => {
    query.params = "show=paid&page=3";
    render(<ServerTable />);
    const names = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.textContent);
    // The server's order, not sorted here.
    expect(names()[0]).toContain("Zainab");
    expect(screen.queryByRole("button", { name: /^Owed/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Name/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?show=paid&sort=name&dir=asc", { scroll: false });
    expect(names()[0]).toContain("Zainab");
  });

  it("marks the order the address asks for, turns it around, then off", () => {
    query.params = "sort=name&dir=asc";
    const { unmount } = render(<ServerTable />);
    expect(screen.getByRole("columnheader", { name: /Name/ }).getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getByRole("button", { name: /^Name/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?sort=name&dir=desc", { scroll: false });
    unmount();
    query.params = "sort=name&dir=desc";
    render(<ServerTable />);
    fireEvent.click(screen.getByRole("button", { name: /^Name/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices", { scroll: false });
  });

  it("shows a column hidden by default while the list is sorted by it, so its arrow says the order", () => {
    const WITH_JOINED: Column<Row>[] = [
      COLUMNS[0],
      { id: "joined", header: "Joined", cell: () => "1 Dec", sortValue: () => 0, defaultHidden: true },
    ];
    function Joined() {
      const server = useListSort(["name", "joined"]);
      return (
        <DataTable
          label="Businesses"
          rows={ROWS}
          columns={WITH_JOINED}
          getRowId={(r) => r.id}
          search={false}
          server={server}
        />
      );
    }
    const { unmount } = render(<Joined />);
    expect(screen.queryByRole("columnheader", { name: /Joined/ })).toBeNull();
    unmount();
    query.params = "sort=joined&dir=desc";
    render(<Joined />);
    expect(screen.getByRole("columnheader", { name: /Joined/ }).getAttribute("aria-sort")).toBe("descending");
  });

  it("ignores an order the list can't sort by", () => {
    query.params = "sort=owed&dir=desc";
    render(<ServerTable />);
    expect(screen.getByRole("columnheader", { name: /Owed/ }).getAttribute("aria-sort")).toBeNull();
  });

  it("exports every row the filters, search and order match, from the server", () => {
    query.params = "show=paid&q=ade&sort=name&dir=desc&page=2";
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    render(<ServerTable />);
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/invoices/csv?show=paid&q=ade&sort=name&dir=desc"]);
    click.mockRestore();
  });

  it("has no CSV link without a CSV route", () => {
    function Bare() {
      const server = useListSort(["name"]);
      return <output>{String(server.csvHref)}</output>;
    }
    render(<Bare />);
    expect(screen.getByRole("status").textContent).toBe("undefined");
  });
});
