// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CandleFlow, MoveFlow } from "./candle-flow";
import { HatchFlow } from "./hatch-flow";
import { SetEggsFlow } from "./set-eggs-flow";
import { forgetHelpLinks } from "@/components/help/help-link";
import type { SetChoices, SettingView } from "@/lib/hatchery/settings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-10";
const FLOCK = "f".repeat(24);
const INC = "i".repeat(24);
const setting = (over: Partial<SettingView> = {}) =>
  ({
    id: "s1",
    version: 3,
    number: "S-2026-04",
    flockId: FLOCK,
    flockCode: "B-2026-01",
    incubatorId: INC,
    incubatorName: "Incubator A",
    eggs: 600,
    eggsIn: 555,
    day: 21,
    candling: { on: "2026-11-27", clear: 40, earlyDead: 5, clearsTo: "sold" },
    transfer: null,
    hatch: null,
    ...over,
  }) as SettingView;

let sent: { url: string; body: Record<string, unknown> }[];
let reply: (url: string) => unknown;
beforeEach(() => {
  sent = [];
  reply = () => ({});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // "How this works" asks which guide explains each sheet: the hatchery guide lists them all.
      if (url === "/api/help/screens") {
        const guide = { slug: "hatchery", title: "Run your hatchery", summary: "" };
        return new Response(
          JSON.stringify({
            screens: Object.fromEntries(
              ["sheet:set-eggs", "sheet:candle", "sheet:move-eggs", "sheet:hatch"].map((k) => [k, guide]),
            ),
          }),
          { status: 200 },
        );
      }
      if (init?.body) sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(reply(url)), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });

describe("setting eggs", () => {
  const choices = (over: Partial<SetChoices> = {}): SetChoices => ({
    flocks: [
      {
        id: FLOCK,
        code: "B-2026-01",
        breed: "Isa Brown",
        days: [
          { date: "2026-12-09", good: 900, left: 600 },
          { date: "2026-12-08", good: 870, left: 0 },
        ],
      },
    ],
    incubators: [{ id: INC, name: "Incubator A", capacity: 1000, room: 1000 }],
    hatchers: [],
    ...over,
  });

  it("with one flock, one day and one incubator, asks only how many", async () => {
    reply = () => ({ number: "S-2026-05", eggs: 600, incubatorName: "Incubator A", hatchOn: "2026-12-31" });
    const onDone = vi.fn();
    render(<SetEggsFlow choices={choices()} today={TODAY} start={{}} onClose={vi.fn()} onDone={onDone} />);
    expect(heading("How many eggs?")).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect((screen.getByLabelText("Eggs to set") as HTMLInputElement).value).toBe("600");
    tap(/^Next/);
    expect(
      screen.getByText(
        "Set 600 eggs from B-2026-01, collected 9 Dec, in Incubator A today. They hatch on 31 Dec, and leave the egg stock now.",
      ),
    ).toBeTruthy();
    tap(/^Set 600 eggs/);
    await vi.waitFor(() =>
      expect(onDone).toHaveBeenCalledWith("S-2026-05: 600 eggs set in Incubator A, hatching 31 Dec."),
    );
    expect(sent[0]).toEqual({
      url: "/api/hatchery/settings",
      body: {
        flockId: FLOCK,
        incubatorId: INC,
        collectedOn: "2026-12-09",
        setOn: TODAY,
        eggs: 600,
        requestId: expect.any(String),
      },
    });
  });

  it("asks the flock, the day and the incubator when there's a choice", () => {
    const other = "o".repeat(24);
    render(
      <SetEggsFlow
        choices={choices({
          flocks: [
            ...choices().flocks,
            {
              id: other,
              code: "B-2026-02",
              breed: "Isa Brown",
              days: [
                { date: "2026-12-09", good: 300, left: 300 },
                { date: "2026-12-08", good: 280, left: 200 },
              ],
            },
          ],
          incubators: [
            { id: INC, name: "Incubator A", capacity: 1000, room: 100 },
            { id: "j".repeat(24), name: "Incubator B", capacity: 1000, room: 800 },
          ],
        })}
        today={TODAY}
        start={{}}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />,
    );
    expect(heading("Which breeder flock are the eggs from?")).toBeTruthy();
    tap(/^B-2026-02/);
    expect(heading("Which day's eggs?")).toBeTruthy();
    tap(/^8 Dec/);
    expect((screen.getByLabelText("Eggs to set") as HTMLInputElement).value).toBe("200");
    tap(/^Next/);
    expect(heading("Which incubator?")).toBeTruthy();
    // The one with room for them is chosen for them; one without room can't be.
    expect(screen.getByRole("button", { name: /^Incubator B/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^Incubator A/ }).textContent).toContain("No room for 200");
  });

  it("says why there's nothing to set", () => {
    render(
      <SetEggsFlow choices={choices({ flocks: [] })} today={TODAY} start={{}} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    expect(screen.getByText("No breeder flock")).toBeTruthy();
    cleanup();
    render(
      <SetEggsFlow choices={choices({ incubators: [] })} today={TODAY} start={{}} onClose={vi.fn()} onDone={vi.fn()} />,
    );
    expect(screen.getByText("No incubator yet")).toBeTruthy();
  });
});

describe("candling and the move", () => {
  it("asks the clear eggs, the early dead, and what happens to the clears only when there are some", async () => {
    reply = () => ({ number: "S-2026-04", fertility: 93, eggsIn: 555 });
    const onDone = vi.fn();
    render(
      <CandleFlow setting={setting({ candling: null, eggsIn: 600 })} today={TODAY} onClose={vi.fn()} onDone={onDone} />,
    );
    expect(heading("How many clear eggs?")).toBeTruthy();
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Clear eggs"), { target: { value: "40" } });
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Early dead"), { target: { value: "5" } });
    tap(/^Next/);
    expect(heading("What happens to the clear eggs?")).toBeTruthy();
    tap(/^Thrown away/);
    expect(
      screen.getByText(
        "S-2026-04: 40 clear and 5 early dead of 600 eggs, 93.3% fertile. 555 eggs stay in. The clear eggs are thrown away.",
      ),
    ).toBeTruthy();
    tap(/^Save candling/);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent[0].body).toEqual({
      on: TODAY,
      clear: 40,
      earlyDead: 5,
      clearsTo: "discarded",
      version: 3,
      requestId: expect.any(String),
    });
  });

  it("skips the clears' question with none clear", () => {
    render(<CandleFlow setting={setting({ candling: null })} today={TODAY} onClose={vi.fn()} onDone={vi.fn()} />);
    tap(/^Next/);
    tap(/^Next/);
    expect(heading("Is this right?")).toBeTruthy();
  });

  it("moves to the hatcher: the late dead, then where", async () => {
    const onDone = vi.fn();
    reply = () => ({ number: "S-2026-04", eggsIn: 545, transfer: { hatcherName: "Hatcher 1" } });
    render(
      <MoveFlow
        setting={setting({ day: 18 })}
        hatchers={[
          { id: INC, name: "Incubator A" },
          { id: "h".repeat(24), name: "Hatcher 1" },
        ]}
        today={TODAY}
        onClose={vi.fn()}
        onDone={onDone}
      />,
    );
    expect(heading("How many late dead?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Late dead"), { target: { value: "10" } });
    tap(/^Next/);
    // Its own incubator is "stay", not a hatcher to move to.
    expect(screen.queryAllByRole("button", { name: /^Incubator A/ })).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Stay in Incubator A" })).toBeTruthy();
    tap(/^Hatcher 1/);
    expect(screen.getByText("S-2026-04: 10 late dead taken out, 545 eggs move to Hatcher 1 to hatch.")).toBeTruthy();
    tap(/^Save the move/);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith("S-2026-04: 545 eggs in Hatcher 1."));
    expect(sent[0].body).toEqual({
      on: TODAY,
      lateDead: 10,
      hatcherId: "h".repeat(24),
      version: 3,
      requestId: expect.any(String),
    });
  });
});

describe("“How this works” on every hatchery flow", () => {
  it("opens the hatchery guide from set eggs, candling, the move and the hatch", async () => {
    const choices = {
      flocks: [{ id: FLOCK, code: "B-2026-01", breed: "", days: [{ date: "2026-12-09", good: 9, left: 9 }] }],
      incubators: [{ id: INC, name: "A", capacity: 10, room: 10 }],
      hatchers: [],
    };
    for (const flow of [
      <SetEggsFlow key="s" choices={choices} today={TODAY} start={{}} onClose={vi.fn()} onDone={vi.fn()} />,
      <CandleFlow key="c" setting={setting()} today={TODAY} onClose={vi.fn()} onDone={vi.fn()} />,
      <MoveFlow key="m" setting={setting()} hatchers={[]} today={TODAY} onClose={vi.fn()} onDone={vi.fn()} />,
      <HatchFlow
        key="h"
        setting={setting()}
        houses={[]}
        canPlace={false}
        today={TODAY}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />,
    ]) {
      forgetHelpLinks();
      render(flow);
      expect(await screen.findByRole("button", { name: "How this works" })).toBeTruthy();
      cleanup();
    }
  });
});

describe("hatch day", () => {
  const houses = [
    { id: "h1", name: "House 1", inUse: true, birds: 900 },
    { id: "h3", name: "House 3", inUse: false, birds: 0 },
  ];

  it("makes its batch with the breed from the flock, and works out the eggs that didn't hatch", async () => {
    reply = (url) =>
      url.endsWith("/hatch-cost")
        ? { eggValueKobo: 5_400_000, hatcheryKobo: 0 }
        : { number: "S-2026-04", hatch: { good: 540, batchCode: "B-2026-10", ofSet: 90 } };
    const onDone = vi.fn();
    render(
      <HatchFlow
        setting={setting()}
        flockBreed="Isa Brown"
        houses={houses}
        canPlace
        today={TODAY}
        onClose={vi.fn()}
        onDone={onDone}
      />,
    );
    expect(heading("How many chicks hatched?")).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Chicks hatched"), { target: { value: "550" } });
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Culled"), { target: { value: "10" } });
    tap(/^Next/);
    expect(heading("Where do the 540 chicks go?")).toBeTruthy();
    tap(/^Into a new batch/);
    tap(/^Layers/);
    // Only the empty house.
    expect(screen.queryByRole("button", { name: /^House 1/ })).toBeNull();
    tap(/^House 3/);
    expect(
      await screen.findByText(
        "S-2026-04 hatched 550 chicks, 10 culled. 540 chicks go into a new batch of Isa Brown layers in House 3, starting today. That's 91.7% of the eggs set, about ₦100 a chick.",
      ),
    ).toBeTruthy();
    tap(/^Put 540 in/);
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent[0].body).toEqual({
      on: TODAY,
      hatched: 550,
      culls: 10,
      deadInShell: 5,
      to: "batch",
      batch: { type: "layer", houseId: "h3", breed: "Isa Brown" },
      version: 3,
      confirm: false,
      requestId: expect.any(String),
    });
  });

  it("puts them in stock without asking where, for someone who can't place a batch", async () => {
    render(
      <HatchFlow
        setting={setting()}
        houses={houses}
        canPlace={false}
        today={TODAY}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />,
    );
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say how many chicks hatched.");
    fireEvent.change(screen.getByLabelText("Chicks hatched"), { target: { value: "500" } });
    tap(/^Next/);
    tap(/^Next/);
    expect(screen.getByText(/500 chicks go into stock as day-old chicks to sell\./)).toBeTruthy();
    tap("More detail");
    fireEvent.change(screen.getByLabelText("Dead in the shell"), { target: { value: "50" } });
    tap(/^Put 500 in stock/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ hatched: 500, culls: 0, deadInShell: 50, to: "stock" });
  });
});
