// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmDay } from ".";
import { type DayBatch } from "./plan";
import type { FarmDayView } from "@/lib/logs/farm-day";
import { enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * The farm's day (20.2): one question for the whole farm, then only what went wrong, in which
 * batches. One save logs every batch; with no signal it waits on the phone as one save.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

const TODAY = "2026-12-07";
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const id = (n: number) => String(n).padStart(24, "0");
const batchOf = (n: number, over: Partial<DayBatch> = {}): DayBatch => ({
  id: id(n),
  code: `B-${String(n).padStart(2, "0")}`,
  houseName: `House ${n}`,
  liveBirds: 1000,
  liveCocks: 0,
  type: "broiler",
  breeder: false,
  placedOn: "2026-11-20",
  ...over,
});
const TEN = Array.from({ length: 10 }, (_, i) => batchOf(i + 1));

type Call = { url: string; method: string; body: Record<string, unknown> | null };
let calls: Call[] = [];
let respond: (call: Call) => Response;
const savedDay = (over: Partial<FarmDayView> = {}): FarmDayView => ({
  id: "d".repeat(24),
  version: 0,
  date: TODAY,
  answers: { date: TODAY, batches: [], medicine: [], finished: [] },
  logs: [],
  kept: [],
  ...over,
});
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
beforeEach(() => {
  window.scrollTo = vi.fn() as never;
  newPhone();
  calls = [];
  respond = (call) =>
    Response.json(savedDay({ answers: { date: TODAY, ...(call.body as object) } as never }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      const call = { url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null };
      calls.push(call);
      return respond(call);
    }),
  );
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const sentence = () => document.querySelector("[data-confirm]")?.textContent;
const posted = () => calls.filter((c) => c.method === "POST").map((c) => c.body);

describe("the farm's day", () => {
  it("with 10 batches, Yes is one tap for all of them, then the sentence and Save", async () => {
    render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    expect(heading("Is everything alright on the farm today?")).toBeTruthy();
    expect(screen.getByText("10 batches: no deaths, eating and drinking as normal.")).toBeTruthy();
    // Progress by the day's parts, never "Step 3 of 15".
    const parts = screen.getByRole("list", { name: "The day's parts" });
    expect(
      within(parts)
        .getAllByRole("listitem")
        .map((p) => p.textContent),
    ).toEqual(["Birds", "Medicine", "Store", "Check"]);
    expect(within(parts).getByText("Birds").closest("li")!.getAttribute("aria-current")).toBe("step");
    expect(screen.queryByText(/^Step \d/)).toBeNull();
    tap(/^Yes, all fine/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(heading("Is this right?")).toBeTruthy();
    expect(sentence()).toBe("All 10 batches fine.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    // One save for the farm: no batch named, so every batch had a fine day.
    expect(posted()).toEqual([{ date: TODAY, batches: [], medicine: [], finished: [], requestId: expect.any(String) }]);
    expect(calls[0].url).toBe("/api/logs/day");
  });

  it("something wrong: tick B-04, 3 died, and the other 9 are fine", async () => {
    render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    tap(/^Something's wrong/);
    expect(heading("Which batches?")).toBeTruthy();
    // Nothing ticked: it says so.
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Tick the batches that aren't alright.");
    tap(/^B-04/);
    expect(screen.getByRole("button", { name: /^B-04/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Next/);
    expect(heading("What's wrong in B-04?")).toBeTruthy();
    // Nothing said yet.
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say what's wrong in B-04: how many died, or what you see.");
    fireEvent.change(screen.getByLabelText("How many died?"), { target: { value: "3" } });
    tap("Coughing");
    tap(/^Next/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe("3 died in B-04; coughing. The other 9 batches are fine.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted()[0]).toMatchObject({
      date: TODAY,
      batches: [{ batchId: id(4), deaths: 3, culls: 0, signs: ["coughing"], notes: "", photo: null }],
    });
  });

  it("with one batch, doesn't ask which; deaths more than its birds are refused; Back keeps every answer", () => {
    render(<FarmDay batches={[batchOf(7, { liveBirds: 50 })]} today={TODAY} saved={null} />);
    expect(screen.getByText("No deaths, eating and drinking as normal.")).toBeTruthy();
    tap(/^Something's wrong/);
    expect(heading("What's wrong in B-07?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("How many died?"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Any culled (taken out sick or weak)?"), { target: { value: "20" } });
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("B-07 has 50 birds: died and culled can't be more.");
    fireEvent.change(screen.getByLabelText("Any culled (taken out sick or weak)?"), { target: { value: "0" } });
    tap(/^Next/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe("40 died in B-07.");
    tap("Back");
    tap("Back");
    expect(screen.getByRole("button", { name: /^No$/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    expect((screen.getByLabelText("How many died?") as HTMLInputElement).value).toBe("40");
    tap("Back");
    expect(screen.getByRole("button", { name: /^Something's wrong/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("a breeder flock is asked about its cocks too", () => {
    render(<FarmDay batches={[batchOf(2, { breeder: true, liveCocks: 10 })]} today={TODAY} saved={null} />);
    tap(/^Something's wrong/);
    fireEvent.change(screen.getByLabelText("Any cocks died?"), { target: { value: "2" } });
    tap(/^Next/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe("2 cocks died in B-02.");
  });

  it("opens on today's day when it's logged, and Change it saves over it from its version", async () => {
    const saved = savedDay({
      version: 3,
      answers: {
        date: TODAY,
        batches: [
          {
            batchId: id(4),
            deaths: 3,
            culls: 0,
            cockDeaths: 0,
            signs: [],
            notes: "",
            photo: null,
            eggs: null,
            avgWeightGrams: null,
          },
        ],
        medicine: [],
        finished: [],
      },
      kept: [{ batchId: id(9), code: "B-09", logId: "l".repeat(24), deaths: 1, culls: 0 }],
    });
    respond = () => Response.json({ ...saved, version: 4 });
    render(<FarmDay batches={TEN} today={TODAY} saved={saved} />);
    expect(heading("Today is logged")).toBeTruthy();
    expect(sentence()).toBe("3 died in B-04. The other 8 batches are fine. B-09: 1 died (logged on its own).");
    tap(/Change it/);
    // It opens as it was said: something wrong, B-04 ticked, and B-09 (logged on its own) not offered.
    expect(screen.getByRole("button", { name: /^Something's wrong/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("B-09 was logged on its own today, and stays as it is.")).toBeTruthy();
    tap(/^Something's wrong/);
    expect(screen.getByRole("button", { name: /^B-04/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /^B-09/ })).toBeNull();
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("How many died?"), { target: { value: "4" } });
    tap(/^Next/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted()[0]).toMatchObject({ version: 3, batches: [{ batchId: id(4), deaths: 4 }] });
  });

  it("logged on another phone a moment ago: opens what's saved, to change it", async () => {
    respond = (call) =>
      call.method === "POST"
        ? Response.json(
            { error: { code: "day_logged", message: "The farm's day is already logged. Open it to change it." } },
            { status: 409 },
          )
        : Response.json({ day: savedDay() });
    render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    tap(/^Yes, all fine/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    tap(/Save/);
    await screen.findByRole("heading", { name: "Today is logged" });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/logs/day", `GET /api/logs/day?date=${TODAY}`]);
  });

  it("an earlier day: which day first, and what's saved for it opens", async () => {
    respond = () => Response.json({ day: null });
    render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    tap(/Logging an earlier day/);
    expect(heading("Which day are you logging?")).toBeTruthy();
    tap(/^Yesterday/);
    await waitFor(() => expect(calls.at(-1)?.url).toBe("/api/logs/day?date=2026-12-06"));
    tap(/^Next/);
    expect(heading("Is everything alright on the farm on 6 Dec?")).toBeTruthy();
    respond = () => Response.json(savedDay({ date: "2026-12-06" }), { status: 201 });
    tap(/^Yes, all fine/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted()[0]).toMatchObject({ date: "2026-12-06", batches: [] });
  });

  it("no birds: says so, and offers chicks going in", () => {
    render(<FarmDay batches={[]} today={TODAY} saved={null} />);
    expect(screen.getByText("No birds to log")).toBeTruthy();
  });
});

describe("the farm's day with no signal", () => {
  it("waits on the phone as one save; logged again, it changes that one", async () => {
    setOnline(false);
    const { unmount } = render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    tap(/^Yes, all fine/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const [first] = (await keptFor(ADA)).queued;
    expect(first).toMatchObject({ url: "/api/logs/day", body: { date: TODAY, batches: [] } });
    unmount();

    // Opened again: it shows the day waiting on this phone, and changing it changes that one.
    render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    expect(await screen.findByText("On this phone, waiting to send. Changing it changes that one.")).toBeTruthy();
    tap(/Change it/);
    expect(screen.getByRole("status").textContent).toBe(
      "This day is already logged on this phone, waiting to send. Saving changes it.",
    );
    tap(/^Something's wrong/);
    tap(/^B-02/);
    tap(/^Next/);
    tap("Droopy");
    tap(/^Next/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe("B-02: droopy. The other 9 batches are fine.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const kept = (await keptFor(ADA)).queued;
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      requestId: first.requestId,
      body: { batches: [{ batchId: id(2), signs: ["droopy"] }] },
    });
    expect(calls).toEqual([]);
  });

  it("includes a batch placed on this phone, and waits behind it", async () => {
    setOnline(false);
    const id = "9".repeat(24);
    await keepSnapshot({ farm: ADA.farmId, part: "choices" }, { houses: [{ id: "h2", name: "Pen B" }] });
    enqueue({
      requestId: "bat-0001-abcd",
      url: "/api/batches",
      body: {
        id,
        type: "broiler",
        houseId: "h2",
        placedOn: TODAY,
        breed: "Ross 308",
        delivered: 300,
        deadOnArrival: 0,
        freeExtras: 0,
        ageAtPlacementDays: 0,
      },
      label: "300 chicks in Pen B",
      savedAt: new Date().toISOString(),
    });
    render(<FarmDay batches={TEN} today={TODAY} saved={null} />);
    // Eleven now: the ten on the server, and the new one on this phone.
    expect(await screen.findByText("11 batches: no deaths, eating and drinking as normal.")).toBeTruthy();
    tap(/^Yes, all fine/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe("All 11 batches fine.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const [, day] = (await keptFor(ADA)).queued;
    expect(day).toMatchObject({
      url: "/api/logs/day",
      body: { batches: [{ batchId: id, deaths: 0 }] },
      after: [{ requestId: "bat-0001-abcd", field: "batches.0.batchId" }],
    });
  });
});
