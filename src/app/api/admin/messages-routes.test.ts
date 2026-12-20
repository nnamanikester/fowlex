import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as end } from "./announcements/[id]/end/route";
import { POST as duplicate } from "./announcements/[id]/duplicate/route";
import { DELETE as remove, GET as one, PATCH as change } from "./announcements/[id]/route";
import { POST as count } from "./announcements/audience/route";
import { POST as upload } from "./announcements/images/route";
import { GET as list, POST as write } from "./announcements/route";
import { GET as consolePicture } from "./public/messages/images/[id]/route";
import { POST as tell } from "../announcements/[id]/route";
import { GET as mine } from "../announcements/route";
import { GET as picture } from "../public/messages/images/[id]/route";
import { GET as opened } from "../public/messages/opened/[id]/[token]/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import {
  audienceCount,
  deleteDraft,
  messageDetail,
  messagesDesk,
  messagesFor,
  openToken,
  recordEmailOpen,
  recordReceipt,
  sendDueMessageEmails,
} from "@/lib/messages/service";
import { messagesMigration } from "@/lib/migrations/2026-12-30-messages";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { localUploads } from "@/lib/uploads";
import { AdminAuditModel } from "@/models/admin-audit";
import { AnnouncementDismissalModel, AnnouncementModel, AnnouncementReceiptModel } from "@/models/announcement";
import { AnnouncementEmailOpenModel } from "@/models/announcement-email-open";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  session.user = null;
  outbox().length = 0;
  vi.stubEnv("APP_URL", "https://app.fowlex.com");
});
afterEach(() => vi.unstubAllEnvs());

const HOUR = 3_600_000;
const req = (path: string, method = "GET", body?: unknown) =>
  new Request(`https://admin.fowlex.com/api${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });
const json = async (r: Response | Promise<Response>) => (await r).json();
const refused = async (r: Response | Promise<Response>) => {
  const res = await r;
  return { status: res.status, ...(await res.json()).error };
};

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({
    role,
    email: `${role}-${new Types.ObjectId()}@fowlex.com`,
    name: "Sade Admin",
  });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

const PLAN = {
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: {},
  trial: { on: false },
  features: [],
};

/** Harbour (Growth, Lagos; Ada the owner, Tunde a manager), Sunrise (Growth, Oyo; Chi), Small (Starter; Bola). */
async function businesses() {
  const growth = await createPlan({ ...PLAN, name: "Growth" });
  const starter = await createPlan({ ...PLAN, name: "Starter", isDefault: true });
  const { actor: ada } = await seatMember(actor({ role: "owner", name: "Ada Obi", email: "ada@harbour.ng" }));
  const { actor: tunde } = await seatMember(
    actor({ role: "manager", name: "Tunde", email: "tunde@harbour.ng", farmId: ada.farmId }),
  );
  const { actor: chi } = await seatMember(actor({ role: "owner", name: "Chi Eze", email: "chi@sunrise.ng" }));
  const { actor: bola } = await seatMember(actor({ role: "owner", name: "Bola", email: "bola@small.ng" }));
  await seatActors();
  await assignPlan(ada.businessId, growth.id);
  await assignPlan(chi.businessId, growth.id);
  await assignPlan(bola.businessId, starter.id);
  await BusinessModel.updateOne({ _id: ada.businessId }, { name: "Harbour Birds" }).setOptions(ALL_BUSINESSES);
  await FarmModel.updateOne({ _id: ada.farmId }, { state: "Lagos" }).setOptions(ALL_BUSINESSES);
  await FarmModel.updateOne({ _id: chi.farmId }, { state: "Oyo" }).setOptions(ALL_BUSINESSES);
  return { ada, tunde, chi, bola };
}

const inApp = async (user: CurrentUser) => {
  session.user = user;
  const r = (await json(mine())).messages as { id: string; kind: string; title: string; slides: unknown[] }[];
  session.user = null;
  return r;
};

/** Uploads a picture as staff: its address. */
async function picture1() {
  const form = new FormData();
  form.set("file", new File([new Uint8Array([137, 80, 78, 71])], "slide.png", { type: "image/png" }));
  const r = await upload(
    new Request("https://admin.fowlex.com/api/announcements/images", { method: "POST", body: form }),
  );
  expect(r.status).toBe(201);
  return (await r.json()).url as string;
}

const NEWS = (url: string) => ({
  kind: "news",
  title: "December's new things",
  slides: [
    { image: { url, alt: "The new report" }, title: "Reports by house", body: "See each house's numbers." },
    { image: null, title: "Faster daily log", body: "" },
    { image: { url, alt: "Wallet" }, title: "Withdraw in a tap", body: "To your own bank." },
  ],
  audience: { kind: "everyone", people: "everyone" },
});

describe("messages in the console and the app (the messages redo, 7.11)", () => {
  it("writes a What's new with uploaded pictures as a draft, publishes it, shows it once in the app, and counts what people did", async () => {
    const { ada, tunde, chi } = await businesses();
    await signInAs("support");
    const url = await picture1();
    expect(url).toMatch(/^\/api\/public\/messages\/images\/[0-9a-f-]{36}$/);
    // The picture is served to anyone (emails show it), on the app's host and the console's.
    const id = url.split("/").pop()!;
    expect((await picture(req(url), ctx({ id }))).headers.get("Cache-Control")).toContain("public");
    expect((await consolePicture(req(url), ctx({ id }))).status).toBe(200);
    expect((await picture(req("/x"), ctx({ id: "nope" }))).status).toBe(404);

    const draft = (await json(write(req("/announcements", "POST", NEWS(url))))).message;
    expect(draft).toMatchObject({
      state: "draft",
      slides: [{ title: "Reports by house" }, {}, {}],
      reach: { businesses: 3, people: 4 },
    });
    // A draft shows to nobody.
    expect(await inApp(ada)).toEqual([]);

    const published = (
      await json(
        change(req(`/announcements/${draft.id}`, "PATCH", { ...NEWS(url), publish: true }), ctx({ id: draft.id })),
      )
    ).message;
    expect(published.state).toBe("live");
    const shown = await inApp(ada);
    expect(shown).toMatchObject([{ id: draft.id, kind: "news", slides: [{ image: { url } }, { image: null }, {}] }]);

    // Ada sees it and puts it away; Tunde clicks; each once. Put away, it no longer shows to her.
    session.user = ada;
    for (const what of ["seen", "seen", "dismissed"]) await tell(req("/x", "POST", { what }), ctx({ id: draft.id }));
    session.user = tunde;
    await tell(req("/x", "POST", { what: "clicked" }), ctx({ id: draft.id }));
    expect(await refused(tell(req("/x", "POST", { what: "liked" }), ctx({ id: draft.id })))).toMatchObject({
      status: 400,
    });
    expect(await refused(tell(req("/x", "POST", { what: "seen" }), ctx({ id: "nope" })))).toMatchObject({
      status: 404,
    });
    session.user = null;
    expect(await inApp(ada)).toEqual([]);
    expect(await inApp(chi)).toHaveLength(1);
    const receipt = await AnnouncementReceiptModel.findOne({ accountId: ada.accountId }).lean();
    expect(receipt!.seenAt!.getTime()).toBeLessThanOrEqual(receipt!.dismissedAt!.getTime());

    const after = (await json(one(req(`/announcements/${draft.id}`), ctx({ id: draft.id })))).message;
    expect(after.stats).toMatchObject({ seen: 1, dismissed: 1, clicked: 1, emailedTo: 0 });
    const kinds = (await AdminAuditModel.find({ action: "messages.send" }).sort({ at: 1 }).lean()).map((a) => a.kind);
    expect(kinds).toEqual(["draft", "publish"]);
  });

  it("aims at plans, states, named businesses, owners only; counts as it's chosen; and refuses what's wrong", async () => {
    const { ada, tunde, chi, bola } = await businesses();
    await signInAs("support");
    const aim = (audience: Record<string, unknown>) => json(count(req("/announcements/audience", "POST", audience)));
    expect(await aim({ kind: "plans", planKeys: ["growth"], people: "everyone" })).toEqual({
      businesses: 2,
      people: 3,
    });
    expect(await aim({ kind: "plans", planKeys: ["growth"], people: "owners" })).toEqual({ businesses: 2, people: 2 });
    expect(await aim({ kind: "states", states: ["Oyo"] })).toEqual({ businesses: 1, people: 1 });
    expect(await aim({ kind: "businesses", businessIds: [bola.businessId] })).toEqual({ businesses: 1, people: 1 });
    for (const [a, field] of [
      [{ kind: "nobody" }, "audience"],
      [{ kind: "everyone", people: "cats" }, "people"],
      [{ kind: "plans", planKeys: ["gold"] }, "planKeys"],
      [{ kind: "states", states: [] }, "states"],
      [{ kind: "businesses", businessIds: [String(new Types.ObjectId())] }, "businessIds"],
    ] as const)
      expect(await refused(count(req("/announcements/audience", "POST", a)))).toMatchObject({ status: 400, field });

    const notice = {
      kind: "notice",
      title: "Paystack is slow today",
      body: "Transfers may take an hour.",
      link: { label: "See your wallet", href: "/wallet" },
      audience: { kind: "plans", planKeys: ["growth"], people: "owners" },
      publish: true,
    };
    const made = (await json(write(req("/announcements", "POST", notice)))).message;
    expect(made).toMatchObject({
      state: "live",
      link: { href: "/wallet" },
      audience: { words: "Businesses on Growth, owners" },
    });
    expect((await inApp(ada)).map((m) => m.title)).toEqual(["Paystack is slow today"]);
    expect(await inApp(tunde)).toEqual([]);
    expect(await inApp(bola)).toEqual([]);
    const lagos = (
      await json(
        write(
          req("/announcements", "POST", {
            ...notice,
            title: "Lagos farms",
            audience: { kind: "states", states: ["Lagos"] },
          }),
        ),
      )
    ).message;
    expect((await inApp(tunde)).map((m) => m.title)).toEqual(["Lagos farms"]);
    expect((await inApp(chi)).map((m) => m.title)).toEqual(["Paystack is slow today"]);
    expect(lagos.audience.words).toBe("Farms in Lagos, everyone on the team");
    const named = (
      await json(
        write(
          req("/announcements", "POST", {
            ...notice,
            title: "Just you",
            audience: {
              kind: "businesses",
              businessIds: [bola.businessId, chi.businessId, ada.businessId],
              people: "owners",
            },
          }),
        ),
      )
    ).message;
    expect(named.audience.words).toMatch(/^Harbour Birds, .+ and 1 more, owners$|and 1 more/);

    const bad = (b: Record<string, unknown>) => refused(write(req("/announcements", "POST", { ...notice, ...b })));
    expect(await bad({ kind: "memo" })).toMatchObject({ field: "kind" });
    expect(await bad({ title: "" })).toMatchObject({ field: "title" });
    expect(await bad({ body: "" })).toMatchObject({ field: "body" });
    expect(await bad({ body: "x".repeat(2001) })).toMatchObject({ field: "body" });
    expect(await bad({ image: { url: "https://evil.example/x.png" } })).toMatchObject({ field: "image" });
    expect(await bad({ link: { label: "Go", href: "javascript:alert(1)" } })).toMatchObject({ field: "link.href" });
    expect(await bad({ link: { label: "", href: "/wallet" } })).toMatchObject({ field: "link.label" });
    expect(await bad({ startsAt: "soon" })).toMatchObject({ field: "startsAt" });
    expect(await bad({ endsAt: new Date(Date.now() - HOUR).toISOString() })).toMatchObject({ field: "endsAt" });
    const news = NEWS("/api/public/messages/images/00000000-0000-0000-0000-000000000000");
    const badNews = (b: Record<string, unknown>) => refused(write(req("/announcements", "POST", { ...news, ...b })));
    expect(await badNews({ slides: [] })).toMatchObject({ field: "slides" });
    expect(await badNews({ slides: Array.from({ length: 7 }, () => ({ title: "A" })) })).toMatchObject({
      field: "slides",
    });
    expect(await badNews({ slides: [{ title: "" }] })).toMatchObject({ field: "slides.0.title" });
    expect(await badNews({ slides: [{ title: "A", body: "x".repeat(401) }] })).toMatchObject({
      field: "slides.0.body",
    });
  });

  it("schedules, emails when it starts (once, with an open count), takes down, duplicates and deletes drafts", async () => {
    const { ada } = await businesses();
    await signInAs("support");
    const url = await picture1();
    const later = new Date(Date.now() + 2 * HOUR).toISOString();
    const scheduled = (
      await json(write(req("/announcements", "POST", { ...NEWS(url), startsAt: later, email: true, publish: true })))
    ).message;
    expect(scheduled).toMatchObject({ state: "scheduled", email: true, emailedAt: null });
    expect(await inApp(ada)).toEqual([]);
    // Nothing due yet; once started, the daily job emails everyone it's for, once.
    expect(await sendDueMessageEmails("https://app.fowlex.com")).toBe(0);
    await AnnouncementModel.updateOne({ _id: scheduled.id }, { startsAt: new Date(Date.now() - 60_000) });
    expect(await sendDueMessageEmails("https://app.fowlex.com")).toBe(4);
    expect(await sendDueMessageEmails("https://app.fowlex.com")).toBe(0);
    const mail = outbox().find((m) => m.to === "ada@harbour.ng")!;
    expect(mail.subject).toBe("New in Fowlex: December's new things");
    expect(mail.html).toContain(`https://app.fowlex.com${url}`);
    expect(mail.html).toContain(
      `/api/public/messages/opened/${scheduled.id}/${openToken(scheduled.id, "ada@harbour.ng")}`,
    );
    // Opened twice by Ada, once by an unknown token shape: counted once.
    const pix = (token: string) => opened(req("/x"), ctx({ id: scheduled.id, token }));
    expect((await pix(openToken(scheduled.id, "ada@harbour.ng"))).headers.get("Content-Type")).toBe("image/gif");
    await pix(openToken(scheduled.id, "ada@harbour.ng"));
    await pix("not-a-token");
    expect((await json(one(req("/x"), ctx({ id: scheduled.id })))).message.stats).toMatchObject({
      emailedTo: 4,
      emailsOpened: 1,
    });

    // Published to start now with an email: sent at once.
    outbox().length = 0;
    await json(
      write(
        req("/announcements", "POST", {
          kind: "notice",
          title: "Now",
          body: "Today.",
          audience: { kind: "everyone", people: "owners" },
          email: true,
          publish: true,
        }),
      ),
    );
    expect(outbox().map((m) => m.subject)).toEqual(["Now", "Now", "Now"]);

    // Taken down with a reason; ended messages can't change; a copy is a new draft.
    expect(await refused(end(req("/x", "POST", { reason: "x" }), ctx({ id: scheduled.id })))).toMatchObject({
      code: "reason_required",
    });
    const down = (await json(end(req("/x", "POST", { reason: "A slide had a mistake" }), ctx({ id: scheduled.id }))))
      .message;
    expect(down.state).toBe("ended");
    expect(
      await refused(end(req("/x", "POST", { reason: "A slide had a mistake" }), ctx({ id: scheduled.id }))),
    ).toMatchObject({ status: 409 });
    expect(await refused(change(req("/x", "PATCH", NEWS(url)), ctx({ id: scheduled.id })))).toMatchObject({
      code: "ended",
    });
    const copy = (await json(duplicate(req("/x", "POST"), ctx({ id: scheduled.id })))).message;
    expect(copy).toMatchObject({ state: "draft", title: "December's new things (copy)", emailedAt: null });
    expect(await refused(duplicate(req("/x", "POST"), ctx({ id: "nope" })))).toMatchObject({ status: 404 });
    expect(await refused(remove(req("/x", "DELETE"), ctx({ id: scheduled.id })))).toMatchObject({ code: "published" });
    expect((await remove(req("/x", "DELETE"), ctx({ id: copy.id }))).status).toBe(204);
    expect(await refused(remove(req("/x", "DELETE"), ctx({ id: copy.id })))).toMatchObject({ status: 404 });
    expect(await refused(one(req("/x"), ctx({ id: "nope" })))).toMatchObject({ status: 404 });
    expect(
      await refused(change(req("/x", "PATCH", NEWS(url)), ctx({ id: String(new Types.ObjectId()) }))),
    ).toMatchObject({ status: 404 });
    expect(
      await refused(end(req("/x", "POST", { reason: "No such message here" }), ctx({ id: "nope" }))),
    ).toMatchObject({ status: 404 });

    // A live message can change, but not its start.
    const live = (await json(write(req("/announcements", "POST", { ...NEWS(url), publish: true })))).message;
    const edited = (
      await json(
        change(req("/x", "PATCH", { ...NEWS(url), title: "Fixed title", startsAt: later }), ctx({ id: live.id })),
      )
    ).message;
    expect(edited).toMatchObject({ title: "Fixed title", state: "live", startsAt: live.startsAt });
    expect((await AdminAuditModel.findOne({ kind: "edit" }).lean())!.before).toMatchObject({ state: "live" });
  });

  it("is for staff who send messages; lists views with counts and pages", async () => {
    await businesses();
    await signInAs("treasury");
    expect((await list(req("/announcements"))).status).toBe(403);
    expect((await upload(new Request("https://admin.fowlex.com/x", { method: "POST" }))).status).toBe(403);
    jar.clear();
    await signInAs("support");
    expect(await refused(upload(new Request("https://admin.fowlex.com/x", { method: "POST" })))).toMatchObject({
      status: 400,
    });
    const base = { kind: "notice", body: "Hello.", audience: { kind: "everyone" } };
    await write(req("/announcements", "POST", { ...base, title: "A draft" }));
    await write(req("/announcements", "POST", { ...base, title: "Live one", publish: true }));
    await write(
      req("/announcements", "POST", {
        ...base,
        title: "Later one",
        startsAt: new Date(Date.now() + HOUR).toISOString(),
        publish: true,
      }),
    );
    const desk = await json(list(req("/announcements?view=all&size=5")));
    expect(desk.counts).toEqual({ all: 3, draft: 1, scheduled: 1, live: 1, ended: 0 });
    expect(desk.choices).toMatchObject({ plans: [{ key: "growth" }, { key: "starter" }], states: ["Lagos", "Oyo"] });
    expect((await json(list(req("/announcements?view=live")))).rows.map((r: { title: string }) => r.title)).toEqual([
      "Live one",
    ]);
    expect((await json(list(req("/announcements?q=later")))).total).toBe(1);
    expect(await json(list(req("/announcements?view=nope&page=2&size=1")))).toMatchObject({
      page: 2,
      size: 5,
      rows: [],
    });
  });

  it("moves messages from before the redo: audience, published, slides, and dismissals to receipts, once", async () => {
    const { ada } = await businesses();
    const at = new Date("2026-12-01T10:00:00Z");
    const [news, notice, everyone] = Object.values(
      (
        await AnnouncementModel.collection.insertMany([
          {
            kind: "news",
            title: "New reports",
            body: "See them.",
            audience: { kind: "plan", planKey: "growth", businessId: null },
            startsAt: at,
            endsAt: null,
            endedAt: null,
            emailOwners: true,
            emailedTo: 2,
            createdAt: at,
          },
          {
            kind: "notice",
            title: "Notice",
            body: "Hi.",
            audience: { kind: "business", planKey: null, businessId: new Types.ObjectId(ada.businessId) },
            startsAt: at,
            endsAt: null,
            endedAt: null,
            emailOwners: false,
            createdAt: at,
          },
          {
            kind: "notice",
            title: "All",
            body: "Hi.",
            audience: { kind: "everyone", planKey: null, businessId: null },
            startsAt: at,
            endsAt: null,
            endedAt: null,
          },
        ])
      ).insertedIds,
    );
    await AnnouncementDismissalModel.collection.insertOne({
      announcementId: news,
      accountId: new Types.ObjectId(ada.accountId),
      at,
    });
    const log = () => undefined;
    expect(await messagesMigration.up({ dryRun: true, log })).toEqual({ messages: 3, dismissals: 1 });
    expect(await messagesMigration.up({ dryRun: false, log })).toEqual({ messages: 3, dismissals: 1 });
    const rows = await AnnouncementModel.collection.find({}).sort({ title: 1 }).toArray();
    expect(rows.map((r) => [r.title, r.audience.kind, r.publishedAt?.getTime(), r.email, r.slides.length])).toEqual([
      ["All", "everyone", at.getTime(), false, 0],
      ["New reports", "plans", at.getTime(), true, 1],
      ["Notice", "businesses", at.getTime(), false, 0],
    ]);
    expect(rows[2].audience.businessIds.map(String)).toEqual([ada.businessId]);
    expect(rows[0].emailOwners).toBeUndefined();
    expect(await AnnouncementReceiptModel.countDocuments({ announcementId: news, dismissedAt: at })).toBe(1);
    expect(await messagesMigration.up({ dryRun: false, log })).toEqual({ messages: 0, dismissals: 1 });
    expect(await AnnouncementReceiptModel.countDocuments({})).toBe(1);
    // It now shows in the app as the new shape: put away for Ada already.
    expect((await inApp(ada)).map((m) => m.title).sort()).toEqual(["All", "Notice"]);
    void notice;
    void everyone;
    expect(localUploads()).toBeTruthy();
  });

  it("moves old messages with a missing plan, business or words, dated by their start", async () => {
    const at = new Date("2026-11-01T10:00:00Z");
    await AnnouncementModel.collection.insertMany([
      {
        kind: "news",
        title: "No words",
        audience: { kind: "plan", planKey: null },
        startsAt: at,
        endsAt: null,
        endedAt: null,
      },
      {
        kind: "notice",
        title: "Gone",
        body: "Hi.",
        audience: { kind: "business", businessId: null },
        startsAt: at,
        endsAt: null,
        endedAt: null,
      },
    ]);
    await messagesMigration.up({ dryRun: false, log: () => undefined });
    const rows = await AnnouncementModel.collection.find({}).sort({ title: 1 }).toArray();
    expect(rows.map((r) => [r.title, r.audience.planKeys, r.audience.businessIds, r.publishedAt, r.slides])).toEqual([
      ["Gone", [], [], at, []],
      ["No words", [], [], at, [{ image: null, title: "No words", body: "" }]],
    ]);
  });

  it("names audiences in words, records nothing for staff looking as a business, and shows owners-only to owners", async () => {
    const { ada, tunde, chi, bola } = await businesses();
    await signInAs("support");
    const named = (
      await json(
        write(
          req("/announcements", "POST", {
            kind: "notice",
            title: "Several",
            body: "Hi.",
            audience: {
              kind: "businesses",
              businessIds: [ada.businessId, chi.businessId, bola.businessId],
              people: "owners",
            },
            publish: true,
          }),
        ),
      )
    ).message;
    expect(named.audience.words).toMatch(/ and 1 more, owners$/);
    const plans = (
      await json(
        write(
          req("/announcements", "POST", {
            kind: "notice",
            title: "Plans",
            body: "Hi.",
            audience: { kind: "plans", planKeys: ["growth", "starter"] },
            publish: true,
          }),
        ),
      )
    ).message;
    expect(plans.audience.words).toBe("Businesses on Growth or Starter, everyone on the team");
    // A named business that's gone reads as such.
    const pair = (
      await json(
        write(
          req("/announcements", "POST", {
            kind: "notice",
            title: "Pair",
            body: "Hi.",
            audience: { kind: "businesses", businessIds: [ada.businessId, bola.businessId] },
          }),
        ),
      )
    ).message;
    await BusinessModel.deleteOne({ _id: bola.businessId }).setOptions(ALL_BUSINESSES);
    expect((await json(one(req("/x"), ctx({ id: pair.id })))).message.audience.words).toMatch(
      /a business no longer here/,
    );
    // A visit from Fowlex's staff (look as) records nothing.
    session.user = { ...tunde, visit: { id: "v1", adminName: "Sade", write: false } } as unknown as CurrentUser;
    expect(await json(tell(req("/x", "POST", { what: "seen" }), ctx({ id: plans.id })))).toEqual({ recorded: false });
    session.user = null;
    expect(await AnnouncementReceiptModel.countDocuments({})).toBe(0);
    // Owners only: Ada and Chi see it, Tunde doesn't.
    expect((await inApp(tunde)).map((m) => m.title)).toEqual(["Plans"]);
    expect((await inApp(ada)).map((m) => m.title).sort()).toEqual(["Plans", "Several"]);
  });
});

describe("the edges", () => {
  it("reads a message saved before every field existed, in the app, the list and the editor", async () => {
    const { ada } = await businesses();
    const at = new Date(Date.now() - HOUR);
    const { insertedId } = await AnnouncementModel.collection.insertOne({
      kind: "news",
      title: "Old news",
      audience: { kind: "everyone", businessIds: [] },
      slides: [{ title: "One", image: { url: "/api/public/messages/images/a" } }],
      image: { url: "/api/public/messages/images/b" },
      startsAt: at,
      endsAt: new Date(Date.now() + HOUR),
      endedAt: null,
      publishedAt: at,
      email: false,
      byName: "Sade",
      createdAt: at,
      updatedAt: at,
    });
    const shown = (await inApp(ada))[0] as unknown as Record<string, unknown>;
    expect(shown).toMatchObject({
      title: "Old news",
      body: "",
      slides: [{ image: { url: "/api/public/messages/images/a", alt: "" }, title: "One", body: "" }],
      image: { url: "/api/public/messages/images/b", alt: "" },
    });
    const detail = await messageDetail(String(insertedId));
    expect(detail.state).toBe("live");
    expect(detail.audience).toMatchObject({
      planKeys: [],
      states: [],
      people: "everyone",
      words: "Every business, everyone on the team",
    });
    expect(detail.stats).toMatchObject({ emailedTo: 0, emailsOpened: 0 });
    // A page and size that aren't numbers read as the first page of 25.
    const desk = await messagesDesk({ page: Number.NaN, size: Number.NaN });
    expect(desk).toMatchObject({ page: 1, size: 25, total: 1 });
    expect(desk.rows[0].stats).toMatchObject({ emailedTo: 0, emailsOpened: 0 });
  });

  it("names a plan that's gone by its key, and counts a business with no plan as on none", async () => {
    const { ada } = await businesses();
    await AnnouncementModel.collection.insertOne({
      kind: "notice",
      title: "Ghost plan",
      body: "Hi.",
      audience: { kind: "plans", planKeys: ["ghost"], states: [], businessIds: [], people: "everyone" },
      startsAt: new Date(),
      endsAt: null,
      endedAt: null,
      publishedAt: null,
      email: false,
      byName: "Sade",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    expect((await messagesDesk()).rows[0].audience).toBe("Businesses on ghost, everyone on the team");
    // A business with no plan: the app asks for nothing by plan; plan audiences leave it out.
    const { actor: lone } = await seatMember(actor({ role: "owner", name: "Lone", email: "lone@farm.ng" }));
    expect(await messagesFor(lone)).toEqual([]);
    expect(await audienceCount({ audience: { kind: "plans", planKeys: ["growth"] } })).toEqual({
      businesses: 2,
      people: 3,
    });
    void ada;
  });

  it("records nothing for a message that isn't there, and a race on the first receipt is harmless", async () => {
    const { ada } = await businesses();
    await expect(recordReceipt(ada, String(new Types.ObjectId()), "seen")).rejects.toMatchObject({ status: 404 });
    await expect(recordReceipt(ada, "nope", "seen")).rejects.toMatchObject({ status: 404 });
    await expect(deleteDraft("nope")).rejects.toMatchObject({ status: 404 });
    const { insertedId } = await AnnouncementModel.collection.insertOne({
      kind: "notice",
      title: "Raced",
      body: "Hi.",
      audience: { kind: "everyone", planKeys: [], states: [], businessIds: [], people: "everyone" },
      startsAt: new Date(),
      endsAt: null,
      endedAt: null,
      publishedAt: new Date(),
      email: false,
      byName: "Sade",
    });
    const id = String(insertedId);
    // Another tab made the receipt first: counted once all the same.
    const upsert = vi.spyOn(AnnouncementReceiptModel, "updateOne");
    upsert.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: 11000 }));
    expect(await recordReceipt(ada, id, "clicked")).toEqual({ recorded: true });
    upsert.mockRejectedValueOnce(Object.assign(new Error("down"), { code: 6 }));
    await expect(recordReceipt(ada, id, "seen")).rejects.toThrow("down");
    upsert.mockRestore();
    // An open the database refuses for another reason is not swallowed.
    const create = vi.spyOn(AnnouncementEmailOpenModel, "create").mockRejectedValueOnce(new Error("down"));
    await expect(recordEmailOpen(id, "a".repeat(32))).rejects.toThrow("down");
    create.mockRestore();
  });

  it("emails each address once, even when one person is in two businesses, and signs opens without a secret set", async () => {
    const { ada } = await businesses();
    await seatMember(actor({ role: "owner", name: "Ada Obi", email: "ADA@harbour.ng" }));
    await AnnouncementModel.collection.insertOne({
      kind: "notice",
      title: "Once each",
      body: "Hi.",
      audience: { kind: "everyone", planKeys: [], states: [], businessIds: [], people: "owners" },
      startsAt: new Date(Date.now() - HOUR),
      endsAt: null,
      endedAt: null,
      publishedAt: new Date(Date.now() - HOUR),
      email: true,
      emailedAt: null,
      byName: "Sade",
    });
    const before = outbox().length;
    expect(await sendDueMessageEmails("https://app.fowlex.com")).toBe(3);
    expect(
      outbox()
        .slice(before)
        .filter((m) => m.to.toLowerCase() === ada.email.toLowerCase()),
    ).toHaveLength(1);
    const secret = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    expect(openToken("x", "a@b.ng")).toMatch(/^[0-9a-f]{32}$/);
    process.env.JWT_SECRET = secret;
  });

  it("refuses slides that aren't a list, an empty slide, and an end already past", async () => {
    await signInAs("support");
    const save = (body: Record<string, unknown>) => refused(write(req("/announcements", "POST", body)));
    const everyone = { kind: "everyone" };
    expect(await save({ kind: "news", title: "T", slides: "lots", audience: everyone })).toMatchObject({
      field: "slides",
    });
    expect(await save({ kind: "news", title: "T", slides: [null], audience: everyone })).toMatchObject({
      field: "slides.0.title",
    });
    expect(
      await save({ kind: "notice", title: "T", body: "Hi.", audience: { kind: "plans", planKeys: "growth" } }),
    ).toMatchObject({
      field: "planKeys",
    });
    expect(
      await save({
        kind: "notice",
        title: "T",
        body: "Hi.",
        audience: everyone,
        startsAt: new Date(Date.now() - 3 * HOUR).toISOString(),
        endsAt: new Date(Date.now() - HOUR).toISOString(),
      }),
    ).toMatchObject({ field: "endsAt" });
    expect(
      await refused(change(req("/x", "PATCH", { kind: "notice", title: "T", body: "Hi." }), ctx({ id: "nope" }))),
    ).toMatchObject({
      status: 404,
    });
  });
});
