// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ListPager, ListSearch, useListParams } from "./list-params";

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
});
