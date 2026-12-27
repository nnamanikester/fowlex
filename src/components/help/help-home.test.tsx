// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GuideArticle } from "./guide-article";
import { HelpHome } from "./help-home";
import { GuideBody } from "./markdown";
import { plainText } from "@/lib/help/markdown";
import { SEED_GUIDES } from "@/lib/help/seed-guides";
import type { GuideCard, GuideView } from "@/lib/help/service";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const GUIDES: GuideCard[] = SEED_GUIDES.map((g) => ({
  slug: g.slug,
  title: g.title,
  summary: g.summary,
  category: g.category,
  keywords: g.keywords,
  popular: !!g.popular,
  text: plainText(g.body),
}));

const results = () => within(screen.getByRole("region", { name: "Search results" }));

describe("the help centre's front page", () => {
  it("shows the search box at once while the guides are on their way, then fills them in (17.10)", async () => {
    let settle!: (guides: GuideCard[]) => void;
    const guides = new Promise<GuideCard[]>((resolve) => (settle = resolve));
    render(<HelpHome guides={guides} />);
    expect(screen.getByRole("searchbox")).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading the guides" })).toBeTruthy();
    await act(async () => settle(GUIDES));
    expect(screen.queryByRole("status", { name: "Loading the guides" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Topics" })).toBeTruthy();
  });

  it("says so in their place when the guides don't load, with a way to try again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<HelpHome guides={Promise.reject(new Error("away"))} />);
    expect(await screen.findByText("The guides didn't load.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole("searchbox")).toBeTruthy();
  });

  it("searching “feed” finds the feed guides (the plan's check)", () => {
    render(<HelpHome guides={GUIDES} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the guides" }), { target: { value: "feed" } });
    const links = results().getAllByRole("link");
    expect(links.length).toBeGreaterThanOrEqual(2);
    const feedGuides = SEED_GUIDES.filter((g) => /feed/i.test(`${g.title} ${g.keywords.join(" ")}`));
    for (const g of feedGuides) expect(results().getByRole("link", { name: new RegExp(g.title) })).toBeTruthy();
    expect(links[0].getAttribute("href")).toMatch(/^\/help\//);
    expect(screen.getByText(/guides for “feed”/)).toBeTruthy();
    // The question is kept in the address, for Back.
    expect(window.location.search).toBe("?q=feed");
  });

  it("forgives “vacine”, says so kindly when nothing matches, and clears", () => {
    render(<HelpHome guides={GUIDES} initialQuery="vacine" contact={<p>Still stuck?</p>} />);
    expect(results().getAllByRole("link")[0].textContent).toMatch(/vaccin/i);
    expect(screen.getByText("Still stuck?")).toBeTruthy();
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "qqqqzzzz" } });
    expect(screen.getByText("No guide for that yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect((box as HTMLInputElement).value).toBe("");
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("region", { name: "Search results" })).toBeNull();
  });

  it("shows popular guides and every topic with guides, and focuses search on a computer", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("min-width"),
      addEventListener() {},
      removeEventListener() {},
    }));
    render(<HelpHome guides={GUIDES} />);
    const popular = SEED_GUIDES.filter((g) => g.popular).slice(0, 6);
    const list = screen.getByRole("heading", { name: "Popular" }).parentElement!;
    expect(within(list).getAllByRole("link")).toHaveLength(popular.length);
    const topics = within(screen.getByRole("heading", { name: "Topics" }).parentElement!);
    expect(topics.getByRole("link", { name: /^Feed and stock/ }).getAttribute("href")).toBe("/help/topics/stock");
    expect(topics.getByRole("link", { name: /^Getting started/ }).textContent).toMatch(/\d+ guides/);
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });
});

describe("a guide", () => {
  const guide: GuideView = {
    ...GUIDES[0],
    body: "1. Open **Batches**.\n\n![The Batches page](/help/shots/batches.webp)\n\n[Inventory](/inventory) and [Paystack](https://paystack.com)\n\n<script>alert(1)</script>",
    updatedAt: "2026-12-10T10:00:00.000Z",
    helpful: { yes: 3, no: 1 },
    myVote: null,
    related: [GUIDES[1]],
  };

  it("reads as steps with its picture, links and related guides, never running HTML", () => {
    const { container } = render(<GuideArticle guide={guide} contact={<p>Contact us</p>} />);
    expect(screen.getByRole("heading", { level: 1, name: guide.title })).toBeTruthy();
    expect(screen.getByText("Updated 10 December 2026")).toBeTruthy();
    const img = screen.getByRole("img", { name: "The Batches page" });
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(screen.getByRole("link", { name: "Inventory" }).getAttribute("href")).toBe("/inventory");
    expect(screen.getByRole("link", { name: "Paystack" }).getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(GUIDES[1].title) })).toBeTruthy();
    expect(screen.getByText("Contact us")).toBeTruthy();
  });

  it("draws headings, bullets, a tip, italics and code", () => {
    render(<GuideBody source={"## Before\n### Then\n- one\n> **Tip:** go\n\n*soft* `code`"} />);
    expect(screen.getByRole("heading", { level: 2, name: "Before" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Then" })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Tip" }).textContent).toContain("go");
    expect(screen.getByText("soft").tagName).toBe("EM");
    expect(screen.getByText("code").tagName).toBe("CODE");
  });

  it("asks whether it helped, and keeps the answer", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push([url, JSON.parse(String(init?.body))]);
        return new Response(JSON.stringify({ helpful: { yes: 4, no: 1 }, myVote: true }), { status: 200 });
      }),
    );
    render(<GuideArticle guide={guide} />);
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(await screen.findByText("Thanks, glad it helped.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yes" }).getAttribute("aria-pressed")).toBe("true");
    expect(sent).toEqual([[`/api/help/guides/${guide.slug}/vote`, { helpful: true }]]);
    // The same answer again sends nothing.
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(sent).toHaveLength(1);
  });

  it("goes back to no answer when it couldn't be sent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    render(<GuideArticle guide={{ ...guide, related: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(await screen.findByText("Thanks. We'll make it clearer.")).toBeTruthy();
    expect(await screen.findByText("Was this helpful?", { selector: "p" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Related guides" })).toBeNull();
  });
});
