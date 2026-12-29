// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowDone } from "@/components/flow";
import { setReopener } from "@/components/flow/reopen";
import { Snapshotted } from "@/components/offline/snapshot-part";
import { OutboxIndicator } from "@/components/shell/outbox-indicator";
import { flushOutbox, sendOrKeep, setOutboxOwner, useOutbox, useRequestId } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import { backend, storeName } from "@/lib/offline/store";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * The foundation (18.1): a save is kept on the phone first and sent once when the signal is back,
 * in order; every refusal is said in plain words and nothing is lost; a part draws from its
 * snapshot with no signal.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/expenses",
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];
/** How the server answers each path, in turn (the last one again after that). */
let answers: Record<string, { status: number; body?: unknown }[]> = {};
function server() {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    if (navigator.onLine === false) throw new TypeError("Failed to fetch");
    const body = init.body instanceof FormData ? "form" : init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body });
    const list = answers[url] ?? [{ status: 201, body: {} }];
    const next = list.length > 1 ? list.shift()! : list[0];
    return new Response(next.status === 204 ? null : JSON.stringify(next.body ?? {}), { status: next.status });
  });
}
const refusal = (status: number, code: string, message: string) => ({ status, body: { error: { code, message } } });

beforeEach(() => {
  newPhone();
  calls = [];
  answers = {};
  vi.stubGlobal("fetch", server());
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A form as small as they come: one amount, saved through the outbox, then its done screen. */
function SpendForm() {
  const [requestId] = useRequestId();
  const [done, setDone] = React.useState<null | { offline: boolean }>(null);
  if (done) return <FlowDone offline={done.offline} />;
  return (
    <button
      type="button"
      onClick={async () => {
        const sent = await sendOrKeep(
          "/api/expenses",
          { amountKobo: 1_200_000 },
          { requestId, label: "Spent ₦12,000 on diesel" },
        );
        setDone({ offline: sent.queued });
      }}
    >
      Save
    </button>
  );
}

describe("saved on the phone first, sent once", () => {
  it("says so plainly, counts it in the header, and sends it once when the signal is back", async () => {
    setOnline(false);
    render(
      <>
        <OutboxIndicator />
        <SpendForm />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(screen.getByText("It sends by itself when you're online.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "No signal: 1 waiting to send" })).toBeTruthy();
    expect((await keptFor(ADA)).queued).toHaveLength(1);
    expect(calls).toEqual([]);

    act(() => setOnline(true));
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/expenses")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: /waiting to send/ })).toBeNull());
    expect(calls[0].body).toMatchObject({ amountKobo: 1_200_000, requestId: expect.any(String) });
    expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] });
    // Back again later: nothing more goes.
    await act(() => flushOutbox());
    expect(calls.filter((c) => c.url === "/api/expenses")).toHaveLength(1);
  });

  it("lands a customer then a sale to them, in order, the sale on the customer's own id", async () => {
    setOnline(false);
    const customerId = "c".repeat(24);
    await sendOrKeep(
      "/api/customers",
      { id: customerId, name: "Mama Ngozi" },
      { requestId: "add-customer-1", label: "Mama Ngozi", adds: { kind: "customer", name: "Mama Ngozi" } },
    );
    await sendOrKeep(
      "/api/sales/quick",
      { customerId, birds: 10 },
      {
        requestId: "sale-0001-abcd",
        label: "Sold 10 birds",
        after: [{ requestId: "add-customer-1", field: "customerId" }],
      },
    );
    expect((await keptFor(ADA)).queued.map((q) => q.url)).toEqual(["/api/customers", "/api/sales/quick"]);
    // The customer is refused at first (the server was busy): nothing goes out of order.
    answers["/api/customers"] = [{ status: 503 }, { status: 201, body: { id: customerId } }];
    setOnline(true);
    await act(() => flushOutbox());
    expect(calls.map((c) => c.url)).toEqual(["/api/customers"]);
    await act(() => flushOutbox());
    expect(calls.map((c) => c.url)).toEqual(["/api/customers", "/api/customers", "/api/sales/quick"]);
    expect(calls[2].body).toMatchObject({ customerId, requestId: "sale-0001-abcd" });
  });

  it("carries changes and removals with the record's version and its request id, and a removal already done is done", async () => {
    setOnline(false);
    await sendOrKeep(
      "/api/customers/c1",
      { name: "The Grill" },
      { requestId: "chg-0001-abcd", label: "The Grill", method: "PATCH", version: 3 },
    );
    await sendOrKeep("/api/customers/c2", {}, { requestId: "del-0001-abcd", label: "Old customer", method: "DELETE" });
    answers["/api/customers/c2"] = [refusal(404, "not_found", "Gone.")];
    setOnline(true);
    await act(() => flushOutbox());
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ["PATCH", "/api/customers/c1"],
      ["DELETE", "/api/customers/c2"],
    ]);
    expect(calls[0].body).toEqual({ name: "The Grill", requestId: "chg-0001-abcd", version: 3 });
    expect(calls[0].headers["x-fowlex-request"]).toBe("chg-0001-abcd");
    expect(calls[1].headers["x-fowlex-request"]).toBe("del-0001-abcd");
    expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] });
  });

  it("sends a change straight away with a signal, naming its request id", async () => {
    answers["/api/customers/c1"] = [{ status: 200, body: { id: "c1" } }];
    const sent = await sendOrKeep(
      "/api/customers/c1",
      { name: "The Grill" },
      { requestId: "chg-0002-abcd", label: "The Grill", method: "PATCH", version: 0 },
    );
    expect(sent).toEqual({ queued: false, result: { id: "c1" } });
    expect(calls[0]).toMatchObject({
      method: "PATCH",
      body: { version: 0 },
      headers: { "x-fowlex-request": "chg-0002-abcd" },
    });
  });
});

describe("a receipt photo", () => {
  const photo = () => new File([new Uint8Array([1, 2, 3])], "receipt.jpg", { type: "image/jpeg" });
  const upload = { url: "https://blob/receipt.jpg", name: "receipt.jpg" };

  it("is kept on the phone with no signal and uploaded just before its expense, once", async () => {
    setOnline(false);
    await sendOrKeep(
      "/api/expenses",
      { amountKobo: 500 },
      { requestId: "exp-0001-abcd", label: "Spent ₦5", files: [{ field: "receipt", file: photo() }] },
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept.files).toEqual([expect.objectContaining({ field: "receipt", name: "receipt.jpg" })]);
    // The upload goes, then the expense is refused by a busy server: the upload isn't made again.
    answers["/api/uploads"] = [{ status: 201, body: upload }];
    answers["/api/expenses"] = [{ status: 503 }, { status: 201 }];
    setOnline(true);
    await act(() => flushOutbox());
    await act(() => flushOutbox());
    expect(calls.map((c) => c.url)).toEqual(["/api/uploads", "/api/expenses", "/api/expenses"]);
    expect(calls[2].body).toMatchObject({ receipt: upload, requestId: "exp-0001-abcd" });
    expect(await backend().all(storeName(ADA), "files")).toEqual([]);
  });

  it("goes up first with a signal; a signal lost on the way keeps the rest on the phone", async () => {
    answers["/api/uploads"] = [{ status: 201, body: upload }];
    expect(
      await sendOrKeep(
        "/api/expenses",
        { amountKobo: 500 },
        { requestId: "exp-0002-abcd", label: "Spent ₦5", files: [{ field: "receipt", file: photo() }] },
      ),
    ).toEqual({ queued: false, result: {} });
    expect(calls.map((c) => c.url)).toEqual(["/api/uploads", "/api/expenses"]);

    // The signal drops after the photo went up: the expense waits with the photo already uploaded.
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/uploads") return new Response(JSON.stringify(upload), { status: 201 });
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(
      await sendOrKeep(
        "/api/expenses",
        { amountKobo: 700 },
        { requestId: "exp-0003-abcd", label: "Spent ₦7", files: [{ field: "receipt", file: photo() }] },
      ),
    ).toEqual({ queued: true });
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept.body).toEqual({ amountKobo: 700, receipt: upload });
    expect(kept.files).toBeUndefined();
  });

  it("is sent as nothing if the phone lost it, never stopping the expense", async () => {
    setOnline(false);
    await sendOrKeep(
      "/api/expenses",
      { amountKobo: 500 },
      { requestId: "exp-0004-abcd", label: "Spent ₦5", files: [{ field: "receipt", file: photo() }] },
    );
    await backend().clear(storeName(ADA), "files");
    setOnline(true);
    await act(() => flushOutbox());
    expect(calls.map((c) => c.url)).toEqual(["/api/expenses"]);
    expect(calls[0].body).toMatchObject({ receipt: null });
  });
});

describe("a refused save with a photo", () => {
  it("keeps the photo until the save is thrown away by hand", async () => {
    setOnline(false);
    const photo = new File([new Uint8Array([1])], "receipt.jpg", { type: "image/jpeg" });
    await sendOrKeep(
      "/api/expenses",
      { amountKobo: 500 },
      { requestId: "exp-0009-abcd", label: "Spent ₦5", files: [{ field: "receipt", file: photo }] },
    );
    // Refused before anything went up (no room on the plan): the photo stays with it.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/uploads"
          ? new Response(JSON.stringify(refusal(403, "limit_reached", "No room.").body), { status: 403 })
          : new Response("{}", { status: 201 }),
      ),
    );
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    const { result } = renderHook(() => useOutbox());
    await act(() => flushOutbox());
    await waitFor(() => expect(result.current.failed).toHaveLength(1));
    expect(await backend().all(storeName(ADA), "files")).toHaveLength(1);
    act(() => result.current.dismiss("exp-0009-abcd"));
    await waitFor(async () => expect(await backend().all(storeName(ADA), "files")).toEqual([]));
    expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] });
  });
});

describe("when the server says no, in plain words, never dropped", () => {
  async function refusedWith(answer: { status: number; body?: unknown }, owner = false) {
    setOnline(false);
    await sendOrKeep(
      "/api/expenses",
      { amountKobo: 1 },
      { requestId: "exp-0001-abcd", label: "Spent ₦12,000 on diesel" },
    );
    await sendOrKeep("/api/inventory/movements", { q: 1 }, { requestId: "mov-0001-abcd", label: "Used 2 bags" });
    answers["/api/expenses"] = [answer];
    render(<OutboxIndicator owner={owner} />);
    // The signal's back (without the event: this test sends it itself).
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: /not sent|waiting to send/ }));
  }

  it("a mistake in the answers: its words, and Fix it opens the flow again filled in", async () => {
    const opened: { kind: string; answers: Record<string, unknown>; onDone: () => void }[] = [];
    const undo = setReopener((kind, answers, onDone) => opened.push({ kind, answers, onDone }) > 0);
    setOnline(false);
    await sendOrKeep(
      "/api/expenses",
      { amountKobo: 1 },
      {
        requestId: "exp-0001-abcd",
        label: "Spent ₦12,000 on diesel",
        reopen: { kind: "expense", answers: { amountKobo: 1 } },
      },
    );
    answers["/api/expenses"] = [refusal(400, "invalid_expense", "Choose what it was for.")];
    render(<OutboxIndicator />);
    setOnline(true);
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    const list = screen.getByRole("list", { name: "Not sent" });
    expect(within(list).getByText("Spent ₦12,000 on diesel wasn't saved")).toBeTruthy();
    expect(within(list).getByText("Choose what it was for.")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Fix it" }));
    expect(opened).toEqual([{ kind: "expense", answers: { amountKobo: 1 }, onDone: expect.any(Function) }]);
    // Kept until it's saved afresh.
    expect((await keptFor(ADA)).failed).toHaveLength(1);
    act(() => opened[0].onDone());
    expect((await keptFor(ADA)).failed).toEqual([]);
    undo();
  });

  it("changed on another phone since: keep mine sends it again over what's saved now", async () => {
    setOnline(false);
    await sendOrKeep(
      "/api/customers/c1",
      { name: "The Grill" },
      { requestId: "chg-0001-abcd", label: "The Grill", method: "PATCH", version: 1 },
    );
    answers["/api/customers/c1"] = [
      refusal(409, "stale", "Someone changed this customer."),
      { status: 200, body: { id: "c1", version: 4 } },
      { status: 200, body: {} },
    ];
    render(<OutboxIndicator />);
    setOnline(true);
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    expect(
      screen.getByText("It was changed on another phone since. Keep yours, or keep what's saved now."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep what's saved" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[1]).toMatchObject({ method: "GET", url: "/api/customers/c1" });
    expect(calls[2]).toMatchObject({ method: "PATCH", body: { name: "The Grill", version: 4 } });
    await waitFor(async () => expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] }));
  });

  it("keep mine says so when what's saved can't be read", async () => {
    setOnline(false);
    await sendOrKeep(
      "/api/customers/c1",
      {},
      { requestId: "chg-0001-abcd", label: "The Grill", method: "PATCH", version: 1 },
    );
    answers["/api/customers/c1"] = [
      refusal(409, "stale", "Changed."),
      refusal(404, "not_found", "That customer isn't on the list any more."),
    ];
    render(<OutboxIndicator />);
    setOnline(true);
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That customer isn't on the list any more."));
    expect((await keptFor(ADA)).failed).toHaveLength(1);
  });

  it("not allowed: kept to show an owner, and the rest still goes", async () => {
    await refusedWith(refusal(403, "forbidden", "No."));
    expect(
      screen.getByText("Your role can't do this. It's kept here so you can show an owner, who can record it."),
    ).toBeTruthy();
    // What forms choose from is kept afresh after what went.
    expect(calls.map((c) => c.url)).toEqual(["/api/expenses", "/api/inventory/movements", "/api/offline/choices"]);
    expect((await keptFor(ADA)).failed.map((f) => f.requestId)).toEqual(["exp-0001-abcd"]);
  });

  it("the plan: what, and to an owner where to change it", async () => {
    await refusedWith(refusal(403, "limit_reached", "No room."), true);
    expect(screen.getByText("The plan has no room for another. Change the plan, then send it again.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See the plans" }).getAttribute("href")).toBe("/settings/billing");
    expect((await keptFor(ADA)).failed).toHaveLength(1);
  });

  it("a business that only reads: everything waits, saying why", async () => {
    await refusedWith(refusal(403, "read_only", "Read only."));
    expect(
      screen.getByText(
        "The business can only look for now, so nothing sends until the subscription is paid. They're kept on this phone.",
      ),
    ).toBeTruthy();
    expect(calls.map((c) => c.url)).toEqual(["/api/expenses"]);
    expect(await keptFor(ADA)).toMatchObject({ queued: [{}, {}], failed: [] });
  });

  it("signed out on the server: everything waits, and it asks them to sign in again", async () => {
    await refusedWith(refusal(401, "unauthenticated", "Sign in."));
    expect(
      screen.getByText("You've been signed out. Sign in again to send them. They're kept on this phone."),
    ).toBeTruthy();
    expect(await keptFor(ADA)).toMatchObject({ queued: [{}, {}], failed: [] });
  });

  it("too many tries: it waits and tries again later", async () => {
    await refusedWith(refusal(429, "rate_limited", "Wait."));
    expect(await keptFor(ADA)).toMatchObject({ queued: [{}, {}], failed: [] });
  });

  it("is thrown away only by hand", async () => {
    await refusedWith(refusal(409, "closed", "B-2026-01 is closed."));
    expect(screen.getByText("B-2026-01 is closed.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Throw away Spent ₦12,000 on diesel" }));
    await waitFor(async () => expect((await keptFor(ADA)).failed).toEqual([]));
  });
});

describe("reading the phone's store", () => {
  it("never puts back what changed while it was being read", async () => {
    setOnline(false);
    await sendOrKeep("/api/expenses", { n: 1 }, { requestId: "exp-0101-abcd", label: "Spent ₦1" });
    await keptFor(ADA);
    // A new visit reads the store; while it reads, the save is refused and kept to show.
    setOutboxOwner(null);
    setOutboxOwner(ADA);
    const { dismiss, enqueue } = await import("@/lib/offline/outbox");
    enqueue({
      requestId: "exp-0102-abcd",
      url: "/api/expenses",
      body: { n: 2 },
      label: "Spent ₦2",
      savedAt: "2026-12-27T09:00:00Z",
    });
    dismiss("nothing-0000");
    const kept = await keptFor(ADA);
    expect(kept.queued.map((q) => q.requestId).sort()).toEqual(["exp-0101-abcd", "exp-0102-abcd"]);
  });
});

describe("other tabs", () => {
  it("shows what another tab kept in the same store", async () => {
    const { result } = renderHook(() => useOutbox());
    await keptFor(ADA);
    await backend().put(storeName(ADA), "outbox", "tab-0001-abcd", {
      requestId: "tab-0001-abcd",
      url: "/api/expenses",
      body: {},
      label: "From the other tab",
      savedAt: "2026-12-27T09:00:00Z",
      ...ADA,
      farm: "farm-1",
      state: "queued",
      seq: 1,
    });
    setOnline(false);
    new BroadcastChannel("fowlex-outbox").postMessage({ store: storeName(ADA) });
    await waitFor(() => expect(result.current.queued.map((q) => q.label)).toEqual(["From the other tab"]));
  });
});

describe("a part drawn from what this phone last saw", () => {
  const key = { farm: "farm-1", part: "overview.birds" };
  const Birds = ({ live, at }: { live?: { alive: number }; at?: string }) => (
    <Snapshotted snapshot={key} live={live} at={at}>
      {(d: { alive: number }) => <p>{d.alive} birds alive</p>}
    </Snapshotted>
  );

  it("draws offline from its snapshot, saying when it was taken", async () => {
    const takenAt = new Date();
    takenAt.setHours(9, 14, 0, 0);
    await keepSnapshot(key, { alive: 1960 }, { takenAt: takenAt.toISOString() });
    setOnline(false);
    render(<Birds />);
    expect(await screen.findByText("1960 birds alive")).toBeTruthy();
    expect(screen.getByText("As of 09:14")).toBeTruthy();
  });

  it("draws the server's data with a signal, keeps it, and says nothing about when", async () => {
    render(<Birds live={{ alive: 2000 }} at="2026-12-27T10:00:00Z" />);
    expect(screen.getByText("2000 birds alive")).toBeTruthy();
    expect(screen.queryByText(/As of/)).toBeNull();
    await waitFor(async () =>
      expect(await backend().all(storeName(ADA), "snapshots")).toEqual([
        expect.objectContaining({ value: { data: { alive: 2000 }, takenAt: "2026-12-27T10:00:00Z" } }),
      ]),
    );
  });

  it("offline, a page kept on the phone shows the newer of its own copy and the snapshot", async () => {
    await keepSnapshot(key, { alive: 1950 }, { takenAt: "2026-12-20T12:00:00Z" });
    setOnline(false);
    render(<Birds live={{ alive: 2000 }} at="2026-12-19T10:00:00Z" />);
    expect(await screen.findByText("1950 birds alive")).toBeTruthy();
    expect(screen.getByText(/As of 20 Dec, /)).toBeTruthy();
  });

  it("says calmly when it was never seen on this phone", async () => {
    setOnline(false);
    render(<Birds />);
    expect(await screen.findByText("Not seen on this phone yet. It shows once you're online.")).toBeTruthy();
  });
});
