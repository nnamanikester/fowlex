// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChooseBusiness } from "./choose-business";

const replace = vi.fn();
const refresh = vi.fn();
const params = vi.hoisted(() => ({ value: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh, push: vi.fn() }),
  useSearchParams: () => params.value,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  params.value = new URLSearchParams();
});

const BUSINESSES = [
  { id: "m1", businessId: "b1", businessName: "Fowlex Farms", role: "owner" as const },
  { id: "m2", businessId: "b2", businessName: "Green Acres", role: "finance" as const },
];

function stub(status = 200, body: unknown = { home: "/" }) {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(body), { status });
    }),
  );
  return sent;
}

describe("Choose a business", () => {
  it("lists each business with their role there, and opens the one tapped", async () => {
    const sent = stub(200, { home: "/" });
    render(<ChooseBusiness businesses={BUSINESSES} />);
    expect(screen.getByRole("heading", { name: "Choose a business" })).toBeTruthy();
    expect(screen.getByText("Owner")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Green Acres/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent).toEqual([{ membershipId: "m2" }]);
    expect(refresh).toHaveBeenCalled();
  });

  it("goes on to where they were headed, else that business's home for their role", async () => {
    stub(200, { home: "/log" });
    params.value = new URLSearchParams("redirect=/batches");
    render(<ChooseBusiness businesses={BUSINESSES} />);
    fireEvent.click(screen.getByRole("button", { name: /Fowlex Farms/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/batches"));
    cleanup();
    params.value = new URLSearchParams("redirect=https://evil.example");
    render(<ChooseBusiness businesses={BUSINESSES} />);
    fireEvent.click(screen.getByRole("button", { name: /Fowlex Farms/ }));
    await waitFor(() => expect(replace).toHaveBeenLastCalledWith("/log"));
  });

  it("marks the business open now, and says why one couldn't be opened", async () => {
    stub(404, { error: { code: "not_found", message: "That business isn't one of yours any more." } });
    render(<ChooseBusiness businesses={BUSINESSES} currentId="m1" />);
    expect(screen.getByRole("button", { name: /Fowlex Farms/ }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Green Acres/ }));
    expect(await screen.findByText("That business isn't one of yours any more.")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("says so calmly when there's no business to open", () => {
    render(<ChooseBusiness businesses={[]} />);
    expect(screen.getByRole("heading", { name: "No business to open" })).toBeTruthy();
  });
});
