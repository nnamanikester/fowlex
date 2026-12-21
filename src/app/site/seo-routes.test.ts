import { describe, expect, it } from "vitest";

import appRobots from "../robots";
import { GET as robots } from "./robots.txt/route";
import sitemap from "./sitemap";
import { SITE_PAGES } from "@/lib/site/seo";

const robotsFor = async (host: string) =>
  (await robots(new Request(`https://${host}/robots.txt`, { headers: { host } }))).text();

describe("robots and the sitemap", () => {
  it("lets search engines read fowlex.com, with its sitemap, and nothing on a preview", async () => {
    expect(await robotsFor("fowlex.com")).toBe("User-agent: *\nAllow: /\n\nSitemap: https://fowlex.com/sitemap.xml\n");
    expect(await robotsFor("site.dev.fowlex.com")).toBe("User-agent: *\nDisallow: /\n");
    // The app's own: nothing for search engines.
    expect(appRobots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("maps every page of the site on the main domain", () => {
    const map = sitemap();
    expect(map).toHaveLength(SITE_PAGES.length);
    expect(map[0]).toEqual({ url: "https://fowlex.com", changeFrequency: "weekly", priority: 1 });
    for (const entry of map) expect(entry.url).toMatch(/^https:\/\/fowlex\.com(\/|$)/);
  });
});
