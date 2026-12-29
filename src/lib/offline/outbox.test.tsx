// @vitest-environment jsdom
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type Outgoing,
  flushOutbox,
  forgetDropped,
  OutboxOwnerIs,
  refreshWhenOnline,
  sendOrKeep,
  setOutboxOwner,
  useOutbox,
  useRequestId,
  waitingToSend,
} from "./outbox";
import { keptFor, newPhone } from "@/test/outbox";

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const offline = () =>
  vi.fn(async (): Promise<Response> => {
    throw new TypeError("Failed to fetch");
  });
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const BAYO = { accountId: "acc-bayo", businessId: "biz-2", farmId: "farm-9" };
const item = (n: number, url = "/api/expenses"): Outgoing => ({
  requestId: `req-000${n}-abcd`,
  url,
  body: { amountKobo: n * 100 },
  label: `Spent ₦${n}`,
  savedAt: "2026-11-30T10:00:00Z",
});
/** As kept on the phone: whose it is, and the farm it goes to. */
const kept = (n: number, url = "/api/expenses", who = ADA): Outgoing => ({
  ...item(n, url),
  accountId: who.accountId,
  businessId: who.businessId,
  farm: who.farmId,
});
/** What's kept on the phone for Ada (or someone else). */
const stored = async (who = ADA) => (await keptFor(who)).queued;
const sentTo = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map((c) => {
    const [url, init] = c as unknown as [string, RequestInit];
    return { url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) };
  });
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

beforeEach(() => {
  newPhone();
  setOnline(true);
  setOutboxOwner(ADA);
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
    expect(onSent).toHaveBeenCalledWith([kept(1), kept(2, "/api/inventory/movements")]);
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
    expect(result.current.failed).toEqual([
      { ...kept(1), message: "B-2026-01 is closed.", code: "closed", status: 409 },
    ]);
    expect((await keptFor(ADA)).failed).toMatchObject([{ requestId: item(1).requestId, code: "closed" }]);
    act(() => result.current.dismiss(item(1).requestId));
    expect(result.current.failed).toEqual([]);
    expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] });
  });

  it("moves logs left in the daily log's old outbox over, then drops them as nobody's", async () => {
    vi.stubGlobal("fetch", offline());
    setOutboxOwner(null);
    const { requestId, body, label, savedAt } = item(1, "/api/logs");
    const log = { requestId, body, label, savedAt };
    window.localStorage.setItem("fowlex_log_outbox", JSON.stringify([log]));
    window.localStorage.setItem("fowlex_log_outbox_failed", JSON.stringify([{ ...log, message: "Logged already." }]));
    const { result } = renderHook(() => useOutbox());
    // Nothing moves before it knows who's signed in.
    expect(window.localStorage.getItem("fowlex_log_outbox")).not.toBeNull();
    act(() => setOutboxOwner(ADA));
    await waitFor(() => expect(result.current.dropped).toMatchObject([{ url: "/api/logs", label }]));
    expect(window.localStorage.getItem("fowlex_log_outbox")).toBeNull();
    expect(window.localStorage.getItem("fowlex_log_outbox_failed")).toBeNull();
    expect(result.current.queued).toEqual([]);
    expect(result.current.failed).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it("moves this person's saves from the old localStorage outbox into their store once, leaving anyone else's", async () => {
    vi.stubGlobal("fetch", offline());
    setOutboxOwner(null);
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([kept(3), kept(4, "/api/expenses", BAYO)]));
    window.localStorage.setItem("fowlex_outbox_failed", JSON.stringify([{ ...kept(5), message: "No." }]));
    const { result } = renderHook(() => useOutbox());
    act(() => setOutboxOwner(ADA));
    await waitFor(() => expect(result.current.queued).toEqual([kept(3)]));
    expect(result.current.failed).toEqual([{ ...kept(5), message: "No." }]);
    expect(await stored()).toEqual([kept(3)]);
    // Bayo's stays where it was, for him.
    expect(JSON.parse(window.localStorage.getItem("fowlex_outbox")!)).toEqual([kept(4, "/api/expenses", BAYO)]);
    expect(window.localStorage.getItem("fowlex_outbox_failed")).toBeNull();
    // Read again (another visit): nothing is moved twice.
    act(() => setOutboxOwner(null));
    act(() => setOutboxOwner(ADA));
    await waitFor(() => expect(result.current.queued).toEqual([kept(3)]));
  });

  it("gives each form its own id, and a new one on demand", () => {
    const { result } = renderHook(() => useRequestId());
    const [first, renew] = result.current;
    expect(first).toMatch(/^[\w-]{8,64}$/);
    act(() => renew());
    expect(result.current[0]).not.toBe(first);
  });
});

describe("whose saves these are", () => {
  it("sends and counts only the signed-in person's: Ada's wait while Bayo is signed in, and go when she's back", async () => {
    // Ada saves with no signal, then signs out.
    setOnline(false);
    const fetch = vi.fn(async () => answer(201));
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useOutbox());
    await act(() => sendOrKeep("/api/expenses", { amountKobo: 100 }, { requestId: "req-ada-0001", label: "Diesel" }));
    expect(await stored()).toMatchObject([{ accountId: "acc-ada", businessId: "biz-1", farm: "farm-1" }]);
    expect(waitingToSend()).toBe(1);
    act(() => setOutboxOwner(null));
    expect(result.current.queued).toEqual([]);
    expect(waitingToSend()).toBe(0);

    // Bayo signs in on the same phone, with a signal: nothing of Ada's is shown, counted or sent.
    setOnline(true);
    await act(async () => setOutboxOwner(BAYO));
    await act(() => flushOutbox());
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(fetch).not.toHaveBeenCalled();
    expect(result.current.queued).toEqual([]);
    expect(waitingToSend()).toBe(0);
    expect(await stored()).toHaveLength(1);
    expect(await stored(BAYO)).toEqual([]);

    // Ada signs back in: hers goes, saying who saved it and where, under its own request id.
    act(() => setOutboxOwner(null));
    await act(async () => setOutboxOwner(ADA));
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    expect(await stored()).toEqual([]);
    expect(sentTo(fetch)).toEqual([
      {
        url: "/api/expenses",
        headers: {
          "Content-Type": "application/json",
          "x-fowlex-farm": "farm-1",
          "x-fowlex-saved-by": "acc-ada",
          "x-fowlex-saved-in": "biz-1",
          "x-fowlex-request": "req-ada-0001",
        },
        body: { amountKobo: 100, requestId: "req-ada-0001" },
      },
    ]);
  });

  it("shows and sends only the business open now", async () => {
    setOnline(false);
    const fetch = vi.fn(async () => answer(201));
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useOutbox());
    act(() => result.current.enqueue(item(1)));
    // Ada switches to her other business, where every farm is in view.
    act(() => setOutboxOwner({ accountId: "acc-ada", businessId: "biz-2", farmId: null }));
    expect(result.current.queued).toEqual([]);
    act(() => result.current.enqueue(item(2)));
    expect(result.current.queued).toMatchObject([{ requestId: item(2).requestId, businessId: "biz-2", farm: null }]);

    setOnline(true);
    await act(() => flushOutbox());
    expect(sentTo(fetch).map((s) => s.body.requestId)).toEqual([item(2).requestId]);
    expect(result.current.queued).toEqual([]);

    // Back in the first business: its own save goes.
    await act(async () => setOutboxOwner(ADA));
    await waitFor(() =>
      expect(sentTo(fetch).map((s) => s.body.requestId)).toEqual([item(2).requestId, item(1).requestId]),
    );
  });

  it("sends nothing before it knows who's signed in, and stamps what this page saved meanwhile", async () => {
    setOutboxOwner(null);
    const fetch = offline();
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useOutbox());
    act(() => result.current.enqueue(item(1)));
    await act(() => flushOutbox());
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem("fowlex_outbox")!)[0].accountId).toBeUndefined();
    expect(result.current.queued).toEqual([]);
    act(() => setOutboxOwner(ADA));
    await waitFor(() => expect(result.current.queued).toEqual([kept(1)]));
    expect(result.current.dropped).toEqual([]);
    expect(await stored()).toEqual([kept(1)]);
  });

  it("drops saves from before it kept whose they were, and says which, once", async () => {
    vi.stubGlobal("fetch", offline());
    setOutboxOwner(null);
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([item(1), kept(2)]));
    window.localStorage.setItem("fowlex_outbox_failed", JSON.stringify([{ ...item(3), message: "No." }]));
    const { result } = renderHook(() => useOutbox());
    act(() => setOutboxOwner(ADA));
    await waitFor(() => expect(result.current.dropped).toEqual([item(1)]));
    expect(result.current.queued).toEqual([kept(2)]);
    expect(result.current.failed).toEqual([]);
    expect(await stored()).toEqual([kept(2)]);
    act(() => forgetDropped());
    expect(result.current.dropped).toEqual([]);
  });

  it("keeps a save the server says is someone else's, and sends nothing more under that session", async () => {
    const fetch = vi.fn(async () =>
      answer(409, { error: { code: "saved_by_someone_else", message: "Someone else's." } }),
    );
    vi.stubGlobal("fetch", fetch);
    setOnline(false);
    const { result } = renderHook(() => useOutbox());
    act(() => {
      result.current.enqueue(item(1));
      result.current.enqueue(item(2));
    });
    setOnline(true);
    await act(() => flushOutbox());
    expect(fetch).toHaveBeenCalledOnce();
    expect(result.current.queued).toEqual([kept(1), kept(2)]);
    expect(result.current.failed).toEqual([]);
  });

  it("keeps what's waiting when the session is gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(401, { error: { code: "unauthenticated", message: "Sign in first." } })),
    );
    setOnline(false);
    const { result } = renderHook(() => useOutbox());
    act(() => result.current.enqueue(item(1)));
    setOnline(true);
    await act(() => flushOutbox());
    expect(result.current.queued).toEqual([kept(1)]);
    expect(result.current.failed).toEqual([]);
  });

  it("follows the layout's word on who's signed in, while it shows", async () => {
    setOutboxOwner(null);
    window.localStorage.setItem("fowlex_outbox", JSON.stringify([kept(1)]));
    setOnline(false);
    const { unmount } = render(<OutboxOwnerIs {...ADA} />);
    await waitFor(() => expect(waitingToSend()).toBe(1));
    unmount();
    expect(waitingToSend()).toBe(0);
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
