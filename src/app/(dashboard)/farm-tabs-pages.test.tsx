// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LogPage from "./log/page";
import HatcheryPage from "./hatchery/page";
import InventoryPage from "./inventory/page";
import CountPage from "./inventory/count/page";
import EquipmentPage from "./inventory/equipment/page";
import HousesPage from "./settings/houses/page";
import HousePage from "./batches/houses/[id]/page";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createFarm } from "@/lib/businesses/service";
import { createIncubator } from "@/lib/hatchery/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { WorkspaceProvider } from "@/lib/workspace";
import { myFarms } from "@/lib/farms/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { serverTree } from "@/test/server-page";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({
  requireUser: async () => session.user,
  getCurrentUser: async () => session.user,
  getSessionUser: async () => session.user,
}));
// The page's own gate reads the session again; these tests are about what's behind it.
vi.mock("@/app/(dashboard)/_components/require-permission", () => ({
  RequirePermission: ({ children }: { children: React.ReactNode }) => children,
  PageSkeleton: () => null,
}));
const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  notFound,
  redirect: vi.fn(),
}));
vi.mock("next/server", async (original) => ({ ...(await original()), connection: async () => undefined }));
Element.prototype.scrollIntoView ??= () => undefined;

setupTestDb();
beforeEach(() => {
  session.user = null;
});
afterEach(cleanup);

const TODAY = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/**
 * One business with two farms, each with a house, a growing batch, a stock item and an incubator
 * of its own; an owner looking at every farm; and a farm of another business.
 */
async function twoFarms() {
  const north = actor({ name: "Ada" });
  const stranger = actor();
  await seatActors();
  const southFarm = await createFarm(north.businessId, { name: "South site" });
  const south: CurrentUser = { ...north, farmId: String(southFarm._id) };
  const made: Record<string, { house: string; batch: string; houseName: string }> = {};
  for (const [who, place] of [
    [north, "North"],
    [south, "South"],
  ] as const) {
    const house = await createHouse(who, { name: `${place} house`, capacity: 5000 });
    const { batch } = await createBatch(
      who,
      {
        houseId: house.id,
        placedOn: daysAgo(10),
        breed: "Ross 308",
        delivered: 500,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      {},
      TODAY,
    );
    await createItem(who, { name: `${place} starter feed`, category: "feed", unit: "bag", unitKg: 25 });
    await createIncubator(who, { name: `${place} incubator`, capacity: 500 });
    made[place] = { house: house.id, batch: batch.code, houseName: house.name };
  }
  const owner: CurrentUser = { ...north, allFarms: true };
  return { owner, north: north.farmId, south: south.farmId, stranger, made };
}

/** A page as the server sends it, for the owner, with their farms in the workspace. */
async function show(page: React.ReactElement, user: CurrentUser) {
  session.user = user;
  // The page itself is a server component too: run it, then everything it holds.
  const tree = await serverTree((page.type as (props: unknown) => React.ReactNode)(page.props));
  return render(
    <WorkspaceProvider
      me={{ id: user.id, name: user.name, email: user.email, role: user.role }}
      farms={await myFarms(user)}
      farmId={user.farmId}
      allFarms={!!user.allFarms}
      canSeeAll
      batches={[]}
    >
      {tree}
    </WorkspaceProvider>,
  );
}

/** A farm page's props, with `?farm=` when one is asked for. */
const asked = (farm?: string) =>
  ({ params: Promise.resolve({}), searchParams: Promise.resolve(farm ? { farm } : {}) }) as PageProps<"/log">;
/** Whether the page shows this anywhere (in a label, a heading, a choice). */
const shows = (text: string) => {
  // The store count names each thing once counting starts.
  const start = screen.queryByRole("button", { name: /Start counting/ });
  if (start) fireEvent.click(start);
  return document.body.textContent!.toLowerCase().includes(text.toLowerCase());
};
/** The farm the page's tabs say is open. */
const openTab = () =>
  within(screen.getByRole("radiogroup", { name: /^Whose / }))
    .getAllByRole("radio")
    .find((r) => r.getAttribute("aria-checked") === "true")?.textContent;

describe("farm pages while every farm is in view", () => {
  it("open one farm at a time by tab, their first to start, ignoring a farm that isn't theirs", async () => {
    const { owner: user, south, stranger, made } = await twoFarms();
    const pages: [string, (farm?: string) => React.ReactElement, string, string][] = [
      ["daily log", (f) => <LogPage {...asked(f)} />, made.North.batch, made.South.batch],
      ["hatchery", (f) => <HatcheryPage {...asked(f)} />, "North incubator", "South incubator"],
      ["store count", (f) => <CountPage {...asked(f)} />, "North starter feed", "South starter feed"],
      ["house settings", (f) => <HousesPage {...asked(f)} />, "North house", "South house"],
    ];
    for (const [name, page, northText, southText] of pages) {
      // Nothing asked for: their first farm, without leaving every farm.
      await show(page(), user);
      expect(openTab(), name).toBe("Fowlex Farms");
      expect(shows(northText), name).toBe(true);
      expect(shows(southText), name).toBe(false);
      cleanup();

      // The second farm's tab: only its data.
      await show(page(south), user);
      expect(openTab(), name).toBe("South site");
      expect(shows(southText), name).toBe(true);
      expect(shows(northText), name).toBe(false);
      cleanup();

      // A farm that isn't theirs is ignored: their first farm again, nothing of the other's.
      await show(page(stranger.farmId), user);
      expect(openTab(), name).toBe("Fowlex Farms");
      expect(shows(northText), name).toBe(true);
      cleanup();
    }
  });

  it("opens inventory's analytics and equipment on the farm asked for", async () => {
    const { owner: user, south, stranger } = await twoFarms();
    for (const page of [
      (f?: string) => <InventoryPage {...asked(f)} />,
      (f?: string) => <EquipmentPage {...asked(f)} />,
    ]) {
      await show(page(), user);
      expect(openTab()).toBe("Fowlex Farms");
      cleanup();
      await show(page(south), user);
      expect(openTab()).toBe("South site");
      cleanup();
      await show(page(stranger.farmId), user);
      expect(openTab()).toBe("Fowlex Farms");
      cleanup();
    }
  });

  it("has no tabs on one farm: the page is that farm's", async () => {
    const { owner, made } = await twoFarms();
    await show(<HatcheryPage {...asked()} />, { ...owner, allFarms: false });
    expect(screen.queryByRole("radiogroup", { name: /^Whose / })).toBeNull();
    expect(screen.getAllByText(/North incubator/).length).toBeGreaterThan(0);
    cleanup();
    await show(<LogPage {...asked()} />, { ...owner, allFarms: false });
    expect(screen.getAllByText(new RegExp(made.North.batch)).length).toBeGreaterThan(0);
    expect(screen.queryByText(new RegExp(made.South.batch))).toBeNull();
  });
});

describe("a house's page", () => {
  it("opens a house on its own farm while every farm is in view, and no one else's", async () => {
    const { owner, made } = await twoFarms();
    const params = (id: string) =>
      ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }) as PageProps<"/batches/houses/[id]">;
    await show(<HousePage {...params(made.South.house)} />, owner);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("South house");
    expect(screen.getByText("In it now")).toBeTruthy();
    expect(screen.getAllByText(made.South.batch).length).toBeGreaterThan(0);
    expect(screen.getAllByText("500").length).toBeGreaterThan(0);
    cleanup();

    // Someone on the first farm only can't open the second farm's house.
    const onNorth = { ...owner, role: "manager" as const, access: { allFarms: false, farmIds: [owner.farmId] } };
    await expect(show(<HousePage {...params(made.South.house)} />, onNorth)).rejects.toThrow("NEXT_NOT_FOUND");
    // On one farm, a house of another farm isn't there either.
    await expect(show(<HousePage {...params(made.South.house)} />, { ...owner, allFarms: false })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });
});
