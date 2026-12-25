// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BatchSheet } from "./batch-sheet";
import { BatchesBoard } from "./batches-board";
import { BookChicksSheet } from "./book-chicks";
import type { BatchView } from "@/lib/batches/service";
import { setActingFarm } from "@/lib/farms/acting";
import type { HouseView } from "@/lib/houses/service";
import { WorkspaceProvider } from "@/lib/workspace";

const replace = vi.fn();
const refresh = vi.fn();
const query = vi.hoisted(() => ({ params: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh, push: vi.fn() }),
  usePathname: () => "/batches",
  useSearchParams: () => new URLSearchParams(query.params),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const TODAY = "2026-12-10";
const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

const batch = (id: string, code: string, farmId: string, houseName: string) =>
  ({
    id,
    code,
    farmId,
    type: "broiler",
    houseId: `h-${farmId}`,
    houseName,
    breed: "Ross 308",
    placedOn: "2026-11-20",
    ageAtPlacementDays: 0,
    ageDays: 20,
    targetSellAgeDays: 42,
    status: "active",
    phase: "active",
    placed: 1000,
    liveBirds: 990,
  }) as BatchView & { farmId: string };

const house = (id: string, name: string, farmId: string) =>
  ({
    id,
    name,
    farmId,
    capacity: 5000,
    occupied: 0,
    batchCount: 0,
    status: "active",
    system: "deep-litter",
    version: 0,
  }) as HouseView & { farmId: string };

const HOUSES = [
  house("hn1", "North house", "f1"),
  house("hs1", "South house A", "f2"),
  house("hs2", "South house B", "f2"),
];

const inWorkspace = (ui: React.ReactNode, { allFarms = true } = {}) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={FARMS}
      farmId="f1"
      allFarms={allFarms}
      canSeeAll
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );

let sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[];
beforeEach(() => {
  sent = [];
  query.params = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // The sheet's "How this works" asks for its guide: not part of booking.
      if (url.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      sent.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : {},
      });
      return new Response(JSON.stringify(batch("new", "B-2026-09", "f2", "South house B")), { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setActingFarm(null);
  vi.clearAllMocks();
});

describe("the batches list on every farm", () => {
  it("shows both farms' batches, each with its farm, and filters by farm", async () => {
    inWorkspace(
      <BatchesBoard
        batches={[batch("b1", "B-2026-01", "f1", "North house"), batch("b2", "B-2026-02", "f2", "South house A")]}
        houses={HOUSES}
        today={TODAY}
        canWrite
        canManageHouses
      />,
    );
    const cards = () => screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/batches/b"));
    expect(cards().map((c) => c.textContent)).toEqual([
      expect.stringContaining("North site · North house · Ross 308"),
      expect.stringContaining("South site · South house A · Ross 308"),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(cards()[0].textContent).toContain("B-2026-02");
  });

  it("doesn't name the farm on one farm", () => {
    inWorkspace(
      <BatchesBoard
        batches={[batch("b1", "B-2026-01", "f1", "North house")]}
        houses={HOUSES}
        today={TODAY}
        canWrite
        canManageHouses
      />,
      { allFarms: false },
    );
    expect(screen.getByText("North house · Ross 308")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Farm:/ })).toBeNull();
  });

  it("sends a booked batch's pick up to its own farm", async () => {
    query.params = "pickup=b2";
    const booked = { ...batch("b2", "B-2026-02", "f2", "South house A"), phase: "planned" as const, version: 0 };
    inWorkspace(<BatchesBoard batches={[booked]} houses={HOUSES} today={TODAY} canWrite canManageHouses />);
    const sheet = screen.getByRole("dialog");
    // The houses offered are the batch's farm's.
    fireEvent.click(within(sheet).getByRole("combobox", { name: "Into house" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["South house A", "South house B"]);
    fireEvent.click(screen.getByRole("option", { name: "South house A" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /in the house/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].url).toBe("/api/batches/b2/pickup");
    expect(sent[0].headers["x-fowlex-farm"]).toBe("f2");
  });
});

describe("paying for booked chicks", () => {
  const zartech = [{ id: "h".repeat(24), name: "Zartech", chicks: true, payable: true }];
  const book = (canPay: boolean, features?: string[]) =>
    render(
      <WorkspaceProvider
        me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
        batches={[]}
        {...(features && { features: features as never })}
      >
        <BookChicksSheet
          houses={HOUSES}
          hatcheries={zartech}
          last={null}
          today={TODAY}
          canPay={canPay}
          onClose={vi.fn()}
        />
      </WorkspaceProvider>,
    );

  it("offers Pay now with Paystack only when it can work", () => {
    book(true);
    expect(screen.queryByText("Pay now with Paystack")).not.toBeNull();
    cleanup();
    // Not an owner, or online payments not on the plan: not offered at all.
    book(false);
    expect(screen.queryByText("Pay now with Paystack")).toBeNull();
    cleanup();
    book(true, []);
    expect(screen.queryByText("Pay now with Paystack")).toBeNull();
  });
});

describe("booking chicks while every farm is in view", () => {
  it("asks which farm, offers its houses, and sends the batch there", async () => {
    inWorkspace(
      <BookChicksSheet houses={HOUSES} hatcheries={[]} last={null} today={TODAY} canPay={false} onClose={vi.fn()} />,
    );
    const sheet = screen.getByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("How many chicks"), { target: { value: "1000" } });
    fireEvent.change(within(sheet).getByLabelText("Breed"), { target: { value: "Ross 308" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Book chicks" }));
    // Nothing goes until a farm is chosen.
    expect(within(sheet).getByText("Choose which farm this is for.")).toBeTruthy();
    expect(sent).toHaveLength(0);

    fireEvent.click(within(sheet).getByRole("combobox", { name: "Farm" }));
    fireEvent.click(screen.getByRole("option", { name: /South site/ }));
    fireEvent.click(within(sheet).getByRole("combobox", { name: "Into house" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["South house A", "South house B"]);
    fireEvent.click(screen.getByRole("option", { name: "South house B" }));

    fireEvent.click(within(sheet).getByRole("button", { name: "Book chicks" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].url).toBe("/api/batches");
    expect(sent[0].headers["x-fowlex-farm"]).toBe("f2");
    expect(sent[0].body).toMatchObject({ booking: true, houseId: "hs2", delivered: 1000, breed: "Ross 308" });
  });

  it("shows the server's refusal of a farm on the farm field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { code: "not_found", message: "That farm isn't one of yours.", field: "farmId" } }),
            { status: 404 },
          ),
      ),
    );
    inWorkspace(
      <BookChicksSheet houses={HOUSES} hatcheries={[]} last={null} today={TODAY} canPay={false} onClose={vi.fn()} />,
    );
    const sheet = screen.getByRole("dialog");
    fireEvent.click(within(sheet).getByRole("combobox", { name: "Farm" }));
    fireEvent.click(screen.getByRole("option", { name: /North site/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Book chicks" }));
    expect(await within(sheet).findByText("That farm isn't one of yours.")).toBeTruthy();
  });
});

describe("placing chicks already here while every farm is in view", () => {
  it("asks which farm first and offers only its houses", async () => {
    inWorkspace(<BatchSheet open onClose={vi.fn()} onSaved={vi.fn()} houses={HOUSES} today={TODAY} canManageHouses />);
    const sheet = screen.getByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Place batch" }));
    expect(await within(sheet).findByText("Choose which farm this is for.")).toBeTruthy();
    expect(sent).toHaveLength(0);

    fireEvent.click(within(sheet).getByRole("combobox", { name: "Farm" }));
    fireEvent.click(screen.getByRole("option", { name: /North site/ }));
    fireEvent.click(within(sheet).getByRole("combobox", { name: "House" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("North house")]);
  });

  it("doesn't ask on one farm", () => {
    inWorkspace(
      <BatchSheet open onClose={vi.fn()} onSaved={vi.fn()} houses={HOUSES.slice(0, 1)} today={TODAY} canManageHouses />,
      { allFarms: false },
    );
    expect(screen.queryByRole("combobox", { name: "Farm" })).toBeNull();
  });
});
