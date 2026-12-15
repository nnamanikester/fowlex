// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConfirmEmail } from "./confirm-email";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stub(status: number, body: unknown) {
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

describe("confirming an email from its link", () => {
  it("confirms with one tap, then carries on where they were", async () => {
    const sent = stub(200, { confirmed: true });
    render(<ConfirmEmail token="t1" next="/auth/signup" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm my email" }));
    expect(await screen.findByText("Your email is confirmed")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Carry on" }).getAttribute("href")).toBe("/auth/signup");
    expect(sent).toEqual([{ token: "t1" }]);
  });

  it("says plainly when the link has been used, and offers the code instead", async () => {
    stub(400, { error: { code: "invalid_link", message: "That link has been used or has run out." } });
    render(<ConfirmEmail token="t1" next="/auth/login" />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm my email" }));
    expect(await screen.findByText("That link has been used or has run out.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/auth/login");
  });

  it("can't be pressed without a token", () => {
    render(<ConfirmEmail token="" next="/" />);
    expect((screen.getByRole("button", { name: "Confirm my email" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/This link isn't complete/)).toBeTruthy();
  });
});
