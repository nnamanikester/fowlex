// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BrandStyle } from "./brand-style";
import { brandPalette } from "@/lib/brand/palette";

afterEach(cleanup);

describe("the business's colours on a page", () => {
  it("set the brand tokens for the dashboard, and the header and call to action on public pages", () => {
    const palette = brandPalette({ primary: "#1F6F43" });
    const { container, rerender } = render(<BrandStyle palette={palette} />);
    const css = container.querySelector("style[data-brand]")!.textContent!;
    expect(css).toContain("--brand-fg:31 111 67;");
    expect(css).not.toContain("--charcoal");
    rerender(<BrandStyle palette={palette} publicPage />);
    expect(container.querySelector("style")!.textContent).toContain("--charcoal:31 111 67;");
  });

  it("are nothing at all without colours, so the page is Fowlex's", () => {
    const { container } = render(<BrandStyle palette={null} publicPage />);
    expect(container.innerHTML).toBe("");
  });
});
