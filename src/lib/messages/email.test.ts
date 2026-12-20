import { describe, expect, it } from "vitest";

import { isInApp, LINK_SCREENS, safeLink } from "./content";
import { emailOf } from "./email";

const ORIGIN = "https://app.fowlex.com";
const pic = { url: "/api/public/messages/images/00000001-0000-0000-0000-000000000000", alt: "" };

describe("a message as an email", () => {
  it("lays out What's new slide by slide: picture, title, words; then the way into Fowlex", () => {
    const built = emailOf(
      {
        kind: "news",
        title: "December's new things",
        body: "",
        slides: [
          { image: pic, title: "Reports by house", body: "Each house.\n\nSide by side." },
          { image: { ...pic, alt: "The log" }, title: "A faster log", body: "" },
          { image: null, title: "Sell in one step", body: "" },
        ],
        image: null,
        link: null,
      },
      "",
      ORIGIN,
      `${ORIGIN}/api/public/messages/opened/x/y`,
    );
    expect(built.subject).toBe("New in Fowlex: December's new things");
    expect(built.greeting).toBe("Hello there,");
    expect(built.preheader).toBe("Reports by house · A faster log · Sell in one step");
    expect(built.pixel).toBe(`${ORIGIN}/api/public/messages/opened/x/y`);
    expect(built.blocks).toEqual([
      { kind: "image", src: `${ORIGIN}${pic.url}`, alt: "Reports by house" },
      { kind: "text", text: "**Reports by house**" },
      { kind: "text", text: "Each house." },
      { kind: "text", text: "Side by side." },
      { kind: "image", src: `${ORIGIN}${pic.url}`, alt: "The log" },
      { kind: "text", text: "**A faster log**" },
      { kind: "text", text: "**Sell in one step**" },
      { kind: "button", label: "Open Fowlex", href: ORIGIN },
    ]);
  });

  it("lays out a notice: its picture, its words, its link (in the app, or a web address)", () => {
    const notice = {
      kind: "notice" as const,
      title: "Paystack is slow",
      body: "Transfers may take an hour.",
      slides: [],
      image: { ...pic, alt: "Wallet" },
      link: { label: "See your wallet", href: "/wallet" },
    };
    const inApp = emailOf(notice, "Ada Obi", ORIGIN);
    expect(inApp).toMatchObject({
      subject: "Paystack is slow",
      greeting: "Hello Ada,",
      preheader: "Transfers may take an hour.",
    });
    expect(inApp.pixel).toBeUndefined();
    expect(inApp.blocks).toEqual([
      { kind: "image", src: `${ORIGIN}${pic.url}`, alt: "Wallet" },
      { kind: "text", text: "Transfers may take an hour." },
      { kind: "button", label: "See your wallet", href: `${ORIGIN}/wallet` },
    ]);
    const web = emailOf(
      { ...notice, image: { ...pic, alt: "" }, link: { label: "Status", href: "https://status.fowlex.com/" } },
      "Ada",
      ORIGIN,
    );
    expect(web.blocks[0]).toEqual({ kind: "image", src: `${ORIGIN}${pic.url}`, alt: "Paystack is slow" });
    expect(web.blocks.at(-1)).toEqual({ kind: "button", label: "Status", href: "https://status.fowlex.com/" });
    expect(emailOf({ ...notice, image: null, link: null }, "Ada", ORIGIN).blocks).toHaveLength(2);
  });
});

describe("where a notice's link may go", () => {
  it("is a path in the app or an https address, nothing else", () => {
    expect(safeLink(" /wallet ")).toBe("/wallet");
    expect(safeLink("/reports?range=month#top")).toBe("/reports?range=month#top");
    expect(safeLink("https://fowlex.com/status")).toBe("https://fowlex.com/status");
    for (const bad of ["//evil.example", "http://fowlex.com", "javascript:alert(1)", "not a link", "/<script>"])
      expect(safeLink(bad)).toBeNull();
    expect(isInApp("/wallet")).toBe(true);
    expect(isInApp("https://fowlex.com")).toBe(false);
    expect(LINK_SCREENS.every((s) => safeLink(s.href) === s.href)).toBe(true);
  });
});
