import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as GUIDE } from "./help/guides/[slug]/route";
import { POST as VOTE } from "./help/guides/[slug]/vote/route";
import { GET as IMAGE } from "./help/images/[id]/route";
import { GET as SCREENS } from "./help/screens/route";
import { navFor } from "@/components/shell/nav";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HELP_ROLES } from "@/lib/help/catalog";
import { helpGuidesMigration } from "@/lib/migrations/2026-12-28-help-guides";
import { createPlan } from "@/lib/plans/service";
import { storeHelpImage } from "@/lib/uploads";
import { HelpArticleModel } from "@/models/help-article";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { realFile } from "@/test/files";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

const vote = (slug: string, body: unknown) =>
  (VOTE as (r: Request, c: { params: Promise<{ slug: string }> }) => Promise<Response>)(
    new Request(`https://app.fowlex.com/api/help/guides/${slug}/vote`, { method: "POST", body: JSON.stringify(body) }),
    { params: Promise.resolve({ slug }) },
  );
const image = (id: string) =>
  (IMAGE as (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>)(
    new Request(`https://app.fowlex.com/api/help/images/${id}`),
    { params: Promise.resolve({ id }) },
  );

describe("/api/help", () => {
  it("takes “Was this helpful?” from anyone signed in, even a read-only business", async () => {
    await HelpArticleModel.create({
      slug: "log-the-day",
      title: "Log the day",
      category: "daily-log",
      status: "published",
    });
    expect((await vote("log-the-day", { helpful: true })).status).toBe(401);

    const tunde = actor({ role: "staff" });
    session.user = tunde;
    // The business stopped paying: it reads only, but may still answer.
    await seatActors();
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    await SubscriptionModel.create({ businessId: tunde.businessId, planId: plan.id, status: "read_only" });
    const res = await vote("log-the-day", { helpful: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ helpful: { yes: 1, no: 0 }, myVote: true });
    expect((await vote("log-the-day", "junk")).status).toBe(400);
    const notJson = await (VOTE as (r: Request, c: { params: Promise<{ slug: string }> }) => Promise<Response>)(
      new Request("https://app.fowlex.com/api/help/guides/log-the-day/vote", { method: "POST", body: "{" }),
      { params: Promise.resolve({ slug: "log-the-day" }) },
    );
    expect(notJson.status).toBe(400);
  });

  it("shows a guide's pictures to anyone signed in", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    const { url } = await storeHelpImage(realFile("image/webp", 16, "a.webp"));
    const id = url.split("/").pop()!;
    expect((await image(id)).status).toBe(401);
    session.user = actor({ role: "sales" });
    const res = await image(id);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect((await image("0b7c6f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e")).status).toBe(404);
    vi.unstubAllEnvs();
  });

  it("gives each role's screens their guide, covering every page that role can open (6.8)", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    const screens = () => (SCREENS as () => Promise<Response>)();
    expect((await screens()).status).toBe(401);
    for (const role of HELP_ROLES) {
      session.user = actor({ role });
      const { screens: map } = await (await screens()).json();
      for (const { href } of navFor(role).flatMap((g) => g.items)) expect(map[href], `${role} on ${href}`).toBeTruthy();
    }
    // Staff never get the billing guide's link.
    session.user = actor({ role: "staff" });
    expect((await (await screens()).json()).screens["/settings/billing"]).toBeUndefined();
  });

  it("opens one guide for the sheet, or says it isn't there", async () => {
    await helpGuidesMigration.up({ dryRun: false, log: () => {} });
    const guide = (slug: string) =>
      (GUIDE as (r: Request, c: { params: Promise<{ slug: string }> }) => Promise<Response>)(
        new Request(`https://app.fowlex.com/api/help/guides/${slug}`),
        { params: Promise.resolve({ slug }) },
      );
    session.user = actor({ role: "staff" });
    const res = await guide("log-the-day");
    expect(res.status).toBe(200);
    expect((await res.json()).guide).toMatchObject({ slug: "log-the-day", body: expect.stringContaining("1.") });
    expect((await guide("plan-and-billing")).status).toBe(404);
  });
});
