// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DailyLogs } from "./daily-logs";
import type { BatchView } from "@/lib/batches/service";
import type { LogView } from "@/lib/logs/service";

afterEach(cleanup);

const batch = { id: "b1", placedOn: "2026-12-01", ageAtPlacementDays: 0, breeder: false } as BatchView;
const log = (over: Partial<LogView>) =>
  ({
    id: "l1",
    date: "2026-12-07",
    endDate: null,
    deaths: 3,
    sick: 0,
    culls: 0,
    cockDeaths: 0,
    sold: 0,
    eggs: null,
    feedKg: 0,
    feedType: "",
    waterLitres: null,
    avgWeightGrams: null,
    notes: "",
    signs: [],
    photo: null,
    ...over,
  }) as LogView;

describe("a batch's days", () => {
  it("show what was seen on the farm's day, its photo, and link into the farm's day", () => {
    render(
      <DailyLogs
        batch={batch}
        canLog
        logs={[log({ signs: ["coughing", "droopy"], photo: { url: "/api/uploads/p1", name: "p.jpg" }, notes: "Wet" })]}
      />,
    );
    expect(screen.getByText("Coughing, Droopy")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See the photo" }).getAttribute("href")).toBe("/api/uploads/p1");
    expect(screen.getByRole("link", { name: /Log the farm's day/ }).getAttribute("href")).toBe("/log?batch=b1");
  });
});
