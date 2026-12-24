// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "./login-form";

const replace = vi.fn();
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  query = "";
});

const stub = (body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  );

async function signIn() {
  render(<LoginForm />);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@gmail.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "sunrise-poultry-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("signing in", () => {
  it("takes someone who stopped signing up back to where they were", async () => {
    stub({ name: "Ada", signup: true, home: "/auth/signup" });
    await signIn();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/auth/signup"));
  });

  it("opens the business, and offers sign-up to someone new", async () => {
    stub({ name: "Ada", role: "owner", home: "/" });
    await signIn();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(screen.getByRole("link", { name: "Set up your farm business" }).getAttribute("href")).toBe("/auth/signup");
  });

  it("opens their own home page (Today, for an owner), or the page they were headed to", async () => {
    stub({ name: "Ada", role: "owner", home: "/today" });
    await signIn();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/today"));
    cleanup();
    replace.mockReset();
    query = "redirect=%2Finvoices";
    await signIn();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/invoices"));
  });
});
