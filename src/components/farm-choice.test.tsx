// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FarmField, FarmFilter, FarmTabs, farmNameOf, useFarmChoice } from "./farm-choice";
import { WorkspaceProvider } from "@/lib/workspace";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
  usePathname: () => "/log",
  useSearchParams: () => new URLSearchParams("tab=simple"),
}));
Element.prototype.scrollIntoView ??= () => undefined;

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

const inWorkspace = (ui: React.ReactNode, { allFarms = true, farms = FARMS } = {}) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={farms}
      farmId="f1"
      allFarms={allFarms}
      canSeeAll
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );

afterEach(() => {
  cleanup();
  replace.mockReset();
});

/** A create sheet's farm, as a form would use it. */
function NewThing({ onSend }: { onSend: (farm: string | null | undefined) => void }) {
  const choice = useFarmChoice();
  const [tried, setTried] = React.useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!choice.missing) onSend(choice.farm);
      }}
    >
      {choice.asks && (
        <FarmField value={choice.farmId} onChange={choice.setFarmId} error={tried ? choice.missing : undefined} />
      )}
      <button type="submit">Save</button>
    </form>
  );
}

describe("a create sheet's farm", () => {
  it("asks which farm while every farm is in view, and sends the one chosen", () => {
    const onSend = vi.fn();
    inWorkspace(<NewThing onSend={onSend} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose which farm this is for.");
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("combobox", { name: "Farm" }));
    fireEvent.click(screen.getByRole("option", { name: /South site/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSend).toHaveBeenCalledWith("f2");
  });

  it("doesn't ask on one farm: the record goes where they are", () => {
    const onSend = vi.fn();
    inWorkspace(<NewThing onSend={onSend} />, { allFarms: false });
    expect(screen.queryByRole("combobox", { name: "Farm" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSend).toHaveBeenCalledWith(undefined);
  });
});

describe("a list's farm filter", () => {
  it("filters by one of their farms, or shows all", async () => {
    const onChange = vi.fn();
    inWorkspace(<FarmFilter value="" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    expect(onChange).toHaveBeenCalledWith("f2");
  });

  it("isn't there with one farm", () => {
    inWorkspace(<FarmFilter value="" onChange={vi.fn()} />, { farms: FARMS.slice(0, 1) });
    expect(screen.queryByRole("button", { name: /Farm/ })).toBeNull();
  });

  it("names a row's farm, or the whole business", () => {
    expect(farmNameOf(FARMS, "f2")).toBe("South site");
    expect(farmNameOf(FARMS, null)).toBe("Whole business");
    expect(farmNameOf(FARMS, "gone")).toBe("");
  });
});

describe("a farm page's farm, while every farm is in view", () => {
  it("opens another farm's page in the address, keeping the rest", () => {
    inWorkspace(<FarmTabs farms={FARMS} current="f1" what="daily log" />);
    expect(screen.getByText("You're looking at every farm. Whose daily log?")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "South site" }));
    expect(replace).toHaveBeenCalledWith("/log?tab=simple&farm=f2", { scroll: false });
  });

  it("says the farm is opening, over the screen, until its page is in", async () => {
    // The page for the new address: still on its way until the server answers.
    let arrived = false;
    let arrive = () => {};
    const coming = new Promise<void>((resolve) => (arrive = resolve)).then(() => {
      arrived = true;
    });
    const mover: { move: (farm: string) => void } = { move: () => undefined };
    function Page() {
      const [farm, setFarm] = React.useState("f1");
      React.useEffect(() => {
        mover.move = setFarm;
      }, []);
      return (
        <>
          <FarmTabs farms={FARMS} current={farm} what="daily log" />
          <React.Suspense fallback={null}>
            <Arrived farm={farm} />
          </React.Suspense>
        </>
      );
    }
    function Arrived({ farm }: { farm: string }) {
      if (farm !== "f1" && !arrived) throw coming;
      return <p>{`Log for ${farm}`}</p>;
    }
    replace.mockImplementation((url: string) => mover.move(new URL(url, "https://x").searchParams.get("farm")!));
    inWorkspace(<Page />);
    fireEvent.click(screen.getByRole("radio", { name: "South site" }));
    expect((await screen.findByRole("status")).textContent).toBe("Opening South site…");
    // The old farm's page stays underneath meanwhile.
    expect(screen.getByText("Log for f1")).toBeTruthy();

    await React.act(async () => {
      arrive();
      await coming;
    });
    expect(await screen.findByText("Log for f2")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers a dropdown with many farms, and nothing with one", () => {
    const many = [...FARMS, ...["f3", "f4", "f5"].map((id) => ({ id, name: `Site ${id}`, state: "" }))];
    inWorkspace(<FarmTabs farms={many} current="f1" what="hatchery" />, { farms: many });
    fireEvent.click(screen.getByRole("combobox", { name: "Whose hatchery" }));
    fireEvent.click(screen.getByRole("option", { name: /Site f5/ }));
    expect(replace).toHaveBeenCalledWith("/log?tab=simple&farm=f5", { scroll: false });
    cleanup();
    inWorkspace(<FarmTabs farms={null} current="f1" what="hatchery" />);
    expect(screen.queryByText(/every farm/)).toBeNull();
  });
});
