// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { HabitsSection } from "./habits-section";
import type { FarmHabit } from "@/lib/admin/dashboard-keys";

afterEach(cleanup);

const farm = (fields: Partial<FarmHabit>): FarmHabit => ({
  farmId: "f1",
  farmName: "North Farm",
  businessId: "b1",
  businessName: "Harbour Birds",
  birds: true,
  week: 7,
  month: 28,
  lastLogged: "2026-12-23",
  quietDays: 0,
  ...fields,
});

describe("how often a business uses Fowlex, on its page", () => {
  it("shows each farm's days logged as 5/7 and 19/28, the quiet ones flagged, and each owner's days", () => {
    render(
      <HabitsSection
        habits={{
          today: "2026-12-23",
          farms: [
            farm({ farmId: "f2", farmName: "South Farm", week: 2, month: 9, lastLogged: "2026-12-19", quietDays: 4 }),
            farm({ farmId: "f4", farmName: "New Farm", week: 0, month: 0, lastLogged: null, quietDays: 3 }),
            farm({ farmId: "f3", farmName: "East Farm", week: 4, month: 20, lastLogged: "2026-12-21", quietDays: 2 }),
            farm({ week: 5, month: 19 }),
            farm({
              farmId: "f5",
              farmName: "Empty Farm",
              birds: false,
              week: 0,
              month: 0,
              lastLogged: null,
              quietDays: null,
            }),
          ],
          owners: [
            { accountId: "a1", name: "Chika Eze", week: 3, month: 10, lastOpened: "2026-12-22" },
            { accountId: "a2", name: "Emeka Obi", week: 0, month: 0, lastOpened: null },
          ],
        }}
      />,
    );
    const panel = screen.getByRole("region", { name: "How often it uses Fowlex" });
    expect(within(panel).getByText(/to 23 Dec\. A farm with no log for 3 days is worth a call\./)).toBeTruthy();
    const farms = within(within(panel).getByRole("list", { name: "Farms" })).getAllByRole("listitem");
    expect(farms.map((f) => f.textContent)).toEqual([
      "South FarmLogged 2/7 days · 9/28 · last 19 DecNo log for 4 days",
      "New FarmLogged 0/7 days · 0/28Never logged",
      "East FarmLogged 4/7 days · 20/28 · last 21 DecNo log for 2 days",
      "North FarmLogged 5/7 days · 19/28 · last 23 Dec",
      "Empty FarmLogged 0/7 days · 0/28No birds now",
    ]);
    const owners = within(within(panel).getByRole("list", { name: "Owners" })).getAllByRole("listitem");
    expect(owners.map((o) => o.textContent)).toEqual([
      "Chika EzeOpened Fowlex 3 of the last 7 days · 10 of 28Last 22 Dec",
      "Emeka ObiOpened Fowlex 0 of the last 7 days · 0 of 28Not in 28 days",
    ]);
  });

  it("says so calmly with no farms and no owners", () => {
    render(<HabitsSection habits={{ today: "2026-12-23", farms: [], owners: [] }} />);
    expect(screen.getByText("No farms yet")).toBeTruthy();
    expect(screen.getByText("No owners")).toBeTruthy();
  });
});
