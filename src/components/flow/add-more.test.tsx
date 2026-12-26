// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowHost, useFlows } from "./host";
import { SpendFlow } from "@/app/(dashboard)/expenses/_components/spend-flow";
import { SimpleLog } from "@/app/(dashboard)/log/_components/simple-log";
import { AdvanceFlow } from "@/app/(dashboard)/people/[id]/_components/advance-flow";
import { DEFAULT_CATEGORIES } from "@/lib/expenses/categories";
import type { ItemView } from "@/lib/inventory/items";
import type { EmployeeView } from "@/lib/people/service";
import { WorkspaceProvider } from "@/lib/workspace";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/log",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/logs/service", () => ({ NO_TOTALS: {} }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const TODAY = "2026-12-26";
const ALL = ["inventory.write", "settings.manage", "people.write", "batch.write", "supplier.write"];

let sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
let options: () => Response;
beforeEach(() => {
  sent = [];
  refresh.mockReset();
  window.localStorage.clear();
  options = () => Response.json({ houses: [], hatcheries: [], last: null, canPay: false, canManageHouses: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === "/api/batches/chicks") return options();
      if (method === "GET") return Response.json({});
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, method, body });
      const id = { "/api/inventory/items": "i", "/api/houses": "h", "/api/employees": "e" }[url] ?? "x";
      return Response.json(
        {
          id: id.repeat(24),
          version: 0,
          occupied: 0,
          batchCount: 0,
          archived: false,
          onHand: 0,
          status: "active",
          ...body,
        },
        { status: 201 },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const shell = (node: React.ReactNode, allowed = ALL) =>
  render(
    <WorkspaceProvider me={{ id: "u", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
      <FlowHost allowed={allowed} termsDays={14}>
        {node}
      </FlowHost>
    </WorkspaceProvider>,
  );

const feed = { id: "f".repeat(24), name: "Starter feed", category: "feed", unit: "bag", archived: false } as ItemView;

describe("adding an item while spending", () => {
  it("adds Wood shavings in three questions and goes back to the spend with it chosen", async () => {
    shell(
      <SpendFlow
        categories={DEFAULT_CATEGORIES}
        suppliers={[]}
        items={[feed]}
        batches={[]}
        today={TODAY}
        canPay={false}
        onSaved={vi.fn()}
        onFull={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    tap(/^Stock/);
    expect(heading("What did you buy?")).toBeTruthy();
    // Added here, not in the full form.
    expect(screen.queryByRole("button", { name: /Something not in the store yet/ })).toBeNull();
    tap(/^Add a new item/);
    // 1: its name.
    expect(heading("What's it called?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Wood shavings" } });
    tap(/^Next/);
    // 2: what kind (its unit follows), chosen already from the name.
    expect(heading("What kind of thing is Wood shavings?")).toBeTruthy();
    tap(/^Next/);
    // 3: counted in the store or logged every day.
    expect(heading("How do you keep track of Wood shavings?")).toBeTruthy();
    tap(/^Count what's left/);
    expect(screen.getByText("Wood shavings goes in the store as litter, counted in bags.")).toBeTruthy();
    tap("Save");

    await waitFor(() => expect(heading("How many bags?")).toBeTruthy());
    expect(sent).toEqual([
      expect.objectContaining({
        url: "/api/inventory/items",
        body: expect.objectContaining({ name: "Wood shavings", category: "litter", logDaily: false }),
      }),
    ]);
    expect(refresh).toHaveBeenCalled();
    // Back: the new item is on the list, chosen.
    tap("Back");
    expect(screen.getByRole("button", { name: /^Wood shavings/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the full form for a role that can't add to the store", () => {
    shell(
      <SpendFlow
        categories={DEFAULT_CATEGORIES}
        suppliers={[]}
        items={[feed]}
        batches={[]}
        today={TODAY}
        canPay={false}
        onSaved={vi.fn()}
        onFull={vi.fn()}
        onClose={vi.fn()}
      />,
      ["supplier.write"],
    );
    tap(/^Stock/);
    expect(screen.getByRole("button", { name: /Something not in the store yet/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Add a new item/ })).toBeNull();
  });
});

describe("chicks going in from the daily log, with no houses yet", () => {
  it("adds a house by its name and size, and carries on with the chicks", async () => {
    shell(<SimpleLog batches={[]} logged={[]} marks={[]} feeds={[]} health={[]} stock={[]} today={TODAY} />);
    expect(screen.getByText("No birds to log")).toBeTruthy();
    tap(/Chicks go in/);
    expect(await screen.findByRole("heading", { name: "What are the chicks for?" })).toBeTruthy();
    tap(/Grown for meat/);
    expect(heading("Which house are they going into?")).toBeTruthy();
    tap(/^Add a new house/);
    // Its name, then how many birds it holds: nothing else.
    expect(heading("What do you call this house?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("The house's name"), { target: { value: "Pen A" } });
    tap(/^Next/);
    expect(heading("How many birds does Pen A hold?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Birds it holds"), { target: { value: "2000" } });
    expect(screen.getByText("Add Pen A, holding 2,000 birds.")).toBeTruthy();
    tap("Add Pen A");

    await waitFor(() => expect(heading("How many chicks came?")).toBeTruthy());
    expect(sent[0]).toMatchObject({ url: "/api/houses", body: { name: "Pen A", capacity: 2000 } });
    // Back: the new house is chosen.
    tap("Back");
    expect(screen.getByRole("button", { name: /^Pen A/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says so when what chicks need can't be fetched", async () => {
    options = () => Response.json({ error: { code: "network", message: "Fowlex had a problem." } }, { status: 500 });
    shell(<SimpleLog batches={[]} logged={[]} marks={[]} feeds={[]} health={[]} stock={[]} today={TODAY} />);
    tap(/Chicks go in/);
    expect((await screen.findByRole("alert")).textContent).toBe("Fowlex had a problem.");
  });

  it("isn't offered to a role that can't add a batch", () => {
    shell(<SimpleLog batches={[]} logged={[]} marks={[]} feeds={[]} health={[]} stock={[]} today={TODAY} />, []);
    expect(screen.queryByRole("button", { name: /Chicks go in/ })).toBeNull();
  });
});

const ADE = { id: "a".repeat(24), name: "Ade Bello", job: "Farm hand", status: "active", bank: null } as EmployeeView;

describe("an advance for someone new", () => {
  it("adds the person by name, job and pay, and lands on them", async () => {
    shell(<AdvanceFlow people={[ADE]} today={TODAY} canSend={false} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(heading("Who is the advance for?")).toBeTruthy();
    tap(/^Add a new person/);
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "Musa Ali" } });
    tap(/^Next/);
    tap(/^Security/);
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText(/pay/i), { target: { value: "50000" } });
    tap(/^Next/);
    // No phone question here: straight to the sentence.
    expect(screen.getByText(/^Add Musa Ali as security, on ₦50,000 a month\./)).toBeTruthy();
    tap("Add Musa");

    await waitFor(() => expect(heading("How much is Musa's advance?")).toBeTruthy());
    expect(sent[0]).toMatchObject({
      url: "/api/employees",
      body: { name: "Musa Ali", job: "Security", rateKobo: 5_000_000 },
    });
    fireEvent.change(screen.getByLabelText("How much"), { target: { value: "10000" } });
    tap(/^Next/);
    tap(/^Cash/);
    tap(/^1 month/);
    fireEvent.click(screen.getAllByRole("button", { name: /'s pay/ })[0]);
    tap("Save");
    await waitFor(() => expect(sent[1]).toMatchObject({ url: "/api/advances", body: { employeeId: sent[0].body.id } }));
  });

  it("gives one to someone already there", () => {
    shell(<AdvanceFlow people={[ADE]} today={TODAY} canSend={false} onClose={vi.fn()} onSaved={vi.fn()} />);
    tap(/^Ade Bello/);
    expect(heading("How much is Ade's advance?")).toBeTruthy();
  });
});

function Opener({ kind }: { kind: "item" | "house" | "person" | "batch" }) {
  const flows = useFlows();
  return (
    <button type="button" onClick={() => flows.open(kind, { prefill: { name: "Pen B" } })}>
      Open
    </button>
  );
}

describe("the new kinds, opened on their own", () => {
  it("adds a house given its name with one question", async () => {
    shell(<Opener kind="house" />);
    tap("Open");
    expect(heading("How many birds does Pen B hold?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Birds it holds"), { target: { value: "800" } });
    tap("Add Pen B");
    await waitFor(() => expect(sent[0]).toMatchObject({ url: "/api/houses", body: { name: "Pen B", capacity: 800 } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("books chicks by default", async () => {
    shell(<Opener kind="batch" />);
    tap("Open");
    expect(await screen.findByRole("heading", { name: "What are the chicks for?" })).toBeTruthy();
    expect(screen.getAllByText("Book chicks").length).toBeGreaterThan(0);
  });
});
