// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamManager } from "./team-manager";
import type { Team } from "@/lib/users/service";
import { WorkspaceProvider } from "@/lib/workspace";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
  { id: "f3", name: "East site", state: "Lagos" },
];

const team = (farms = FARMS): Team => ({
  farms,
  users: [
    {
      id: "u1",
      name: "Ada",
      email: "ada@fowlex.com",
      role: "owner",
      status: "active",
      access: { allFarms: true, farmIds: [] },
      farms: "All farms",
      lastLoginAt: null,
      isYou: true,
      photo: null,
    },
    {
      id: "u2",
      name: "Musa",
      email: "musa@fowlex.com",
      role: "manager",
      status: "active",
      access: { allFarms: false, farmIds: ["f1", "f2"] },
      farms: "North site, South site",
      lastLoginAt: null,
      isYou: false,
      photo: null,
    },
  ],
  invites: [],
});

function stub() {
  const sent: { url: string; method?: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/help/screens") return new Response(JSON.stringify({ screens: {} }));
      sent.push({ url, method: init?.method, body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify({ id: "i1" }), { status: 201 });
    }),
  );
  return sent;
}

const dialog = () => screen.getByRole("dialog");

describe("the team page", () => {
  it("shows each member's farms", () => {
    render(<TeamManager team={team()} />);
    expect(screen.getByText("All farms")).toBeTruthy();
    expect(screen.getByText("North site, South site")).toBeTruthy();
  });

  it("invites someone in four questions: email, what they do, the farms, then the sentence", async () => {
    const sent = stub();
    render(<TeamManager team={team()} />);
    fireEvent.click(screen.getByRole("button", { name: /Invite someone/ }));
    const sheet = dialog();
    expect(within(sheet).getByText("Step 1 of 4")).toBeTruthy();
    // An email that can't be one is said before anything is sent.
    fireEvent.change(within(sheet).getByLabelText("Their email"), { target: { value: "tunde" } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(await within(sheet).findByText("That email doesn't look right. Check it and try again.")).toBeTruthy();
    fireEvent.change(within(sheet).getByLabelText("Their email"), { target: { value: " tunde@fowlex.com " } });
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));

    // What they do, in plain words; what most of the team does is the usual.
    expect(within(sheet).getByRole("heading", { name: "What do they do?" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: /Manager/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet).getByRole("button", { name: /Farm hand/ }));

    // Every farm is the usual answer.
    expect(
      within(sheet)
        .getByRole("button", { name: /Every farm/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Invite tunde@fowlex.com as a farm hand, on every farm. The link in their email works once, for seven days.",
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Send the invite" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      url: "/api/users/invites",
      body: { email: "tunde@fowlex.com", role: "staff", allFarms: true, farmIds: [] },
    });
  });

  it("invites someone to the farms ticked, and waits for at least one", async () => {
    const sent = stub();
    render(<TeamManager team={team()} />);
    fireEvent.click(screen.getByRole("button", { name: /Invite someone/ }));
    fireEvent.change(within(dialog()).getByLabelText("Their email"), { target: { value: "kemi@fowlex.com" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: /Next/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /Sales/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /Only some farms/ }));
    // Nothing ticked yet: it says why instead of going on.
    fireEvent.click(within(dialog()).getByRole("button", { name: /Next/ }));
    expect(await within(dialog()).findByText("Tick at least one farm.")).toBeTruthy();

    fireEvent.click(within(dialog()).getByRole("button", { name: /East site/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /North site/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /East site/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /South site/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /Next/ }));
    expect(dialog().querySelector("[data-confirm]")!.textContent).toContain(
      "Invite kemi@fowlex.com to sell for you, on North site and South site.",
    );
    fireEvent.click(within(dialog()).getByRole("button", { name: "Send the invite" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ email: "kemi@fowlex.com", role: "sales", allFarms: false, farmIds: ["f1", "f2"] });
  });

  it("doesn't ask about farms when the business has one", () => {
    render(<TeamManager team={team(FARMS.slice(0, 1))} />);
    fireEvent.click(screen.getByRole("button", { name: /Invite someone/ }));
    expect(within(dialog()).getByText("Step 1 of 3")).toBeTruthy();
    expect(screen.queryByText("North site, South site")).toBeNull();
  });

  it("takes the server's word on the email back to its question", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/help/screens"
          ? new Response(JSON.stringify({ screens: {} }))
          : new Response(
              JSON.stringify({ error: { code: "exists", field: "email", message: "Musa is on the team already." } }),
              { status: 409 },
            ),
      ),
    );
    render(<TeamManager team={team(FARMS.slice(0, 1))} />);
    fireEvent.click(screen.getByRole("button", { name: /Invite someone/ }));
    fireEvent.change(within(dialog()).getByLabelText("Their email"), { target: { value: "musa@fowlex.com" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: /Next/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /Manager/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Send the invite" }));
    expect(await within(dialog()).findByText("Musa is on the team already.")).toBeTruthy();
    expect(within(dialog()).getByLabelText("Their email")).toBeTruthy();
  });

  it("changes a member's farms, starting from the ones they have", async () => {
    const sent = stub();
    render(<TeamManager team={team()} />);
    fireEvent.click(screen.getByRole("button", { name: "Manage Musa" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Change farms/ }));
    const farms = within(dialog());
    expect(farms.getByRole("heading", { name: "Which farms does Musa work on?" })).toBeTruthy();
    expect(farms.getByRole("button", { name: /North site/ }).getAttribute("aria-pressed")).toBe("true");
    expect(farms.getByRole("button", { name: /East site/ }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(farms.getByRole("button", { name: /South site/ }));
    fireEvent.click(farms.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      url: "/api/users/u2",
      method: "PATCH",
      body: { allFarms: false, farmIds: ["f1"] },
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("can put a member on every farm", async () => {
    const sent = stub();
    render(<TeamManager team={team()} />);
    fireEvent.click(screen.getByRole("button", { name: "Manage Musa" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Change farms/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: /Every farm/ }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ allFarms: true, farmIds: [] });
  });
});

describe("the team's name", () => {
  it("says who can sign in to the business, in its own name", () => {
    render(
      <WorkspaceProvider
        me={{ id: "u1", name: "Ada", email: "ada@greenacres.ng", role: "owner" }}
        farmName="Green Acres"
        batches={[]}
      >
        <TeamManager team={team()} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText("Everyone who can sign in to Green Acres, and the farms each works on.")).toBeTruthy();
    expect(screen.queryByText(/Fowlex Farms/)).toBeNull();
  });

  it("says it plainly when there's no name to give", () => {
    render(<TeamManager team={team()} />);
    expect(screen.getByText("Everyone who can sign in, and the farms each works on.")).toBeTruthy();
  });
});
