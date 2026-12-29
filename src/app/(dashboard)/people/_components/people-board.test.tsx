// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PeopleBoard } from "./people-board";
import type { EmployeeView } from "@/lib/people/service";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => "/people",
  useSearchParams: () => nav.params,
}));

afterEach(() => {
  cleanup();
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.params = new URLSearchParams();
});

const person = (over: Partial<EmployeeView>): EmployeeView => ({
  id: "e1",
  version: 0,
  name: "Musa",
  job: "Farm hand",
  phone: "",
  email: "",
  address: "",
  nextOfKinName: "",
  nextOfKinPhone: "",
  startDate: "2026-01-05",
  payType: "monthly",
  rateKobo: 6_000_000,
  batchIds: [],
  notes: "",
  status: "active",
  leftOn: null,
  bank: null,
  hasLogin: false,
  ...over,
});

const board = (props: Partial<React.ComponentProps<typeof PeopleBoard>> = {}) =>
  render(
    <PeopleBoard
      employees={{ rows: [person({})], total: 1, page: 1, size: 50 }}
      summary={{ working: 1, left: 0, monthlyKobo: 6_000_000 }}
      batches={[]}
      today="2026-11-27"
      canWrite={false}
      {...props}
    />,
  );

describe("the People board", () => {
  it("counts everyone working here, not just the page, and shows what each owes back", () => {
    board({
      employees: { rows: [person({}), person({ id: "e2", name: "Ngozi" })], total: 120, page: 1, size: 50 },
      summary: { working: 130, left: 0, monthlyKobo: 72_000_000 },
      owing: { e2: 150_000 },
    });
    expect(screen.getByText("130")).toBeTruthy();
    expect(screen.getByText(/720,000/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ngozi/ }).textContent).toMatch(/Advance: ₦1,500(\.00)? to pay back/);
    expect(screen.queryByText(/Show people who left/)).toBeNull();
  });

  it("shows the staff list while the advances are on their way, then what each owes back (17.9)", async () => {
    let settle!: (owing: Record<string, number>) => void;
    const owing = new Promise<Record<string, number>>((resolve) => (settle = resolve));
    board({
      employees: { rows: [person({}), person({ id: "e2", name: "Ngozi" })], total: 2, page: 1, size: 50 },
      owing,
    });
    expect(screen.getByRole("link", { name: /Ngozi/ }).textContent).not.toMatch(/Advance/);
    await act(async () => settle({ e2: 150_000 }));
    expect(screen.getByRole("link", { name: /Ngozi/ }).textContent).toMatch(/Advance: ₦1,500(\.00)? to pay back/);
  });

  it("pages through the people, keeping the filters in the address", () => {
    nav.params = new URLSearchParams("left=1");
    board({
      employees: { rows: [person({})], total: 120, page: 1, size: 50 },
      summary: { working: 100, left: 20, monthlyKobo: 0 },
      showLeft: true,
    });
    expect(screen.getByText("1–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/people?left=1&page=2", { scroll: false });
  });

  it("shows those who left through the address, and hides them again", () => {
    const { unmount } = board({ summary: { working: 1, left: 2, monthlyKobo: 6_000_000 } });
    expect(screen.getByRole("link", { name: "Show people who left" }).getAttribute("href")).toBe("/people?left=1");
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
    unmount();
    board({
      employees: {
        rows: [person({}), person({ id: "e9", name: "Bola", status: "left" })],
        total: 2,
        page: 1,
        size: 50,
      },
      summary: { working: 1, left: 1, monthlyKobo: 6_000_000 },
      showLeft: true,
    });
    expect(screen.getByText("Left")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Hide people who left" }).getAttribute("href")).toBe("/people");
  });

  it("asks for the first person when there's no one", () => {
    board({ employees: { rows: [], total: 0, page: 1, size: 50 }, summary: { working: 0, left: 0, monthlyKobo: 0 } });
    expect(screen.getByText("No one added yet")).toBeTruthy();
  });

  it("adds someone one question at a time", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ screens: {} }), { status: 200 })),
    );
    board({ canWrite: true });
    fireEvent.click(screen.getAllByRole("button", { name: /Add someone/ })[0]);
    expect(screen.getByRole("heading", { name: "What's their name?" })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
