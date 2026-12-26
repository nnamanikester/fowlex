// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FarmHabits } from "./farm-habits";
import type { FarmHabit } from "@/lib/admin/dashboard-keys";

afterEach(cleanup);

const farm = (fields: Partial<FarmHabit>): FarmHabit => ({
  farmId: "f1",
  farmName: "North Farm",
  businessId: "b1",
  businessName: "Harbour Birds",
  birds: true,
  week: 0,
  month: 0,
  lastLogged: null,
  quietDays: 0,
  ...fields,
});

describe("how often farms use Fowlex, on the console's dashboard", () => {
  it("counts farms logging most days and owners coming back, and lists farms with no log for 3 days first", () => {
    render(
      <FarmHabits
        habits={{
          today: "2026-12-23",
          farms: { steady: 3, of: 4 },
          owners: { steady: 1, of: 3 },
          quiet: [
            farm({
              farmId: "f2",
              businessId: "b2",
              businessName: "Bisi Birds",
              farmName: "Back Farm",
              quietDays: 4,
              week: 3,
              month: 12,
              lastLogged: "2026-12-19",
            }),
            farm({ week: 4, month: 20, quietDays: 1, lastLogged: "2026-12-22" }),
          ],
          moreQuiet: 0,
        }}
      />,
    );
    const section = screen.getByRole("region", { name: "Every day on Fowlex" });
    expect(within(section).getByText("75%")).toBeTruthy();
    expect(within(section).getByText("3 of 4 farms with birds")).toBeTruthy();
    expect(within(section).getByText("Logged on 6 or more of the last 7 days.")).toBeTruthy();
    expect(within(section).getByText("33%")).toBeTruthy();
    expect(within(section).getByText("1 of 3 owners")).toBeTruthy();
    expect(within(section).getByText("Opened Fowlex on 3 or more of the last 7 days.")).toBeTruthy();

    const panel = within(section).getByRole("region", { name: "Farms going quiet" });
    const links = within(panel).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Bisi BirdsBack Farm · logged 3/7 days, 12/28No log for 4 days", "/businesses/b2"],
      ["Harbour BirdsNorth Farm · logged 4/7 days, 20/28", "/businesses/b1"],
    ]);
    expect(within(panel).queryByText(/not listed/)).toBeNull();
  });

  it("says how many more are quiet beyond the list", () => {
    render(
      <FarmHabits
        habits={{
          today: "2026-12-23",
          farms: { steady: 0, of: 22 },
          owners: { steady: 0, of: 0 },
          quiet: [farm({ quietDays: 9 })],
          moreQuiet: 2,
        }}
      />,
    );
    expect(screen.getByText("And 2 more farms not listed.")).toBeTruthy();
    expect(screen.getAllByText("0%")).toHaveLength(2);
  });

  it("is calm when every farm is logging", () => {
    render(
      <FarmHabits
        habits={{
          today: "2026-12-23",
          farms: { steady: 2, of: 2 },
          owners: { steady: 2, of: 2 },
          quiet: [],
          moreQuiet: 0,
        }}
      />,
    );
    expect(screen.getByText("Every farm is logging")).toBeTruthy();
    expect(screen.getAllByText("100%")).toHaveLength(2);
  });
});
