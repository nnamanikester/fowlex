// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportPanel } from "./export-panel";

const clicked: string[] = [];
beforeEach(() => {
  clicked.length = 0;
  URL.createObjectURL = vi.fn(() => "blob:zip");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const answer = (response: Response) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response),
  );

describe("Export everything", () => {
  it("saves the zip under the name the server gives", async () => {
    answer(
      new Response(new Uint8Array([80, 75]), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": 'attachment; filename="Fowlex Farms export 2026-12-20.zip"',
        },
      }),
    );
    render(<ExportPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Export everything" }));
    expect(await screen.findByText("Your export is saved to this device.")).toBeTruthy();
    expect(clicked).toEqual(["Fowlex Farms export 2026-12-20.zip"]);
    expect(fetch).toHaveBeenCalledWith("/api/settings/export");
  });

  it("says a big one will be emailed", async () => {
    answer(new Response(JSON.stringify({ queued: true, email: "ada@farm.ng" }), { status: 202 }));
    render(<ExportPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Export everything" }));
    expect(await screen.findByText(/email a link to ada@farm.ng/)).toBeTruthy();
    expect(clicked).toEqual([]);
  });

  it("says calmly when it's refused, or Fowlex can't be reached", async () => {
    answer(
      new Response(
        JSON.stringify({
          error: { code: "rate_limited", message: "That's a few exports in an hour. Try again in 40 minutes." },
        }),
        {
          status: 429,
        },
      ),
    );
    render(<ExportPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Export everything" }));
    expect(await screen.findByText(/a few exports in an hour/)).toBeTruthy();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("offline"))),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export everything" }));
    await waitFor(() => expect(screen.getByText(/Can't reach Fowlex/)).toBeTruthy());
  });
});
