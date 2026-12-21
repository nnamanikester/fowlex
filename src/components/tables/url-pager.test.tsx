// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UrlPager } from "./url-pager";

const push = vi.fn();
let search = "farm=f1&page=2";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/people",
  useSearchParams: () => new URLSearchParams(search),
}));

afterEach(() => {
  cleanup();
  push.mockReset();
});

describe("a pager kept in the address", () => {
  it("moves the page and keeps the filters", () => {
    render(<UrlPager page={2} size={50} total={120} />);
    expect(screen.getByText("51–100")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(push).toHaveBeenCalledWith("/people?farm=f1&page=3", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(push).toHaveBeenLastCalledWith("/people?farm=f1", { scroll: false });
  });

  it("uses its own key, and drops it for the first page", () => {
    search = "counts=2";
    render(<UrlPager page={2} size={10} total={15} param="counts" />);
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(push).toHaveBeenCalledWith("/people", { scroll: false });
  });

  it("shows nothing when it all fits", () => {
    const { container } = render(<UrlPager page={1} size={50} total={3} />);
    expect(container.textContent).toBe("");
  });
});
