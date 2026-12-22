// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WhatsNewCard } from "./messages/whats-new";
import { Notices } from "./notices";
import { MessagePreview } from "@/app/admin/(console)/messages/_components/message-preview";
import type { AppMessage } from "@/lib/messages/content";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
beforeEach(() => {
  Element.prototype.scrollTo = function (this: Element, opts?: ScrollToOptions | number) {
    if (typeof opts === "object" && opts?.left !== undefined) (this as HTMLElement).scrollLeft = opts.left;
  } as typeof Element.prototype.scrollTo;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pic = (n: number) => ({
  url: `/api/public/messages/images/0000000${n}-0000-0000-0000-000000000000`,
  alt: `Picture ${n}`,
});
const WHATS_NEW: AppMessage = {
  id: "w1",
  kind: "news",
  title: "December's new things",
  body: "",
  slides: [
    { image: pic(1), title: "Reports by house", body: "See each house's numbers." },
    { image: pic(2), title: "Faster daily log", body: "Two taps fewer." },
    { image: pic(3), title: "Withdraw in a tap", body: "To your own bank." },
  ],
  image: null,
  link: null,
  at: "2026-12-16T09:00:00Z",
};
const NOTICE: AppMessage = {
  id: "n1",
  kind: "notice",
  title: "Paystack is slow",
  body: "Payments may take an hour.\n\nYour money is safe.",
  slides: [],
  image: pic(4),
  link: { label: "See your wallet", href: "/wallet" },
  at: "2026-12-15T09:00:00Z",
};

function serve(messages: AppMessage[]) {
  const calls: { path: string; method: string; body?: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      calls.push({ path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(path === "/api/announcements" ? { messages } : { recorded: true }));
    }),
  );
  return calls;
}

/** Swipes the strip to a slide, as a finger would: it scrolls and snaps there. */
function swipeTo(strip: HTMLElement, i: number) {
  Object.defineProperty(strip, "clientWidth", { configurable: true, value: 360 });
  strip.scrollLeft = i * 360;
  fireEvent.scroll(strip);
}

describe("What's new and notices in the app (the messages redo, 7.11)", () => {
  it("a three-slide What's new with pictures shows three dots, swipes, is remembered as seen, and the preview matches", async () => {
    const calls = serve([WHATS_NEW]);
    render(<Notices />);
    const card = within(await screen.findByRole("region", { name: "What's new: December's new things" }));
    // Three slides, three dots, the first chosen; each with its picture.
    const dots = card.getAllByRole("tab", { name: /^Slide \d$/ });
    expect(dots).toHaveLength(3);
    expect(dots.map((d) => d.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(card.getAllByRole("img", { hidden: true }).map((i) => i.getAttribute("alt"))).toEqual([
      "Picture 1",
      "Picture 2",
      "Picture 3",
    ]);
    // Only the slide in view is read out; the others are hidden from screen readers until reached.
    expect(card.getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(["Picture 1"]);
    // Seen as soon as it shows, once.
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "POST")).toEqual([
        { path: "/api/announcements/w1", method: "POST", body: { what: "seen" } },
      ]),
    );

    // A swipe moves to the next slide; the dots follow; the button reads Next until the last.
    const strip = card.getByRole("group", { name: "1 of 3", hidden: true }).parentElement!;
    swipeTo(strip, 1);
    expect(card.getAllByRole("tab").map((d) => d.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(card.getByRole("group", { name: "2 of 3", hidden: true }).getAttribute("aria-hidden")).toBe("false");
    // A dot, the arrows and the keys move too.
    fireEvent.click(card.getByRole("tab", { name: "Slide 3" }));
    expect(strip.scrollLeft).toBe(720);
    expect(card.getByRole("button", { name: "Next" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(card.getByRole("button", { name: "Previous" }));
    fireEvent.keyDown(strip, { key: "ArrowLeft" });
    expect(card.getAllByRole("tab").map((d) => d.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    fireEvent.keyDown(strip, { key: "ArrowRight" });
    fireEvent.click(card.getAllByRole("button", { name: "Next" }).at(-1)!);
    expect(card.getAllByRole("tab").map((d) => d.getAttribute("aria-selected"))).toEqual(["false", "false", "true"]);
    // A stray scroll past the end, or with no width, changes nothing.
    swipeTo(strip, 9);
    Object.defineProperty(strip, "clientWidth", { configurable: true, value: 0 });
    fireEvent.scroll(strip);

    // Got it on the last slide puts it away: remembered, so it doesn't come back.
    fireEvent.click(card.getByRole("button", { name: "Got it" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /What's new/ })).toBeNull());
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { what: "seen" },
      { what: "dismissed" },
    ]);

    // On a phone there's always a way out: Skip beside the dots, and the × at the top, each put it away.
    for (const out of ["Skip", "Close"]) {
      cleanup();
      const told = serve([WHATS_NEW]);
      render(<Notices />);
      const again = within(await screen.findByRole("region", { name: "What's new: December's new things" }));
      expect(again.queryByRole("button", { name: "Got it" })).toBeNull();
      fireEvent.click(again.getByRole("button", { name: out }));
      await waitFor(() => expect(screen.queryByRole("region", { name: /What's new/ })).toBeNull());
      expect(told.filter((c) => c.method === "POST").map((c) => c.body)).toContainEqual({ what: "dismissed" });
    }
    // Skip goes once the last slide is reached: Got it is the way out there.
    cleanup();
    render(<WhatsNewCard message={WHATS_NEW} />);
    fireEvent.click(screen.getByRole("tab", { name: "Slide 3" }));
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(screen.getByRole("button", { name: "Got it" })).toBeTruthy();

    // The console's preview shows the very same card: the same slides, words, pictures and dots.
    cleanup();
    const app = render(<WhatsNewCard message={WHATS_NEW} />).container.innerHTML;
    cleanup();
    render(<MessagePreview message={WHATS_NEW} email={false} />);
    const preview = screen.getByRole("region", { name: "What's new: December's new things" });
    expect(preview.outerHTML).toBe(app.replace(/^<section class="([^"]*)"/, (m) => m));
    expect(within(preview).getAllByRole("tab")).toHaveLength(3);
  });

  it("shows a notice as a calm banner with its picture and link, until put away", async () => {
    const calls = serve([NOTICE]);
    render(<Notices />);
    const banner = within(await screen.findByRole("article", { name: "Paystack is slow" }));
    expect(banner.getByText("Your money is safe.")).toBeTruthy();
    expect(banner.getByRole("img").getAttribute("alt")).toBe("Picture 4");
    const link = banner.getByRole("link", { name: /See your wallet/ });
    expect(link.getAttribute("href")).toBe("/wallet");
    expect(link.getAttribute("target")).toBeNull();
    // "Seen" goes when the banner shows (an effect after it renders): wait for it, as a person reads first.
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && (c.body as { what?: string } | undefined)?.what === "seen")).toBe(
        true,
      ),
    );
    fireEvent.click(link);
    fireEvent.click(banner.getByRole("button", { name: "Got it" }));
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull());
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
        { what: "seen" },
        { what: "clicked" },
        { what: "dismissed" },
      ]),
    );
  });

  it("opens a web link in a new tab, shows a one-slide What's new without dots, closes on the backdrop, and says nothing with nothing to say", async () => {
    serve([
      { ...NOTICE, image: null, link: { label: "Read more", href: "https://fowlex.com/blog" } },
      { ...WHATS_NEW, id: "w2", slides: [] },
    ]);
    render(<Notices />);
    expect((await screen.findByRole("link", { name: /Read more/ })).getAttribute("target")).toBe("_blank");
    // The What's new sheet opens just after it renders (a dialog shown in an effect): wait for it.
    const card = within(await screen.findByRole("region", { name: /What's new/ }));
    expect(card.queryAllByRole("tab")).toHaveLength(0);
    expect(card.getByRole("heading", { name: "December's new things" })).toBeTruthy();
    const dialog = document.querySelector("dialog")!;
    fireEvent.click(dialog);
    await waitFor(() => expect(screen.queryByRole("region", { name: /What's new/ })).toBeNull());
    cleanup();
    serve([]);
    const { container } = render(<Notices />);
    await act(async () => undefined);
    expect(container.innerHTML).toBe("");
    cleanup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 500 })),
    );
    const failed = render(<Notices />);
    await act(async () => undefined);
    expect(failed.container.innerHTML).toBe("");
  });
});
