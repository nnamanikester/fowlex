// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AcceptForm } from "./accept-form";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
});

function stub(status = 200, body: unknown = { home: "/" }) {
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(body), { status });
    }),
  );
  return sent;
}

describe("accepting an invite", () => {
  it("asks someone new for a name and a password", async () => {
    const sent = stub(200, { home: "/log" });
    render(<AcceptForm token="t1" email="tunde@fowlex.com" />);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: " Tunde " } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "tunde-password-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Join and sign in" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/log"));
    expect(sent).toEqual([{ token: "t1", name: "Tunde", password: "tunde-password-1" }]);
  });

  it("asks someone already on Fowlex only for their password, and offers a reset when it's wrong", async () => {
    const sent = stub(401, {
      error: { code: "invalid_credentials", field: "password", message: "That isn't the password for this email." },
    });
    render(<AcceptForm token="t1" email="bola@green.ng" mode="existing" />);
    expect(screen.queryByLabelText("Your name")).toBeNull();
    fireEvent.change(screen.getByLabelText("Your Fowlex password"), { target: { value: "not-it" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByText("That isn't the password for this email.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Reset your password" }).getAttribute("href")).toBe(
      "/auth/forgot-password?email=bola%40green.ng",
    );
    expect(sent).toEqual([{ token: "t1", password: "not-it" }]);
  });

  it("joins someone signed in as that account with one tap", async () => {
    const sent = stub(200, { home: "/" });
    render(<AcceptForm token="t1" email="bola@green.ng" mode="signed-in" />);
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(sent).toEqual([{ token: "t1" }]);
  });
});
