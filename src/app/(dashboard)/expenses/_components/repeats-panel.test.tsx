// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NO_REPEATS, RepeatsPanel } from "./repeats-panel";
import type { RecurringPage, RecurringView } from "@/lib/recurring/service";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const me = { id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" } as const;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <WorkspaceProvider me={me} batches={[]}>
    {children}
  </WorkspaceProvider>
);

const repeat = (n: number, active = true): RecurringView => ({
  id: `r${n}`,
  version: 0,
  category: "rent",
  description: `Repeat ${n}`,
  amountKobo: 100_000,
  supplierId: null,
  payeeName: "",
  dayOfMonth: 1,
  nextDue: "2027-01-01",
  active,
});
const pageOf = (page: number, rows: RecurringView[]): RecurringPage => ({
  rows,
  total: 12,
  page,
  size: 10,
  monthlyKobo: 1_100_000,
});

describe("monthly repeats on the expenses page", () => {
  it("shows the server's first page with every active one's monthly total, and reads later pages", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return new Response(JSON.stringify(pageOf(2, [repeat(11), repeat(12, false)])));
      }),
    );
    const first = pageOf(
      1,
      Array.from({ length: 10 }, (_, i) => repeat(i + 1)),
    );
    render(<RepeatsPanel recurring={first} categories={[]} canWrite />, { wrapper });
    expect(screen.getByText(/₦11,000.00 a month/)).toBeTruthy();
    expect(screen.getByText("Repeat 1")).toBeTruthy();
    expect(screen.getByText("1–10")).toBeTruthy();
    expect(asked).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Repeat 12")).toBeTruthy();
    expect(asked).toEqual(["/api/recurring?page=2&size=10"]);
    expect(screen.queryByText("Repeat 1")).toBeNull();
    expect(screen.getByText("Stopped")).toBeTruthy();
    expect(screen.getByText("11–12")).toBeTruthy();

    // Back to the first page: the server's, without asking again.
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(await screen.findByText("Repeat 1")).toBeTruthy();
    expect(asked).toHaveLength(1);
  });

  it("says when a later page can't load, and has no pager when all fit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "server", message: "Couldn't load the repeats." } }), {
            status: 500,
          }),
      ),
    );
    const { rerender } = render(<RepeatsPanel recurring={pageOf(1, [repeat(1)])} categories={[]} canWrite={false} />, {
      wrapper,
    });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Couldn't load the repeats.")).toBeTruthy();

    rerender(<RepeatsPanel recurring={{ ...pageOf(1, [repeat(1)]), total: 1 }} categories={[]} canWrite={false} />);
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("shows nothing with no repeats, or without them in the plan", () => {
    const { container } = render(<RepeatsPanel recurring={NO_REPEATS} categories={[]} canWrite />, { wrapper });
    expect(container.textContent).toBe("");
    cleanup();
    const { container: locked } = render(
      <WorkspaceProvider me={me} batches={[]} features={[]}>
        <RepeatsPanel recurring={pageOf(1, [repeat(1)])} categories={[]} canWrite />
      </WorkspaceProvider>,
    );
    expect(locked.textContent).toBe("");
  });

  it("changes a repeat's day with one question, or stops it", async () => {
    const sent: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        // Each change carries its own requestId (it may wait on the phone): not part of what's checked.
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        delete body.requestId;
        sent.push({ url, body });
        return new Response("{}");
      }),
    );
    render(<RepeatsPanel recurring={{ ...pageOf(1, [repeat(1)]), total: 1 }} categories={[]} canWrite />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /Repeat 1/ }));
    fireEvent.click(screen.getByRole("button", { name: /^On day\s*The 1st/ }));
    expect(screen.getByRole("heading", { name: "Which day of the month is Repeat 1 made?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "15" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(sent).toEqual([{ url: "/api/recurring/r1", body: { amountKobo: 100_000, dayOfMonth: 15 } }]),
    );
    expect(toast.success.mock.calls[0][0]).toBe("Repeat 1 saved.");

    fireEvent.click(screen.getByRole("button", { name: /Repeat 1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Stop repeating" }));
    await waitFor(() => expect(sent[1]).toEqual({ url: "/api/recurring/r1", body: { active: false } }));
  });
});
