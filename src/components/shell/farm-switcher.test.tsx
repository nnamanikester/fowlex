// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmSwitcher } from "./farm-switcher";
import { ChooseFarm } from "@/components/choose-farm";
import type { Role } from "@/lib/auth/permissions";
import { WorkspaceProvider } from "@/lib/workspace";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

function renderWith(
  ui: React.ReactNode,
  {
    role = "owner" as Role,
    farms = FARMS,
    farmId = "f1",
    allFarms = false,
    canSeeAll = undefined as boolean | undefined,
  } = {},
) {
  return render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role }}
      farms={farms}
      farmId={farmId}
      allFarms={allFarms}
      canSeeAll={canSeeAll ?? role === "owner"}
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ farm: "f2" }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
  toastError.mockReset();
});

describe("FarmSwitcher", () => {
  it("isn't there for someone who works on one farm", () => {
    renderWith(<FarmSwitcher />, { farms: FARMS.slice(0, 1) });
    expect(screen.queryByRole("button", { name: /Switch farm/ })).toBeNull();
    cleanup();
    renderWith(<FarmSwitcher />, { role: "staff", farms: FARMS.slice(1) });
    expect(screen.queryByRole("button", { name: /Switch farm/ })).toBeNull();
  });

  it("lets staff on two farms move between them, but not see every farm", async () => {
    renderWith(<FarmSwitcher />, { role: "staff" });
    fireEvent.click(screen.getByRole("button", { name: "Farm: North site. Switch farm" }));
    expect(await screen.findByRole("menuitem", { name: /South site/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /All farms/ })).toBeNull();
  });

  it("shows the farm in view, and opens another", async () => {
    renderWith(<FarmSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: "Farm: North site. Switch farm" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/farms/current", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ farm: "f2" });
  });

  it("offers every farm at once to an owner, not to a manager", async () => {
    renderWith(<FarmSwitcher />, { allFarms: true });
    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms. Switch farm" }));
    expect(await screen.findByRole("menuitem", { name: /All farms/ })).toBeTruthy();
    cleanup();
    renderWith(<FarmSwitcher />, { role: "manager" });
    fireEvent.click(screen.getByRole("button", { name: /Switch farm/ }));
    await screen.findByRole("menuitem", { name: /South site/ });
    expect(screen.queryByRole("menuitem", { name: /All farms/ })).toBeNull();
  });

  it("covers the screen while the farm opens, saying which, until it's there", async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    renderWith(<FarmSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: /Switch farm/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    // From the tap: the whole screen says what's happening.
    const cover = await screen.findByRole("status");
    expect(cover.textContent).toContain("Opening South site…");
    // The hen passes a signpost with the farm's name on it.
    expect(cover.querySelector("svg text")?.textContent).toBe("South site");
    answer(new Response("{}", { status: 200 }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("takes the cover away when the farm couldn't be opened", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    renderWith(<FarmSwitcher />, { allFarms: false });
    fireEvent.click(screen.getByRole("button", { name: /Switch farm/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says so when the farm couldn't be opened", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    renderWith(<FarmSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: /Switch farm/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("That farm couldn't be opened. Try again."));
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("ChooseFarm", () => {
  it("asks which farm to open while every farm is in view", async () => {
    renderWith(<ChooseFarm what="batches" />, { allFarms: true });
    expect(screen.getByText("You're looking at every farm. Open one to see its batches.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open South site" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ farm: "f2" });
  });

  it("says calmly that there's no farm yet, to someone with none", () => {
    renderWith(<ChooseFarm what="batches" />, { role: "staff", farms: [], farmId: "" });
    expect(screen.getByText("No farm yet")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers a record's own farm first", () => {
    renderWith(<ChooseFarm what="batch" farmId="f2" />, { allFarms: true });
    expect(screen.getByText("This is on South site")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open South site" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open North site" })).toBeNull();
  });
});
