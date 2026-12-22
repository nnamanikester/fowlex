// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JsonLd } from "./json-ld";
import { SiteTracking } from "./site-tracking";

const track = vi.hoisted(() => vi.fn());
vi.mock("@vercel/analytics", () => ({ track }));
vi.mock("@vercel/analytics/next", () => ({ Analytics: () => <i data-testid="analytics" /> }));
vi.mock("@vercel/speed-insights/next", () => ({ SpeedInsights: () => <i data-testid="speed" /> }));

const at = (path: string) => window.history.replaceState(null, "", path);
const page = () =>
  render(
    <>
      <SiteTracking />
      <a href="https://app.fowlex.com/auth/signup">Start free</a>
      <a href="https://app.fowlex.com/auth/signup?plan=growth&interval=yearly">Start my trial</a>
      <a href="https://wa.me/2348101584839">WhatsApp</a>
      <a href="/pricing">Pricing</a>
    </>,
  );

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe("what the site measures", () => {
  it("carries the visit's campaign tags into sign-up, on every page of the visit", () => {
    at("/?utm_source=whatsapp&utm_campaign=launch&ref=x");
    page();
    fireEvent.click(screen.getByText("Start free"));
    expect(screen.getByText("Start free").getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/signup?utm_source=whatsapp&utm_campaign=launch",
    );
    cleanup();
    // Later in the visit, on another page with no tags in its address: still kept.
    at("/pricing");
    page();
    fireEvent.click(screen.getByText("Start my trial"));
    expect(screen.getByText("Start my trial").getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/signup?plan=growth&interval=yearly&utm_source=whatsapp&utm_campaign=launch",
    );
  });

  it("counts sign-up clicks with the plan chosen, and WhatsApp clicks; nothing else", () => {
    at("/pricing");
    page();
    fireEvent.click(screen.getByText("Start my trial"));
    expect(track).toHaveBeenCalledWith("Sign-up click", {
      page: "/pricing",
      plan: "growth",
      interval: "yearly",
      source: "none",
    });
    expect(track).toHaveBeenCalledWith("Plan chosen", { plan: "growth", interval: "yearly" });
    track.mockClear();
    fireEvent.click(screen.getByText("Start free"));
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("Sign-up click", {
      page: "/pricing",
      plan: "none",
      interval: "none",
      source: "none",
    });
    track.mockClear();
    fireEvent.click(screen.getByText("WhatsApp"));
    expect(track).toHaveBeenCalledWith("WhatsApp click", { page: "/pricing" });
    track.mockClear();
    fireEvent.click(screen.getByText("Pricing"));
    fireEvent.click(document.body);
    expect(track).not.toHaveBeenCalled();
    // A sign-up link keeps its own address when the visit came with no tags.
    expect(screen.getByText("Start free").getAttribute("href")).toBe("https://app.fowlex.com/auth/signup");
  });

  it("still carries the tags when the browser keeps nothing for the visit", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    at("/?utm_source=facebook");
    page();
    fireEvent.click(screen.getByText("Start free"));
    expect(screen.getByText("Start free").getAttribute("href")).toContain("utm_source=facebook");
  });
});

describe("Vercel's analytics", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("load only on Vercel, which serves them (elsewhere they'd 404 or break the content security policy)", () => {
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    render(<SiteTracking />);
    expect(screen.getByTestId("analytics")).toBeTruthy();
    expect(screen.getByTestId("speed")).toBeTruthy();
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "");
    render(<SiteTracking />);
    expect(screen.queryByTestId("analytics")).toBeNull();
  });
});

describe("structured data", () => {
  it("is JSON in the page that no text can break out of, and nothing when there's none", () => {
    const { container } = render(<JsonLd data={{ name: "</script><b>x" }} />);
    const tag = container.querySelector('script[type="application/ld+json"]')!;
    expect(tag.innerHTML).toBe('{"name":"\\u003c/script>\\u003cb>x"}');
    expect(JSON.parse(tag.innerHTML)).toEqual({ name: "</script><b>x" });
    cleanup();
    expect(render(<JsonLd data={null} />).container.innerHTML).toBe("");
  });
});
