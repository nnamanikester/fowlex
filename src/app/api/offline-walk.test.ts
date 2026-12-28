import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { ONLINE_ONLY, ONLINE_PLACES, WHY, urlNeedsSignal } from "@/lib/offline/online-only";

/**
 * What needs a signal, and keeping it so (18.13). Every API route that changes something is either
 * safe to send twice from a phone's outbox, or needs a signal and is listed with its reason in
 * src/lib/offline/online-only.ts. Safe to send twice: it runs through `apiRoute`, which runs a save
 * once per request id (`changedOnce`, proved by sending the same save twice in
 * src/lib/offline/once.test.ts), and an add also keeps the record the first copy made.
 */
const API = __dirname;
const SRC = join(__dirname, "..", "..");
const CHANGING = ["POST", "PUT", "PATCH", "DELETE"] as const;

function files(dir: string, match: (name: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, match);
    return match(name) ? [path] : [];
  });
}

/** Every changing route: "METHOD path" with how its handler is made. */
const routes = files(API, (n) => n === "route.ts").flatMap((file) => {
  const path = relative(API, file).replace(/\/?route\.ts$/, "");
  const text = readFileSync(file, "utf8");
  return CHANGING.filter((m) =>
    new RegExp(`export (const|async function|function) ${m}\\b|export \\{[^}]*\\b${m}\\b`).test(text),
  ).map((method) => ({
    key: `${method} ${path}`,
    path,
    once: new RegExp(`export const ${method} = apiRoute\\(`).test(text),
  }));
});

const place = (path: string) => Object.keys(ONLINE_PLACES).find((p) => `${path}/`.startsWith(p));

describe("what needs a signal", () => {
  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(routes.map((r) => r.key)).toContain("POST logs");
  });

  it("has every changing route safe to send twice, or needing a signal with its reason", () => {
    const loose = routes.filter((r) => !place(r.path) && !ONLINE_ONLY[r.key] && !r.once).map((r) => r.key);
    expect(loose).toEqual([]);
  });

  it("lists only routes that are there, each with a reason in plain words", () => {
    const keys = new Set(routes.map((r) => r.key));
    expect(Object.keys(ONLINE_ONLY).filter((k) => !keys.has(k))).toEqual([]);
    for (const why of Object.values(ONLINE_ONLY)) expect(WHY[why]).toMatch(/with a signal\.$/);
    for (const [prefix, reason] of Object.entries(ONLINE_PLACES)) {
      expect(readdirSync(API)).toContain(prefix.slice(0, -1));
      expect(reason).toMatch(/\.$/);
    }
  });

  it("never has a screen keep on the phone what needs a signal", () => {
    const screens = files(SRC, (n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n));
    const queued: string[] = [];
    for (const file of screens) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(
        /sendOrKeep(?:<[^>]*>)?\(\s*[`"](\/api\/[^`"]+)[`"][^)]*?(method:\s*"(PATCH|DELETE)")?/g,
      )) {
        const url = m[1].replace(/\$\{[^}]+\}/g, "x");
        const method = m[3] ?? "POST";
        if (urlNeedsSignal(method, url)) queued.push(`${relative(SRC, file)}: ${method} ${m[1]}`);
      }
    }
    expect(queued).toEqual([]);
  });

  it("reads a screen's URL against the routes", () => {
    expect(urlNeedsSignal("POST", "/api/expenses/66ab12/pay")).toBe("money");
    expect(urlNeedsSignal("POST", "/api/wallet/top-up?x=1")).toBe("money");
    expect(urlNeedsSignal("POST", "/api/expenses")).toBeNull();
    expect(urlNeedsSignal("GET", "/api/wallet/top-up")).toBeNull();
  });
});
