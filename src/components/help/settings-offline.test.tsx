// @vitest-environment jsdom
import * as React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContactForm } from "./contact-form";
import { forgetSupportContacts } from "./help-menu";
import { HelpHome } from "./help-home";
import { GUIDES } from "./guides-on-phone";
import { useSellNow } from "@/app/(dashboard)/sales/_components/sell-now-flow/use-sell-now";
import { PasswordPanel, type ProfileData, ProfilePanel } from "@/components/account/my-account";
import { plainText } from "@/lib/help/markdown";
import { SEED_GUIDES } from "@/lib/help/seed-guides";
import type { GuideCard } from "@/lib/help/service";
import { changeOrKeep } from "@/lib/offline/change";
import { setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import { WorkspaceProvider } from "@/lib/workspace";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Settings, account and help with no signal (18.12): a price list changed on the phone is sold at
 * before it sends; the guides are read and searched from the phone, their pictures kept by the
 * service worker; changing the password says it needs a signal; a message to Fowlex waits on the
 * phone and lands once (src/lib/help/support-once.test.ts).
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/help",
  useSearchParams: () => new URLSearchParams(),
}));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  message: vi.fn(),
  warning: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/upload-client", () => ({ shrinkImage: async (f: File) => f, uploadReceipt: vi.fn() }));
Element.prototype.scrollIntoView ??= function () {};
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const noSignal = () =>
  vi.fn(async (path: string) => {
    if (path === "/api/help/contact") return new Response(JSON.stringify({ contacts: {} }), { status: 200 });
    throw new TypeError("Failed to fetch");
  });
const inBusiness = (ui: React.ReactNode) => (
  <WorkspaceProvider
    me={{ id: "m1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
    businesses={[{ id: "m1", businessId: "b1", businessName: "Fowlex Farms", role: "owner" }]}
    batches={[]}
  >
    {ui}
  </WorkspaceProvider>
);

beforeEach(() => {
  newPhone();
  forgetSupportContacts();
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setOnline(true);
});

describe("the price list, changed with no signal", () => {
  it("is sold at on this phone before it sends", async () => {
    setOnline(false);
    vi.stubGlobal("fetch", noSignal());
    const props = {
      batches: [{ id: "b1", code: "B-2026-07", free: 100, birdGrams: 2000 }],
      prices: [{ id: "p1", name: "Live bird", pricing: "perBird" as const, priceKobo: 700_000 }],
      today: "2026-12-27",
      simulated: false,
      onClose: vi.fn(),
      onDone: vi.fn(),
    };
    const { result } = renderHook(() => useSellNow(props), { wrapper: ({ children }) => inBusiness(children) });
    expect(result.current.prices).toEqual(props.prices);
    // The farm raises its price, offline.
    await act(async () => {
      await changeOrKeep(
        "/api/shop",
        { prices: [{ id: "p1", name: "Live bird", pricing: "perBird", priceKobo: 800_000 }] },
        { label: "The price list", farm: null },
      );
    });
    await waitFor(() =>
      expect(result.current.prices).toEqual([{ id: "p1", name: "Live bird", pricing: "perBird", priceKobo: 800_000 }]),
    );
    expect((await keptFor(ADA)).queued).toMatchObject([{ url: "/api/shop", method: "PATCH" }]);
  });
});

describe("your name, with no signal", () => {
  const PROFILE: ProfileData = {
    name: "Ada Obi",
    email: "ada@gmail.com",
    phone: "",
    photoAt: null,
    pendingEmail: null,
  };

  it("is kept on the phone and shown as changed; the photo needs a signal", async () => {
    setOnline(false);
    vi.stubGlobal("fetch", noSignal());
    render(inBusiness(<ProfilePanel profile={PROFILE} />));
    fireEvent.click(screen.getByRole("button", { name: /^Name\s*Ada Obi/ }));
    const sheet = screen.getByRole("dialog");
    fireEvent.change(within(sheet).getByLabelText("Name"), { target: { value: "Ada Okafor" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(toast.success.mock.calls[0]?.[0]).toBe("Saved on this phone. It sends by itself when you're online."),
    );
    expect(screen.getByRole("button", { name: /^Name\s*Ada Okafor/ })).toBeTruthy();
    expect((await keptFor(ADA)).queued).toMatchObject([
      { url: "/api/account", method: "PATCH", body: { name: "Ada Okafor" } },
    ]);
    expect(screen.getByText(/Your photo goes up as it is\./)).toBeTruthy();
  });
});

describe("the password, with no signal", () => {
  it("says it needs a signal, calmly", () => {
    setOnline(false);
    render(<PasswordPanel avoid={[]} />);
    const button = screen.getByRole("button", { name: /Change your password/ });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Needs a signal.")).toBeTruthy();
    expect(screen.getByText(/It proves who you are, so it happens with a signal\./)).toBeTruthy();
  });
});

describe("a message to Fowlex, with no signal", () => {
  it("is kept on the phone, and says when it sends", async () => {
    setOnline(false);
    vi.stubGlobal("fetch", noSignal());
    render(inBusiness(<ContactForm from="/inventory" />));
    fireEvent.click(await screen.findByRole("button", { name: "Something isn't working" }));
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "The feed I bought doesn't show." } });
    fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(screen.getByText(/Your message sends by itself when you're online\./)).toBeTruthy();
    expect((await keptFor(ADA)).queued).toMatchObject([
      {
        url: "/api/help/support",
        body: { topic: "problem", message: "The feed I bought doesn't show.", page: "/inventory" },
      },
    ]);
  });

  it("says a screenshot needs a signal, never dropping it quietly", async () => {
    setOnline(false);
    vi.stubGlobal("fetch", noSignal());
    render(inBusiness(<ContactForm from="/inventory" />));
    fireEvent.click(await screen.findByRole("button", { name: "Something isn't working" }));
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "The feed I bought doesn't show." } });
    fireEvent.click(screen.getByRole("button", { name: "Add a screenshot" }));
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [new File([new Uint8Array([1])], "shot.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
    expect(await screen.findByText(/A screenshot goes up with a signal\./)).toBeTruthy();
    expect((await keptFor(ADA)).queued).toEqual([]);
  });
});

describe("the guides, with no signal", () => {
  const GUIDE_CARDS: GuideCard[] = SEED_GUIDES.map((g) => ({
    slug: g.slug,
    title: g.title,
    summary: g.summary,
    category: g.category,
    keywords: g.keywords,
    popular: !!g.popular,
    text: plainText(g.body),
  }));

  it("are read and searched from what this phone kept, saying when", async () => {
    await keepSnapshot(GUIDES, GUIDE_CARDS, { takenAt: "2026-12-20T09:14:00Z" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<HelpHome guides={Promise.reject(new TypeError("Failed to fetch"))} initialQuery="vacine" />);
    const results = await screen.findByRole("region", { name: "Search results" });
    expect(within(results).getAllByRole("link").length).toBeGreaterThan(0);
    expect(screen.getByText(/^As of 20 Dec, /)).toBeTruthy();
    expect(screen.queryByText("The guides didn't load.")).toBeNull();
  });

  it("are kept as they land, every guide's page asked to be kept for reading", async () => {
    const postMessage = vi.fn();
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ active: { postMessage } }) },
    });
    window.localStorage.removeItem("fowlex_help_kept");
    render(<HelpHome guides={GUIDE_CARDS} />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
    const { paths } = postMessage.mock.calls[0][0] as { paths: string[] };
    expect(paths[0]).toBe("/help");
    expect(paths).toContain(`/help/${GUIDE_CARDS[0].slug}`);
    Reflect.deleteProperty(navigator, "serviceWorker");
  });
});

describe("the service worker and the guides' pictures", () => {
  type Listener = (event: {
    request: Request;
    respondWith: (r: Promise<Response>) => void;
    waitUntil?: (p: Promise<unknown>) => void;
    data?: unknown;
  }) => void;
  function worker() {
    const listeners: Record<string, Listener> = {};
    const stored = new Map<string, Response>();
    const caches = {
      match: vi.fn(async (r: Request | string) => stored.get(typeof r === "string" ? r : r.url)?.clone()),
      open: vi.fn(async () => ({
        put: vi.fn(
          async (r: Request | string, res: Response) => void stored.set(typeof r === "string" ? r : r.url, res),
        ),
      })),
      keys: vi.fn(async () => []),
      delete: vi.fn(),
    };
    const self = {
      location: { origin: "https://app.fowlex.com" },
      addEventListener: (type: string, fn: Listener) => void (listeners[type] = fn),
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn() },
      registration: {},
    };
    const fetch = vi.fn(async (r: Request | string) => {
      const url = typeof r === "string" ? r : r.url;
      return url.includes("/help/getting-started")
        ? new Response(
            '<script src="/_next/static/chunks/guide-1a2b.js"></script><img src="/api/help/images/abc123"><img src="/help/shots/log.png">',
            { status: 200 },
          )
        : new Response("picture", { status: 200 });
    });
    new Function("self", "caches", "fetch", readFileSync(join(process.cwd(), "public/sw.js"), "utf8"))(
      self,
      caches,
      fetch,
    );
    return { listeners, stored, fetch };
  }

  it("keeps a guide's picture once fetched, and gives it back with no signal", async () => {
    const { listeners, stored, fetch } = worker();
    const ask = async (url: string) => {
      const answer: { r: Promise<Response> | null } = { r: null };
      listeners.fetch({ request: new Request(url), respondWith: (r) => (answer.r = r) });
      return answer.r;
    };
    expect(await ask("https://app.fowlex.com/api/help/guides/x")).toBeNull();
    const first = await ask("https://app.fowlex.com/api/help/images/abc123");
    expect(await first!.text()).toBe("picture");
    await waitFor(() => expect(stored.has("https://app.fowlex.com/api/help/images/abc123")).toBe(true));
    fetch.mockClear();
    const again = await ask("https://app.fowlex.com/api/help/images/abc123");
    expect(await again!.text()).toBe("picture");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a guide's pictures and scripts with its page, so it opens never having been opened", async () => {
    const { listeners, stored } = worker();
    let done: Promise<unknown> = Promise.resolve();
    listeners.message({
      data: { type: "warm", paths: ["/help/getting-started"] },
      waitUntil: (p: Promise<unknown>) => void (done = p),
    } as never);
    await done;
    await waitFor(() => {
      expect(stored.has("https://app.fowlex.com/api/help/images/abc123")).toBe(true);
      expect(stored.has("https://app.fowlex.com/help/shots/log.png")).toBe(true);
      expect(stored.has("https://app.fowlex.com/_next/static/chunks/guide-1a2b.js")).toBe(true);
    });
  });
});
