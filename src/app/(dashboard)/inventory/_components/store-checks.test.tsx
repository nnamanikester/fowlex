// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreChecks } from "./store-checks";
import type { StoreCheckView } from "@/lib/inventory/store-check";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const check: StoreCheckView = {
  id: "c".repeat(24),
  version: 0,
  kind: "feed",
  itemId: "f".repeat(24),
  name: "Finisher feed",
  unit: "bag",
  date: "2026-11-26",
  from: "2026-11-20",
  used: 15,
  expected: 10.5,
  extra: 4.5,
  marginPct: 30,
  status: "open",
  note: "",
  text: "About 4½ bags more feed went than the birds could eat this week. Check the store.",
};
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

let sent: { url: string; body: unknown }[];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ open: 0 }), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("checking the store", () => {
  it("says nothing with none waiting", () => {
    const { container } = render(<StoreChecks checks={[]} />);
    expect(container.textContent).toBe("");
  });

  it("records the extra as lost with what happened, one question a screen", async () => {
    render(<StoreChecks checks={[check]} />);
    tap(/About 4½ bags more feed/);
    expect(
      screen.getByRole("heading", { name: "About 4½ bags more feed went than the birds could eat this week." }),
    ).toBeTruthy();
    tap(/^Record the extra as lost/);
    expect(screen.getByRole("heading", { name: "What happened?" })).toBeTruthy();
    tap(/Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say what happened, in a few words.");
    fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Bags missing" } });
    tap(/Next/);
    expect(
      screen.getByText(
        "4½ bags of Finisher feed lost: “Bags missing”. The batches keep 10½ bags, what their birds could eat.",
      ),
    ).toBeTruthy();
    tap(/^Save/);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent[0]).toEqual({
      url: `/api/inventory/store-checks/${check.id}`,
      body: { version: 0, decision: "lost", note: "Bags missing" },
    });
    expect(screen.getByText("Recorded as lost. The batches keep what they ate.")).toBeTruthy();
  });

  it("shares it anyway in two taps", async () => {
    render(<StoreChecks checks={[check]} />);
    tap(/About 4½ bags more feed/);
    tap(/^Share it to the batches anyway/);
    expect(screen.getByText("Share all 15 bags of Finisher feed to the batches, as it was.")).toBeTruthy();
    tap(/^Save/);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ decision: "share" });
  });
});
