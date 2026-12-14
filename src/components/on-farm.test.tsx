// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OnFarm, useOnFarm } from "./on-farm";
import { apiRequest } from "@/lib/auth/client";
import { actingFarm, setActingFarm } from "@/lib/farms/acting";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setActingFarm(null);
});

function Save({ label }: { label: string }) {
  const farm = useOnFarm();
  return (
    <button type="button" data-farm={farm ?? ""} onClick={() => void apiRequest("/api/logs", "POST", { label })}>
      {label}
    </button>
  );
}

describe("OnFarm", () => {
  it("sends what's done in a farm's row to that farm, and the rest to none", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    render(
      <OnFarm farmId={null}>
        <Save label="Whole page" />
        <OnFarm farmId="north">
          <Save label="North row" />
        </OnFarm>
        <OnFarm farmId="south">
          <Save label="South row" />
        </OnFarm>
      </OnFarm>,
    );
    expect(screen.getByRole("button", { name: "South row" }).dataset.farm).toBe("south");

    fireEvent.click(screen.getByRole("button", { name: "South row" }));
    expect(actingFarm()).toBe("south");
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/logs",
      expect.objectContaining({ headers: expect.objectContaining({ "x-fowlex-farm": "south" }) }),
    );

    fireEvent.click(screen.getByRole("button", { name: "North row" }));
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/logs",
      expect.objectContaining({ headers: expect.objectContaining({ "x-fowlex-farm": "north" }) }),
    );

    // Outside any farm's part: no farm named, so the switcher decides.
    fireEvent.click(screen.getByRole("button", { name: "Whole page" }));
    expect(actingFarm()).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith("/api/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"label":"Whole page"}',
    });
  });
});
