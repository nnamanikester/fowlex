import { describe, expect, it } from "vitest";

import { inHelpOrder, screenGuides, screenOfPath } from "./screens";

const guide = (slug: string, fields: Record<string, unknown> = {}) => ({
  slug,
  title: slug,
  summary: `About ${slug}`,
  category: "daily-log",
  order: 1,
  pages: [] as string[],
  roles: [] as string[],
  ...fields,
});

describe("each screen's guide", () => {
  it("is the first guide in the help centre's order that lists it, for that role", () => {
    const guides = [
      guide("detailed", { pages: ["/log"], order: 2 }),
      guide("simple", { pages: ["/log", "sheet:health"], order: 1 }),
      guide("setup", { category: "getting-started", pages: ["/settings"], roles: ["owner"] }),
      guide("odd", { pages: ["/not-a-screen"] }),
      guide("no-pages", { pages: undefined }),
    ];
    expect(screenGuides(guides, "owner")).toEqual({
      "/log": { slug: "simple", title: "simple", summary: "About simple" },
      "sheet:health": { slug: "simple", title: "simple", summary: "About simple" },
      "/settings": { slug: "setup", title: "setup", summary: "About setup" },
    });
    expect(Object.keys(screenGuides(guides, "staff"))).toEqual(["/log", "sheet:health"]);
  });

  it("orders by topic, then place, then title", () => {
    const sorted = [
      guide("b", { order: 1 }),
      guide("a", { order: 1 }),
      guide("z", { category: "getting-started", order: 9 }),
      guide("c", {}),
    ]
      .map((g) => ({ ...g, order: g.order as number | undefined }))
      .concat([{ ...guide("d"), order: undefined }])
      .sort(inHelpOrder)
      .map((g) => g.slug);
    expect(sorted).toEqual(["z", "d", "a", "b", "c"]);
  });

  it("knows which screen a path is", () => {
    expect(screenOfPath("/settings/users")).toBe("/settings/users");
    expect(screenOfPath("/settings/users/abc")).toBe("/settings/users");
    expect(screenOfPath("/settings/brand")).toBe("/settings");
    expect(screenOfPath("/")).toBe("/");
    expect(screenOfPath("/batches/123")).toBe("/batches");
    expect(screenOfPath("/nowhere")).toBeNull();
  });
});
