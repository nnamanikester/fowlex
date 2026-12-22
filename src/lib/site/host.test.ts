import { describe, expect, it } from "vitest";

import { isIndexedHost, isSiteHost, isWwwHost, siteHostname } from "./host";

describe("the marketing site's hosts", () => {
  it("is the main domain, its www, and any site. host, whatever the port", () => {
    expect(siteHostname()).toBe("fowlex.com");
    for (const host of [
      "fowlex.com",
      "FOWLEX.com",
      "www.fowlex.com",
      "site.dev.fowlex.com",
      "site.fowlex.com",
      "site.localhost:3000",
    ])
      expect(isSiteHost(host), host).toBe(true);
    for (const host of [
      "app.fowlex.com",
      "admin.fowlex.com",
      "admin.dev.fowlex.com",
      "dev.fowlex.com",
      "localhost:3000",
      "notfowlex.com",
      "fowlex.com.evil.example",
      "",
      null,
      undefined,
    ])
      expect(isSiteHost(host), String(host)).toBe(false);
  });

  it("sends only www on to the main domain", () => {
    expect(isWwwHost("www.fowlex.com")).toBe(true);
    expect(isWwwHost("www.fowlex.com:443")).toBe(true);
    expect(isWwwHost("fowlex.com")).toBe(false);
    expect(isWwwHost("site.fowlex.com")).toBe(false);
  });

  it("is indexed only on the main domain: a site. host is a preview", () => {
    expect(isIndexedHost("fowlex.com")).toBe(true);
    expect(isIndexedHost("site.dev.fowlex.com")).toBe(false);
    expect(isIndexedHost("site.localhost:3000")).toBe(false);
    expect(isIndexedHost("app.fowlex.com")).toBe(false);
  });
});
