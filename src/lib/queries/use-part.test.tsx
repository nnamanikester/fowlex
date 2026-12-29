// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider } from "@/lib/workspace";
import { partKey } from "./keys";
import { usePart, useRefreshParts } from "./use-part";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FARMS = [{ id: "f1", name: "Green Acres", state: "Ogun" }];

function wrap(client: QueryClient, allFarms = false) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <WorkspaceProvider
          me={{ id: "m1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
          businessId="b1"
          farms={FARMS}
          farmId="f1"
          allFarms={allFarms}
          batches={[]}
        >
          {children}
        </WorkspaceProvider>
      </QueryClientProvider>
    );
  };
}

function Orders({ page }: { page: number }) {
  const orders = usePart<{ rows: string[] }>("orders", `/api/orders?page=${page}`, { args: [page] });
  const refreshParts = useRefreshParts();
  if (orders.isPending) return <p>Loading orders</p>;
  if (orders.error) return <p>Orders didn&apos;t load</p>;
  return (
    <>
      <p>{orders.data.rows.join(", ")}</p>
      <button onClick={() => void refreshParts("orders")}>Saved</button>
    </>
  );
}

describe("a part's data in the browser", () => {
  it("is fetched from its API when it shows, kept under the business and farm", async () => {
    const fetch = vi.fn(async () => Response.json({ rows: ["ORD-0001", "ORD-0002"] }));
    vi.stubGlobal("fetch", fetch);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Orders page={1} />, { wrapper: wrap(client) });
    expect(screen.getByText("Loading orders")).toBeTruthy();
    expect(await screen.findByText("ORD-0001, ORD-0002")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/orders?page=1", expect.objectContaining({ method: "GET" }));
    expect(client.getQueryData(partKey({ businessId: "b1", farmId: "f1" }, "orders", "/api/orders?page=1", 1))).toEqual(
      { rows: ["ORD-0001", "ORD-0002"] },
    );
  });

  it("is kept under every farm while every farm is in view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ rows: ["ORD-0003"] })),
    );
    const client = new QueryClient();
    render(<Orders page={1} />, { wrapper: wrap(client, true) });
    await screen.findByText("ORD-0003");
    expect(
      client.getQueryData(partKey({ businessId: "b1", farmId: null }, "orders", "/api/orders?page=1", 1)),
    ).toBeTruthy();
  });

  it("says so in its place when its API fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "x" } }, { status: 500 })),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Orders page={1} />, { wrapper: wrap(client) });
    expect(await screen.findByText("Orders didn't load")).toBeTruthy();
  });

  it("is fetched afresh after a change that touched it, and the page's server parts refresh", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ rows: [`ORD-000${++n}`] })),
    );
    const client = new QueryClient();
    render(<Orders page={1} />, { wrapper: wrap(client) });
    await screen.findByText("ORD-0001");
    await act(async () => screen.getByRole("button", { name: "Saved" }).click());
    expect(refresh).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText("ORD-0002")).toBeTruthy());
  });
});
