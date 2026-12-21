import { describe, expect, it } from "vitest";

import { type Brand, esc, renderEmail } from "./layout";
import { brandPalette } from "@/lib/brand/palette";

const BRAND: Brand = {
  name: "Green Acres",
  logoUrl: null,
  origin: "https://app.fowlex.com",
  address: "Km 4, Ibadan Road",
  phone: "0803 123 4567",
  email: "hello@greenacres.ng",
};

describe("the email layout", () => {
  it("is a table layout for every mail app: preview line, Outlook button, phone and dark-mode styles", () => {
    const { html } = renderEmail(
      {
        preheader: "₦50,000 due on 12 December",
        title: "Invoice INV-1",
        greeting: "Hello Ada,",
        blocks: [{ kind: "button", label: "Pay now", href: "https://app.fowlex.com/pay/x" }],
        reason: "You get this because Green Acres invoiced you.",
      },
      BRAND,
    );
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    // The hidden preview line, then the 600px card, with an Outlook-only wrapper and button.
    expect(html).toMatch(/<div style="display:none;[^"]*">₦50,000 due on 12 December/);
    expect(html).toContain('width="600"');
    expect(html).toContain("<!--[if mso]><v:roundrect");
    expect(html).toContain('href="https://app.fowlex.com/pay/x"');
    expect(html).toContain("@media only screen and (max-width:620px)");
    expect(html).toContain("@media (prefers-color-scheme:dark)");
    // No farm logo yet: the Fowlex icon, as a PNG, and the name.
    expect(html).toContain('src="https://app.fowlex.com/brand/email/fowlex-icon.png"');
    expect(html).toContain("Green Acres");
    expect(html).toContain("Km 4, Ibadan Road &middot; 0803 123 4567 &middot; hello@greenacres.ng");
    expect(html).toContain("You get this because Green Acres invoiced you.");
    expect(html).not.toContain("<script");
  });

  it("shows the farm's own logo when it has one", () => {
    const { html } = renderEmail(
      { preheader: "p", title: "t", blocks: [] },
      { ...BRAND, logoUrl: "https://blob.example/logo.png", address: "", phone: "", email: "" },
    );
    expect(html).toContain('<img src="https://blob.example/logo.png" alt="Green Acres"');
    expect(html).not.toContain("fowlex-icon.png");
    expect(html).not.toContain("&middot;");
  });

  it("draws every block, and says the same in plain text", () => {
    const { html, text } = renderEmail(
      {
        preheader: "p",
        title: "All of it",
        blocks: [
          { kind: "text", text: "Paid **in full**.\nThank you." },
          {
            kind: "summary",
            rows: [
              { label: "Paid", value: "₦7,000.00", strong: true },
              { label: "For", value: "INV-1" },
            ],
          },
          { kind: "table", head: ["What for", "Amount"], rows: [["Birds", "₦7,000.00"]], foot: ["Total", "₦7,000.00"] },
          { kind: "table", head: ["Item", "Left"], rows: [["Feed", "9 bags"]] },
          { kind: "note", tone: "warning", title: "Why", text: "Too **much**." },
          { kind: "note", tone: "success", text: "All good." },
          { kind: "button", label: "Open it", href: "https://app.fowlex.com/x" },
          { kind: "link", label: "See the invoice", href: "https://app.fowlex.com/y" },
          { kind: "list", items: ["**Feed**: 9 bags left"] },
          { kind: "code", label: "Reference", value: "FWX-123" },
        ],
      },
      BRAND,
    );
    expect(html).toContain(
      'Paid <strong class="fx-strong" style="color:inherit;font-weight:700;">in full</strong>.<br>Thank you.',
    );
    expect(html).toContain("#FDF3E1"); // the warning note
    expect(html).toContain("#E9F5EE"); // the success note
    expect(html).toContain("FWX-123");
    // A code reads white in dark mode: its span has its own colour, so the dark rules name it.
    expect(html).toMatch(/class="fx-code" style="[^"]*">FWX-123</);
    const dark = html.slice(html.indexOf("@media (prefers-color-scheme:dark)"));
    expect(dark).toContain(".fx-card .fx-code{color:#FFFFFF!important;}");
    expect(text).toBe(
      [
        "All of it",
        "",
        "Paid in full.\nThank you.",
        "",
        "Paid: ₦7,000.00\nFor: INV-1",
        "",
        "What for | Amount\nBirds | ₦7,000.00\nTotal | ₦7,000.00",
        "",
        "Item | Left\nFeed | 9 bags",
        "",
        "Why\nToo much.",
        "",
        "All good.",
        "",
        "Open it: https://app.fowlex.com/x",
        "",
        "See the invoice: https://app.fowlex.com/y",
        "",
        "- Feed: 9 bags left",
        "",
        "Reference: FWX-123",
        "",
        "--",
        "Green Acres",
        "Km 4, Ibadan Road",
        "0803 123 4567",
        "hello@greenacres.ng",
        "",
        "Sent with Fowlex: https://fowlex.com",
      ].join("\n"),
    );
    // The business's name at the top and foot; Fowlex only in the quiet line under it.
    expect(html).toContain('Sent with <a href="https://fowlex.com"');
    expect(html.match(/Fowlex/g)).toHaveLength(1);
  });

  it("escapes what people typed, and links only to the web, mail and phones", () => {
    expect(esc(`<b>"Tom" & 'Jerry'</b>`)).toBe("&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;");
    const { html } = renderEmail(
      {
        preheader: "<img src=x>",
        title: "<script>alert(1)</script>",
        greeting: "Hello <Ada>,",
        blocks: [
          { kind: "text", text: "<a href='x'>hi</a>" },
          { kind: "button", label: "Go", href: "javascript:alert(1)" },
          { kind: "link", label: "Call", href: "tel:+2348031234567" },
        ],
      },
      { ...BRAND, name: "A & B <Farms>" },
    );
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="#"');
    expect(html).toContain('href="tel:+2348031234567"');
    expect(html).toContain("&lt;a href=&#39;x&#39;&gt;hi&lt;/a&gt;");
    expect(html).toContain("A &amp; B &lt;Farms&gt;");
    expect(html).toContain("Hello &lt;Ada&gt;,");
  });
});

describe("the email in a business's own colours", () => {
  const content = {
    preheader: "p",
    title: "Invoice INV-1",
    blocks: [
      { kind: "button" as const, label: "Pay now", href: "https://app.fowlex.com/pay/x" },
      { kind: "link" as const, label: "See it", href: "https://app.fowlex.com/y" },
      { kind: "list" as const, items: ["One"] },
    ],
  };

  it("puts the colour on the band, button, links and bullets, with text on the button that reads, in dark mode too", () => {
    const { html } = renderEmail(content, {
      ...BRAND,
      colours: brandPalette({ primary: "#E0A526", accent: "#1F6F43" }),
    });
    // Gold is pale: near-black on its button, and a darker gold for links.
    expect(html).toContain('background:#E0A526;">&nbsp;');
    expect(html).toContain('bgcolor="#E0A526"');
    expect(html).toContain("color:#0E212A;text-decoration:none;");
    expect(html).toContain(".fx-card .fx-btn{background:#E0A526!important;}");
    expect(html).toContain(".fx-card .fx-btn a{color:#0E212A!important;}");
    expect(html).not.toContain(".fx-btn{background:#EDE8DF");
    expect(html).not.toMatch(/class="fx-link" style="color:#E0A526/);
    expect(html).toMatch(/class="fx-link" style="color:#[0-9A-F]{6};/);
    expect(html).toMatch(/\.fx-card a\.fx-link\{color:#[0-9A-F]{6}!important;\}/);
    // The accent marks the bullets; the band stays the main colour.
    expect(html).toContain('color:#1F6F43;">&#8226;');
    expect(html).not.toContain("#BA2234");
  });

  it("without colours, is exactly Fowlex's", () => {
    const { html } = renderEmail(content, BRAND);
    expect(renderEmail(content, { ...BRAND, colours: null }).html).toBe(html);
    expect(html).toContain('background:#BA2234;">&nbsp;');
    expect(html).toContain('bgcolor="#0E212A"');
    expect(html).toContain('class="fx-link" style="color:#245A6E;');
    expect(html).toContain("a{color:#245A6E;}");
    expect(html).toContain('color:#BA2234;">&#8226;');
    expect(html).not.toContain("a.fx-link{");
  });
});

describe("pictures and opens", () => {
  it("shows a picture across the email with what it shows, and counts the open with a 1x1 pixel", () => {
    const { html, text } = renderEmail(
      {
        preheader: "New",
        title: "New in Fowlex",
        blocks: [
          { kind: "image", src: "https://app.fowlex.com/api/public/messages/images/x", alt: "The <new> report" },
        ],
        pixel: "https://app.fowlex.com/api/public/messages/opened/a/b",
      },
      { name: "Fowlex", logoUrl: null, origin: "https://app.fowlex.com" },
    );
    expect(html).toContain('src="https://app.fowlex.com/api/public/messages/images/x" alt="The &lt;new&gt; report"');
    expect(html).toContain('<img src="https://app.fowlex.com/api/public/messages/opened/a/b" width="1" height="1"');
    expect(text).toContain("[The <new> report]");
    // A picture that isn't https never loads.
    expect(
      renderEmail(
        { preheader: "", title: "", blocks: [{ kind: "image", src: "javascript:x", alt: "" }] },
        { name: "F", logoUrl: null, origin: "" },
      ).html,
    ).toContain('src="#"');
  });
});
