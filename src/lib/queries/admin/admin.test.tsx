// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { consoleKey, useConsolePart, useRefreshConsole } from "./index";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Section({ part, path }: { part: string; path: string }) {
  const q = useConsolePart<{ name: string }>(part, path);
  const refresh = useRefreshConsole();
  if (q.isPending) return <p>{`${part} loading`}</p>;
  if (q.error) return <p>{`${part} didn't load`}</p>;
  return (
    <>
      <p>{`${part}: ${q.data.name}`}</p>
      <button onClick={() => void refresh(part)}>{`Refresh ${part}`}</button>
    </>
  );
}

describe("a console screen's sections", () => {
  it("each show as their own request lands, fail alone, and refresh only themselves", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        calls += 1;
        if (path.endsWith("/billing")) return Response.json({ error: { code: "x" } }, { status: 500 });
        return Response.json({ name: `${path} #${calls}` });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Section part="profile" path="/api/b/profile" />
        <Section part="billing" path="/api/b/billing" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/profile: \/api\/b\/profile/)).toBeTruthy();
    expect(await screen.findByText("billing didn't load")).toBeTruthy();
    expect(client.getQueryData(consoleKey("profile", "/api/b/profile"))).toBeTruthy();
    const before = calls;
    await act(async () => screen.getByRole("button", { name: "Refresh profile" }).click());
    expect(calls).toBe(before + 1);
  });
});
