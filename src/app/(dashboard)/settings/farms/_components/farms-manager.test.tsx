// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmsManager } from "./farms-manager";
import type { FarmView } from "@/lib/farms/manage";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const NORTH: FarmView = {
  id: "f1",
  name: "North site",
  state: "Ogun",
  address: "Km 4, Abeokuta road",
  logTime: "07:00",
  status: "active",
  houses: 2,
  liveBirds: 1000,
};
const OLD: FarmView = {
  ...NORTH,
  id: "f3",
  name: "Old site",
  state: "",
  address: "",
  houses: 1,
  liveBirds: 0,
  status: "closed",
};

/** A server that keeps the farms it's sent, and refuses to close one with birds on it. */
function server(farms: FarmView[]) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    // Which guide explains a screen: asked once, by "How this works".
    if (url === "/api/help/screens") return new Response(JSON.stringify({ screens: {} }));
    sent.push({ url, method: init?.method ?? "GET", body });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url === "/api/farms") {
      const farm = { ...NORTH, ...body, id: "f2", houses: 0, liveBirds: 0 };
      farms.push(farm);
      return json(farm, 201);
    }
    const closing = url.match(/^\/api\/farms\/(\w+)\/close$/);
    if (closing) {
      const farm = farms.find((f) => f.id === closing[1])!;
      if (farm.liveBirds > 0)
        return json(
          {
            error: {
              code: "has_birds",
              message: `${farm.name} still has ${farm.liveBirds.toLocaleString("en-NG")} live birds. Sell or close its batches first.`,
            },
          },
          409,
        );
      return json({ ...farm, status: "closed" });
    }
    return json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  return sent;
}

beforeEach(() => {
  router.refresh.mockReset();
  router.push.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FarmsManager", () => {
  it("shows each farm with its state, address, houses and live birds", () => {
    server([NORTH, OLD]);
    render(<FarmsManager farms={[NORTH, OLD]} />);
    const north = screen.getByRole("button", { name: "North site. Edit" });
    expect(within(north).getByText("Working")).toBeTruthy();
    expect(north.textContent).toContain("1,000 live birds");
    expect(north.textContent).toContain("2 houses · Ogun · Km 4, Abeokuta road");
    expect(within(screen.getByRole("button", { name: "Old site, closed. Edit" })).getByText("Closed")).toBeTruthy();
    expect(screen.getByText(/working farm/).textContent).toBe("1 working farm · 1 closed");
    // Only a working farm's houses can be opened.
    expect(screen.getByRole("button", { name: "Houses on North site" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Houses on Old site" })).toBeNull();
  });

  it("adds a farm in three questions, the state already chosen, and lists it once the page comes back", async () => {
    const farms = [NORTH];
    const sent = server(farms);
    const { rerender } = render(<FarmsManager farms={farms} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add farm" })[0]);
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("heading", { name: "Add a farm" })).toBeTruthy();
    expect(within(sheet).getByText("Step 1 of 3")).toBeTruthy();
    // A name is needed before it goes on.
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Give the farm a name, like South site.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("The farm's name"), { target: { value: "  South   site " } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    // The state the other farms are in is the usual one.
    expect(screen.getByRole("heading", { name: "Which state is South site in?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ogun/ }).textContent).toContain("Usually this");
    fireEvent.change(screen.getByPlaceholderText("Search the states"), { target: { value: "oyo" } });
    fireEvent.click(screen.getByRole("button", { name: /^Oyo/ }));

    expect(screen.getByRole("heading", { name: "Where is it?" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Address or landmark"), { target: { value: "Ring road" } });
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Add South site, in Oyo, at Ring road. Its day is logged by 7am.",
    );
    // The log time is "More detail".
    fireEvent.click(screen.getByRole("button", { name: "More detail" }));
    fireEvent.click(screen.getByRole("radio", { name: "8:30am" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Add South site" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("South site added."));
    expect(sent[0]).toEqual({
      url: "/api/farms",
      method: "POST",
      body: { name: "South site", state: "Oyo", address: "Ring road", logTime: "08:30" },
    });
    expect(router.refresh).toHaveBeenCalled();

    rerender(<FarmsManager farms={[...farms]} />);
    expect(screen.getByRole("button", { name: "South site. Edit" }).textContent).toContain(
      "0 houses · Oyo · Ring road",
    );
  });

  it("takes a name already used back to the name's question, keeping the rest", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/help/screens"
          ? new Response(JSON.stringify({ screens: {} }))
          : new Response(
              JSON.stringify({
                error: {
                  code: "duplicate_name",
                  field: "name",
                  message: "There's already a farm called North site. Use another name.",
                },
              }),
              { status: 409 },
            ),
      ),
    );
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add farm" })[0]);
    fireEvent.change(screen.getByLabelText("The farm's name"), { target: { value: "North site" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Ogun/ }));
    fireEvent.change(screen.getByLabelText("Address or landmark"), { target: { value: "Ring road" } });
    fireEvent.click(screen.getByRole("button", { name: "Add North site" }));
    expect(await screen.findByText("There's already a farm called North site. Use another name.")).toBeTruthy();
    expect(screen.getByLabelText("The farm's name")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("The farm's name"), { target: { value: "North annex" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Ogun/ }));
    expect((screen.getByLabelText("Address or landmark") as HTMLTextAreaElement).value).toBe("Ring road");
  });

  it("goes back keeping the answers", () => {
    server([NORTH]);
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add farm" })[0]);
    fireEvent.change(screen.getByLabelText("The farm's name"), { target: { value: "South site" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByLabelText("The farm's name") as HTMLInputElement).value).toBe("South site");
  });

  it("says why a farm with birds on it can't be closed", async () => {
    server([NORTH]);
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getByRole("button", { name: "North site. Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Close this farm" }));
    const confirm = await screen.findByRole("heading", { name: "Close North site?" });
    fireEvent.click(within(confirm.closest("dialog")!).getByRole("button", { name: "Close farm" }));
    expect(
      await screen.findByText("North site still has 1,000 live birds. Sell or close its batches first."),
    ).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("closes an empty farm, and opens a closed one again", async () => {
    const empty = { ...NORTH, id: "f2", name: "South site", liveBirds: 0 };
    const sent = server([NORTH, empty, OLD]);
    render(<FarmsManager farms={[NORTH, empty, OLD]} />);
    fireEvent.click(screen.getByRole("button", { name: "South site. Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Close this farm" }));
    const confirm = await screen.findByRole("heading", { name: "Close South site?" });
    fireEvent.click(within(confirm.closest("dialog")!).getByRole("button", { name: "Close farm" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("South site closed."));

    fireEvent.click(screen.getByRole("button", { name: "Old site, closed. Edit" }));
    expect(screen.getByText(/This farm is closed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Old site again" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Old site is open again."));
    expect(sent.map((s) => s.url)).toEqual(["/api/farms/f2/close", "/api/farms/f3/reopen"]);
  });

  it("shows a farm's answers, and changes one with one question", async () => {
    const sent = server([NORTH]);
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getByRole("button", { name: "North site. Edit" }));
    const answers = screen.getByRole("dialog");
    expect(within(answers).getByRole("button", { name: /Daily log by\s*7am/ })).toBeTruthy();
    fireEvent.click(within(answers).getByRole("button", { name: /^Name\s*North site/ }));
    expect(screen.getByRole("heading", { name: "Rename the farm" })).toBeTruthy();
    // Back goes to the answers, nothing sent.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: /^Name\s*North site/ }));
    fireEvent.change(screen.getByLabelText("The farm's name"), { target: { value: "North farm" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("North farm saved."));
    expect(sent).toEqual([
      {
        url: "/api/farms/f1",
        method: "PATCH",
        body: {
          name: "North farm",
          state: "Ogun",
          address: "Km 4, Abeokuta road",
          logTime: "07:00",
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it("changes the state with a tap", async () => {
    const sent = server([NORTH]);
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getByRole("button", { name: "North site. Edit" }));
    fireEvent.click(screen.getByRole("button", { name: /^State\s*Ogun/ }));
    fireEvent.change(screen.getByPlaceholderText("Search the states"), { target: { value: "lagos" } });
    fireEvent.click(screen.getByRole("button", { name: /^Lagos/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("North site saved."));
    expect(sent[0]).toMatchObject({ method: "PATCH", body: { state: "Lagos" } });
  });

  it("opens a farm's houses by moving to that farm", async () => {
    const sent = server([NORTH]);
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getByRole("button", { name: "Houses on North site" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/settings/houses"));
    expect(sent[0]).toEqual({ url: "/api/farms/current", method: "POST", body: { farm: "f1" } });
  });

  it("says so when a farm's houses couldn't be opened", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    render(<FarmsManager farms={[NORTH]} />);
    fireEvent.click(screen.getByRole("button", { name: "Houses on North site" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("North site couldn't be opened. Try again."));
    expect(router.push).not.toHaveBeenCalled();
  });
});
