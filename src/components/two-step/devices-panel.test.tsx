// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DevicesPanel } from "./devices-panel";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DEVICES = [
  {
    id: "d1",
    name: "Chrome on Mac",
    method: "passkey" as const,
    signedInAt: "2026-12-20T09:00:00Z",
    lastSeenAt: "2026-12-20T10:00:00Z",
    current: true,
  },
  {
    id: "d2",
    name: "Safari on iPhone",
    method: "two-step" as const,
    signedInAt: "2026-12-19T09:00:00Z",
    lastSeenAt: "2026-12-19T10:00:00Z",
    current: false,
  },
];

describe("DevicesPanel in the console", () => {
  it("signs one device out, and every other one, under its own base", async () => {
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        sent.push(`${init?.method} ${path}`);
        return path.endsWith("d2")
          ? new Response(
              JSON.stringify({ error: { code: "not_found", message: "That device is signed out already." } }),
              { status: 404 },
            )
          : new Response(null, { status: 204 });
      }),
    );
    render(
      <DevicesPanel
        devices={DEVICES}
        base="/api/me/devices"
        description="Every browser signed in to the console as you."
      />,
    );
    expect(screen.getByText("This device")).toBeTruthy();
    expect(screen.getByText(/Password and second step/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("That device is signed out already.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out everywhere else" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent).toEqual(["DELETE /api/me/devices/d2", "DELETE /api/me/devices"]);
  });
});
