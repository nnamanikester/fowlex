import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, type HeaderRule, headerRules, MARKETING_HOSTS, securityHeaders } from "./headers";
import { isWhatItSays, sniffType } from "./sniff";
import { resendSignatureValid } from "@/lib/operations/service";
import { realFile } from "@/test/files";

const bytes = async (file: File) => new Uint8Array(await file.arrayBuffer());

describe("what a file really is", () => {
  it("knows photos and PDFs by their first bytes, whatever they're called", async () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"])
      expect(sniffType(await bytes(realFile(type)))).toBe(type);
    expect(sniffType(await bytes(realFile("image/heif")))).toBe("image/heic");
    expect(sniffType(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffType(new Uint8Array())).toBeNull();
  });

  it("refuses a file that isn't what it says", async () => {
    expect(isWhatItSays(await bytes(realFile("image/png")), "image/png")).toBe(true);
    expect(isWhatItSays(await bytes(realFile("image/heic")), "image/heif")).toBe(true);
    expect(isWhatItSays(await bytes(realFile("image/png")), "image/jpeg")).toBe(false);
    expect(isWhatItSays(new TextEncoder().encode("<svg onload=alert(1)>"), "image/png")).toBe(false);
  });
});

describe("security headers", () => {
  const header = (dev: boolean, key: string) => securityHeaders({ dev }).find((h) => h.key === key)?.value;

  it("in production: HSTS, no framing, nosniff, a strict policy and few browser features", () => {
    expect(header(false, "Strict-Transport-Security")).toBe("max-age=63072000; includeSubDomains");
    expect(header(false, "X-Frame-Options")).toBe("DENY");
    expect(header(false, "X-Content-Type-Options")).toBe("nosniff");
    expect(header(false, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(header(false, "Permissions-Policy")).toContain("microphone=()");
    const csp = header(false, "Content-Security-Policy")!;
    for (const rule of [
      "default-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ])
      expect(csp).toContain(rule);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("upgrade-insecure-requests");
    // The app and the console never run WebAssembly or read blob: URLs.
    expect(csp).not.toContain("wasm-unsafe-eval");
    expect(csp).not.toMatch(/connect-src[^;]*blob:/);
  });

  it("the 3D pages, and only they, may compile WebAssembly and read blob: textures", () => {
    const csp = (rule: HeaderRule) => rule.headers.find((h) => h.key === "Content-Security-Policy")!.value;
    const [app, ...threeD] = headerRules();
    expect(app.source).toBe("/:path*");
    expect(app.has).toBeUndefined();
    expect(csp(app)).not.toContain("wasm-unsafe-eval");
    expect(app.headers.map((h) => h.key)).toContain("Strict-Transport-Security");
    expect(threeD.map((r) => r.has?.[0].value ?? r.source)).toEqual([
      ...MARKETING_HOSTS,
      "/dev/look-dev",
      "/dev/look-dev/:path*",
    ]);
    for (const rule of threeD) {
      expect(csp(rule)).toContain("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'");
      expect(csp(rule)).toMatch(/connect-src 'self' blob: /);
      expect(csp(rule)).toContain("frame-ancestors 'none'");
    }
    expect(csp(headerRules({ dev: true })[3])).toContain("'unsafe-eval'");
    // The hosts are patterns, as Next matches them: the main domain, its www, any site. preview, and
    // nothing that merely contains them.
    const hosts = MARKETING_HOSTS.map((h) => new RegExp(`^${h}$`));
    const isThreeD = (host: string) => hosts.some((r) => r.test(host));
    for (const host of ["fowlex.com", "www.fowlex.com", "site.dev.fowlex.com", "site.localhost:3000"])
      expect(isThreeD(host), host).toBe(true);
    for (const host of ["app.fowlex.com", "admin.fowlex.com", "fowlexXcom", "dev.fowlex.com"])
      expect(isThreeD(host), host).toBe(false);
  });

  it("in development: no HSTS, and what the dev server needs", () => {
    expect(header(true, "Strict-Transport-Security")).toBeUndefined();
    expect(contentSecurityPolicy({ dev: true })).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy({ dev: true })).toContain("ws:");
  });
});

describe("Resend's delivery reports", () => {
  const SECRET = `whsec_${Buffer.from("a-resend-secret").toString("base64")}`;
  const signed = (body: string, at: number) => {
    const signature = createHmac("sha256", Buffer.from("a-resend-secret"))
      .update(`msg_1.${at}.${body}`)
      .digest("base64");
    return new Headers({ "svix-id": "msg_1", "svix-timestamp": String(at), "svix-signature": `v1,${signature}` });
  };

  it("are taken when signed just now, and refused as a replay when signed long ago or far ahead", () => {
    const now = Date.parse("2026-12-20T10:00:00Z");
    const at = now / 1000;
    expect(resendSignatureValid("{}", signed("{}", at), SECRET, now)).toBe(true);
    expect(resendSignatureValid("{}", signed("{}", at - 600), SECRET, now)).toBe(false);
    expect(resendSignatureValid("{}", signed("{}", at + 600), SECRET, now)).toBe(false);
    const garbled = signed("{}", at);
    garbled.set("svix-timestamp", "soon");
    expect(resendSignatureValid("{}", garbled, SECRET, now)).toBe(false);
  });
});
