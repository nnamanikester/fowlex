import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

/*
 * The service worker keeps a copy of each page and file it fetches, so they open with no signal
 * (public/sw.js). The copy is made before the page gets the response: once the page has read it,
 * its body is used and can't be copied.
 */
function worker() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const stored = new Map<string, Response>();
  const cache = {
    put: vi.fn(
      async (key: Request | string, res: Response) =>
        void stored.set(String(typeof key === "string" ? key : key.url), res),
    ),
    add: vi.fn(async () => undefined),
  };
  const self = {
    addEventListener: (type: string, fn: (event: unknown) => void) => (handlers[type] = fn),
    location: { origin: "https://app.fowlex.com" },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  const caches = {
    // Opening a cache takes a moment, as it does on a phone: the page has read the response by then.
    open: vi.fn(() => new Promise((resolve) => setTimeout(() => resolve(cache), 5))),
    match: vi.fn(async (key: string) => stored.get(String(key))),
    keys: vi.fn(async () => []),
    delete: vi.fn(),
  };
  new Function("self", "caches", "fetch", readFileSync(join(__dirname, "../../public/sw.js"), "utf8"))(
    self,
    caches,
    async () => new Response("<html>Today</html>", { status: 200 }),
  );
  return { handlers, stored };
}

async function request(handlers: Record<string, (event: unknown) => void>, url: string, mode: string) {
  let answer: Promise<Response> | undefined;
  const waits: Promise<unknown>[] = [];
  handlers.fetch({
    request: new Proxy(new Request(url), { get: (t, k) => (k === "mode" ? mode : Reflect.get(t, k)) }),
    respondWith: (p: Promise<Response>) => (answer = p),
    waitUntil: (p: Promise<unknown>) => void waits.push(p),
  });
  // The page reads the response at once, as a browser does.
  const text = await (await answer!).text();
  await Promise.all(waits);
  return text;
}

describe("the service worker", () => {
  it("keeps a copy of a page it opens, so it opens again with no signal", async () => {
    const { handlers, stored } = worker();
    expect(await request(handlers, "https://app.fowlex.com/batches/b1?tab=health", "navigate")).toBe(
      "<html>Today</html>",
    );
    const kept = stored.get("https://app.fowlex.com/batches/b1?tab=health");
    expect(await kept?.text()).toBe("<html>Today</html>");
  });

  it("keeps the app's own files once fetched", async () => {
    const { handlers, stored } = worker();
    await request(handlers, "https://app.fowlex.com/_next/static/chunks/2.js", "no-cors");
    expect(await stored.get("https://app.fowlex.com/_next/static/chunks/2.js")?.text()).toBe("<html>Today</html>");
  });
});
