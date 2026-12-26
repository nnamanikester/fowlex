// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CategoriesBoard } from "./categories-board";
import type { CategoryView } from "@/lib/expenses/categories";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const FEED: CategoryView = { key: "feed", name: "Feed", monthlyBudgetKobo: null, builtIn: true, archived: false };
const SECURITY: CategoryView = {
  key: "c-security",
  name: "Security",
  monthlyBudgetKobo: 5_000_000,
  builtIn: false,
  archived: false,
};

function server() {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ url, method: init?.method ?? "GET", body });
      return new Response(JSON.stringify(body ?? {}), { status: 200 });
    }),
  );
  return sent;
}

const board = () => <CategoriesBoard categories={[FEED, SECURITY]} expenses={[]} today="2026-12-25" canManage />;

beforeEach(() => {
  router.refresh.mockReset();
  toast.success.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the expense categories", () => {
  it("adds one in two questions: its name, then a budget (none to start with)", async () => {
    const sent = server();
    render(board());
    fireEvent.click(screen.getAllByRole("button", { name: /Add category/ })[0]);
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Step 1 of 2")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(within(sheet).getByRole("alert")).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText("The category's name"), { target: { value: "Internet" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Add Internet as a kind of spending, with no budget.",
    );
    fireEvent.change(within(sheet).getByLabelText("A month"), { target: { value: "20000" } });
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Add Internet as a kind of spending, with a budget of ₦20,000.00 a month.",
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Add Internet" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Internet added."));
    expect(sent[0]).toEqual({
      url: "/api/expense-categories",
      method: "POST",
      body: { name: "Internet", monthlyBudgetKobo: 2_000_000, archived: false },
    });
  });

  it("changes a budget with one question, and archives one of the farm's own", async () => {
    const sent = server();
    render(board());
    fireEvent.click(screen.getByRole("button", { name: /^Security/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Monthly budget\s*₦50,000.00/ }));
    fireEvent.change(screen.getByLabelText("A month"), { target: { value: "60000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Security saved."));
    expect(sent[0]).toMatchObject({ method: "PATCH", body: { name: "Security", monthlyBudgetKobo: 6_000_000 } });

    fireEvent.click(screen.getByRole("button", { name: /^Security/ }));
    fireEvent.click(screen.getByRole("button", { name: /Archive this category/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Security archived."));
    expect(sent[1]).toMatchObject({ method: "PATCH", body: { archived: true } });
  });
});
