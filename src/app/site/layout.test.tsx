// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import SiteLayout from "./layout";
import { LEVEL_SCRIPT } from "@/lib/site/tier";

vi.mock("@/components/site/site-header", () => ({ SiteHeader: () => <header /> }));
vi.mock("@/components/site/site-footer", () => ({ SiteFooter: () => <footer /> }));
vi.mock("@/components/site/whatsapp-button", () => ({ WhatsappButton: () => null }));

describe("the site's frame", () => {
  it("chooses the level inline, before any of the page paints", () => {
    const html = renderToStaticMarkup(
      <SiteLayout>
        <p>page</p>
      </SiteLayout>,
    );
    const script = html.indexOf("<script>");
    expect(script).toBeGreaterThan(-1);
    expect(html).toContain(`<script>${LEVEL_SCRIPT}</script>`);
    expect(script).toBeLessThan(html.indexOf("<header"));
    expect(script).toBeLessThan(html.indexOf("<p>page</p>"));
  });
});
