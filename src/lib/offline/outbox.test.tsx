// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Outgoing, flushOutbox, refreshWhenOnline, sendOrKeep, useOutbox, useRequestId } from "./outbox";

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const offline = () =>
  vi.fn(async (): Promise<Response> => {
    throw new TypeError("Failed to fetch");
  });
const item = (n: number, url = "/api/expenses"): Outgoing => ({
  requestId: `req-000${n}-abcd`,
  url,
  body: { amountKobo: n * 100 },
  label: `Spent ₦${n}`,
  savedAt: "2026-11-30T10:00:00Z",
});
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

beforeEach(() => {
  window.localStorage.clear();
  setOnline(true);
});
afterEach(() => vi.unstubAllGlobals());

describe("sendOrKeep", () => {
  it("saves straight away when there's a signal", async () => {
    const fetch = vi.fn(async () => answer(201, { id: "e1" }));
    vi.stubGlobal("fetch", fetch);
    const sent = await sendOrKeep("/api/expenses", { amountKobo: 100 }, { requestId: "req-1-abcdefgh", label: "x" });
    expect(sent).toEqual({ queued: false, result: { id: "e1" } });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ amountKobo: 100, requestId: "req-1-abcdefgh" });
  });

  it("keeps it on the phone when the phone says it's offline, without trying", async () => {
    const fetch = vi.fn(async () => answer(201));
    vi.stubGlobal("fetch", fetch);
    setOnline(false);
    const { result } = renderHook(() => useOutbox());
    const sent = await act(() =>
      sendOrKeep("/api/health", { kind: "vaccine" }, { requestId: "req-2-abcdefgh", label: "Gumboro" }),
    );
    expect(sent).toEqual({ queued: true });
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.queued).toMatchObject([{ url: "/api/health", label: "Gumboro", body: { kind: "vaccine" } }]);
  });

  it("keeps it when the request can't get through, and throws a refusal to show on the form", async () => {
    vi.stubGlobal("fetch", offline());
    expect(await sendOrKeep("/api/sales", {}, { requestId: "req-3-abcdefgh", label: "Order" })).toEqual({
      queued: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer(400, { error: { code: "invalid", message: "Choose the customer.", field: "customerId" } }),
      ),
    );
    await expect(sendOrKeep("/api/sales", {}, { requestId: "req-4-abcdefgh", label: "Order" })).rejects.toMatchObject({
      status: 400,
      field: "customerId",
    });
  });
});

describe("useOutbox", () => {
  it("sends what's waiting when the signal is back, oldest first, and says what went", async () => {
    vi.stubGlobal("fetch", offline());
    const onSent = vi.fn();
    const { result } = renderHook(() => useOutbox({ onSent }));
    act(() => {
      result.current.enqueue(item(1));
      result.current.enqueue(item(2, "/api/inventory/movements"));
    });
    await act(() => result.current.flush());
    expect(result.current.queued).toHaveLength(2);

    const fetch = vi.fn(async () => answer(201));
    vi.stubGlobal("fetch", fetch);
    await act(async () => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(result.current.queued).toEqual([]));
    expect(fetch.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([
      "/api/expenses",
      "/api/inventory/movements",
    ]);
    expect(onSent).toHaveBeenCalledWith([item(1), item(2, "/api/inventory/movements")]);
    expect(result.current.sending).toBe(false);
  });

  it("keeps a refusal as a failure with its reason, carries on, and lets it be dismissed", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(answer(409, { error: { code: "closed", message: "B-2026-01 is closed." } }))
        .mockResolvedValueOnce(answer(201)),
    );
    const { result } = renderHook(() => useOutbox());
    act(() => {
      result.current.enqueue(item(1));
      result.current.enqueue(item(2));
    });
    await act(() => flushOutbox());
    await waitFor(() => expect(result.current.queued).toEqual([]));
    expect(result.current.failed).toEqual([{ ...item(1), message: "B-2026-01 is closed." }]);
    act(() => result.current.dismiss(item(1).requestId));
    expect(result.current.failed).toEqual([]);
  });

  it("moves logs left in the daily log's old outbox over, failures too", async () => {
    vi.stubGlobal("fetch", offline());
    const { requestId, body, label, savedAt } = item(1, "/api/logs");
    const log = { requestId, body, label, savedAt };
    window.localStorage.setItem("fowlex_log_outbox", JSON.stringify([log]));
    window.localStorage.setItem("fowlex_log_outbox_failed", JSON.stringify([{ ...log, message: "Logged already." }]));
    const { result } = renderHook(() => useOutbox());
    await waitFor(() => expect(result.current.queued).toHaveLength(1));
    expect(result.current.queued[0].url).toBe("/api/logs");
    expect(result.current.failed).toMatchObject([{ url: "/api/logs", message: "Logged already." }]);
    expect(window.localStorage.getItem("fowlex_log_outbox")).toBeNull();
    expect(window.localStorage.getItem("fowlex_log_outbox_failed")).toBeNull();
  });

  it("follows another tab's outbox", async () => {
    vi.stubGlobal("fetch", offline());
    const { result } = renderHook(() => useOutbox());
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([item(3)]));
    await act(async () => window.dispatchEvent(new StorageEvent("storage", { key: "fowlex_outbox" })));
    expect(result.current.queued).toEqual([item(3)]);
  });

  it("gives each form its own id, and a new one on demand", () => {
    const { result } = renderHook(() => useRequestId());
    const [first, renew] = result.current;
    expect(first).toMatch(/^[\w-]{8,64}$/);
    act(() => renew());
    expect(result.current[0]).not.toBe(first);
  });
});

describe("refreshWhenOnline", () => {
  it("fetches the page afresh only with a signal", () => {
    const router = { refresh: vi.fn() };
    setOnline(false);
    refreshWhenOnline(router);
    expect(router.refresh).not.toHaveBeenCalled();
    setOnline(true);
    refreshWhenOnline(router);
    expect(router.refresh).toHaveBeenCalledOnce();
  });
});
