import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as THREAD, PATCH } from "./support/[id]/route";
import { POST as REPLY } from "./support/[id]/reply/route";
import { GET as SCREENSHOT } from "./support/[id]/screenshot/route";
import { GET as INBOX } from "./support/route";
import { DELETE as DELETE_MACRO, PATCH as CHANGE_MACRO, POST as USE_MACRO } from "./support/macros/[id]/route";
import { GET as MACROS, POST as ADD_MACRO } from "./support/macros/route";
import { GET as SLA, PATCH as SAVE_SLA } from "./settings/support/sla/route";
import { POST as WRITE_BACK } from "../help/support/[id]/route";
import { GET as UNREAD, POST as UNREAD_SEEN } from "../help/support/unread/route";
import { GET as CONTACTS, PATCH as SAVE_CONTACTS } from "./settings/support/route";
import { GET as CONTACT } from "../help/contact/route";
import { POST as SCREENSHOT_UPLOAD } from "../help/support/screenshot/route";
import { GET as MINE, POST as SEND } from "../help/support/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { mailtoHref, whatsappHref, contactHref } from "@/lib/help/contact-links";
import { appVersion, consoleOrigin, SUPPORT_PER_HOUR } from "@/lib/help/support";
import { createPlan } from "@/lib/plans/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { SubscriptionModel } from "@/models/subscription";
import { SupportRequestModel } from "@/models/support-request";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { startAtFreshWindow } from "@/test/clock";
import { setupTestDb } from "@/test/db";
import { realFile } from "@/test/files";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com", "user-agent": "Console" }),
}));
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
// Tries are counted in fixed windows: start each test at a fresh one.
beforeEach(startAtFreshWindow);
afterEach(() => vi.useRealTimers());
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  session.user = null;
  outbox().length = 0;
});
afterEach(() => vi.unstubAllEnvs());

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com`, name: "Sade Support" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

type Handler = (r: Request, c?: unknown) => Promise<Response>;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const app = (path: string, body?: unknown, ua = "Mozilla/5.0 (Linux; Android 14) Chrome/131") =>
  new Request(`https://app.fowlex.com/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "user-agent": ua },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const admin = (path: string, method = "GET", body?: unknown) =>
  new Request(`https://admin.fowlex.com/api${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** Ada, owner of Fowlex Farms on the Growth plan, signed in to the app. */
async function ada() {
  const who = actor({ name: "Ada Obi", email: "ada@farm.ng" });
  await seatActors();
  const plan = await createPlan({ name: "Growth", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
  await BusinessModel.updateOne({ _id: who.businessId }, { $set: { name: "Fowlex Farms", planId: plan.id } });
  session.user = who;
  return who;
}
const send = (body: Record<string, unknown>) => (SEND as Handler)(app("/help/support", body));
const QUESTION = {
  topic: "problem",
  message: "The feed I bought yesterday doesn't show in the store.",
  page: "/inventory",
};

describe("contacting Fowlex", () => {
  it("a message sent from the app shows in the console with the business and page it came from (the plan's check)", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc1234def");
    const who = await ada();
    const res = await send(QUESTION);
    expect(res.status).toBe(201);
    const { thread } = await res.json();
    expect(thread).toMatchObject({ number: "SUP-000001", status: "open", topicLabel: "Something isn't working" });

    session.user = null;
    await signInAs("support");
    const { rows } = await (await (INBOX as Handler)(admin("/support"))).json();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      number: "SUP-000001",
      businessId: who.businessId,
      businessName: "Fowlex Farms",
      name: "Ada Obi",
      status: "open",
      priority: "normal",
      lastFrom: "person",
      preview: QUESTION.message,
      unread: true,
      sla: { state: "ok" },
    });
    const detail = (await (await (THREAD as Handler)(admin(`/support/${thread.id}`), ctx(thread.id))).json()).request;
    expect(detail).toMatchObject({
      page: "/inventory",
      plan: "Growth",
      role: "Owner",
      email: "ada@farm.ng",
      appVersion: "abc1234",
      userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131",
      screenshot: null,
      messages: [{ from: "person", byName: "Ada Obi", text: QUESTION.message }],
    });
    // Ada has her receipt; no support email is set, so nobody else was emailed.
    expect(outbox().map((e) => [e.to, e.subject])).toEqual([["ada@farm.ng", "We got your message (SUP-000001)"]]);
  });

  it("staff reply in the console: the reply is emailed and kept, and the person reads it under Your messages", async () => {
    const who = await ada();
    const { thread } = await (await send(QUESTION)).json();
    session.user = null;
    outbox().length = 0;
    await signInAs("support");

    expect(
      (await (REPLY as Handler)(admin(`/support/${thread.id}/reply`, "POST", { text: " " }), ctx(thread.id))).status,
    ).toBe(400);
    const res = await (REPLY as Handler)(
      admin(`/support/${thread.id}/reply`, "POST", { text: "Open Inventory and tap Buy stock: it adds the bags." }),
      ctx(thread.id),
    );
    expect(res.status).toBe(200);
    const { request } = await res.json();
    expect(request).toMatchObject({ status: "waiting", assignee: "Sade Support", lastFrom: "staff" });
    expect(outbox()[0]).toMatchObject({ to: "ada@farm.ng", subject: "Fowlex answered your message (SUP-000001)" });
    expect(outbox()[0].text).toContain("Buy stock");

    // Resolved with a second reply; the first answerer stays on it.
    const second = await (
      await (REPLY as Handler)(
        admin(`/support/${thread.id}/reply`, "POST", { text: "Anything else?", resolve: true }),
        ctx(thread.id),
      )
    ).json();
    expect(second.request).toMatchObject({ status: "resolved", assignee: "Sade Support" });

    jar.clear();
    session.user = who;
    const mine = (await (await (MINE as Handler)(app("/help/support"))).json()).rows;
    expect(mine).toHaveLength(1);
    expect(mine[0].messages.map((m: { from: string; byName: string }) => [m.from, m.byName])).toEqual([
      ["person", "Ada Obi"],
      ["staff", "Sade Support"],
      ["staff", "Sade Support"],
    ]);
    const audit = await AdminAuditModel.find({ action: "support.reply" }).lean();
    expect(audit.map((a) => [a.kind, String(a.target!.businessId)])).toEqual([
      ["reply", who.businessId],
      ["reply", who.businessId],
    ]);
  });

  it("keeps a person's messages to themselves, and other businesses' out", async () => {
    await ada();
    await send(QUESTION);
    session.user = actor({ role: "staff", name: "Tunde" });
    expect((await (await (MINE as Handler)(app("/help/support"))).json()).rows).toEqual([]);
  });

  it("pages a person's messages with the total, and refuses a page that can't be", async () => {
    await ada();
    await send(QUESTION);
    await send({ ...QUESTION, topic: "question", message: "How do I add a second farm to my business?" });
    const page = await (await (MINE as Handler)(app("/help/support?page=2&size=1"))).json();
    expect(page).toMatchObject({ total: 2, page: 2, size: 1, unread: 0 });
    expect(page.rows[0].topic).toBe("problem");
    const bad = await (MINE as Handler)(app("/help/support?page=0"));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.field).toBe("page");
  });

  it("checks what's sent, and takes five an hour from one person", async () => {
    await ada();
    for (const [body, field] of [
      [{ ...QUESTION, topic: "gossip" }, "topic"],
      [{ ...QUESTION, message: "help" }, "message"],
      [{ ...QUESTION, message: "x".repeat(4001) }, "message"],
      [{ ...QUESTION, screenshot: { url: "https://evil.example/x.png" } }, "screenshot"],
    ] as const) {
      const res = await send(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.field).toBe(field);
    }
    expect(
      (await (SEND as Handler)(new Request("https://app.fowlex.com/api/help/support", { method: "POST", body: "{" })))
        .status,
    ).toBe(400);
    // A page that isn't in the app isn't kept.
    const odd = await (await send({ ...QUESTION, page: "//evil.example" })).json();
    expect(odd.thread.page).toBe("");
    for (let i = 1; i < SUPPORT_PER_HOUR; i++) expect((await send(QUESTION)).status).toBe(201);
    const refused = await send(QUESTION);
    expect(refused.status).toBe(429);
    expect((await refused.json()).error.code).toBe("too_many");
  });

  it("is open to a read-only business, and closed to customers and the signed-out", async () => {
    expect((await send(QUESTION)).status).toBe(401);
    const who = await ada();
    const plan = await createPlan({ name: "Starter", monthlyKobo: 1_000_000, yearlyKobo: 10_000_000, limits: {} });
    await SubscriptionModel.create({ businessId: who.businessId, planId: plan.id, status: "read_only" });
    expect((await send(QUESTION)).status).toBe(201);
    session.user = { ...who, role: "customer" };
    expect((await send(QUESTION)).status).toBe(403);
    expect((await (MINE as Handler)(app("/help/support"))).status).toBe(403);
  });

  it("takes a screenshot with the message, which staff see", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    await ada();
    const form = (file: File) => {
      const body = new FormData();
      body.set("file", file);
      return new Request("https://app.fowlex.com/api/help/support/screenshot", { method: "POST", body });
    };
    expect(
      (await (SCREENSHOT_UPLOAD as Handler)(form(new File(["%PDF"], "a.pdf", { type: "application/pdf" })))).status,
    ).toBe(400);
    const up = await (SCREENSHOT_UPLOAD as Handler)(form(realFile("image/png", 16, "shot.png")));
    expect(up.status).toBe(201);
    const shot = await up.json();
    const { thread } = await (await send({ ...QUESTION, screenshot: shot })).json();
    const noShot = (await (await send(QUESTION)).json()).thread;

    session.user = null;
    await signInAs("support");
    const detail = (await (await (THREAD as Handler)(admin(`/support/${thread.id}`), ctx(thread.id))).json()).request;
    expect(detail.screenshot).toEqual({ url: `/api/support/${thread.id}/screenshot`, name: "shot.png" });
    const image = await (SCREENSHOT as Handler)(admin(`/support/${thread.id}/screenshot`), ctx(thread.id));
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect((await (SCREENSHOT as Handler)(admin(`/support/${noShot.id}/screenshot`), ctx(noShot.id))).status).toBe(404);
  });
});

describe("the console's Support inbox", () => {
  it("is for support and super admins", async () => {
    await signInAs("billing");
    expect((await (INBOX as Handler)(admin("/support"))).status).toBe(403);
    jar.clear();
    await signInAs("super_admin");
    expect((await (INBOX as Handler)(admin("/support"))).status).toBe(200);
  });

  it("lists open first, filters by status, finds by words, and 404s what isn't there", async () => {
    await ada();
    const a = (await (await send(QUESTION)).json()).thread;
    const b = (
      await (await send({ ...QUESTION, topic: "billing", message: "How do I pay for a year at once?" })).json()
    ).thread;
    session.user = null;
    await signInAs("support");
    await (PATCH as Handler)(admin(`/support/${a.id}`, "PATCH", { status: "resolved" }), ctx(a.id));
    const list = async (q: string) =>
      (await (await (INBOX as Handler)(admin(`/support${q}`))).json()).rows.map((r: { id: string }) => r.id);
    expect(await list("")).toEqual([b.id]);
    expect(await list("?queue=resolved")).toEqual([a.id]);
    expect(await list("?queue=nonsense")).toEqual([b.id]);
    expect(await list("?queue=all&q=year")).toEqual([b.id]);
    expect(await list("?queue=all&q=fowlex%20farms")).toEqual([b.id, a.id]);
    expect(await list("?queue=all&q=(")).toEqual([]);
    expect((await (THREAD as Handler)(admin("/support/x"), ctx("x"))).status).toBe(404);
    const missing = String(new mongoose.Types.ObjectId());
    expect((await (THREAD as Handler)(admin(`/support/${missing}`), ctx(missing))).status).toBe(404);
  });

  it("changes status, who's on it and notes, each audited", async () => {
    const who = await ada();
    const { thread } = await (await send(QUESTION)).json();
    session.user = null;
    await signInAs("support");
    const patch = (body: unknown) => (PATCH as Handler)(admin(`/support/${thread.id}`, "PATCH", body), ctx(thread.id));
    expect((await (await patch({ assign: "me" })).json()).request).toMatchObject({ assignee: "Sade Support" });
    expect((await (await patch({ assign: null })).json()).request.assignee).toBe("");
    const noted = (await (await patch({ note: "Checked: the purchase is on farm 2.", status: "waiting" })).json())
      .request;
    expect(noted).toMatchObject({
      status: "waiting",
      notes: [{ byName: "Sade Support", text: "Checked: the purchase is on farm 2." }],
    });
    expect((await (await patch({ status: "resolved" })).json()).request.status).toBe("resolved");
    for (const body of [{}, { status: "closed" }, { assign: "you" }, { note: " " }])
      expect((await patch(body)).status).toBe(400);
    expect(
      (
        await (PATCH as Handler)(
          new Request(`https://admin.fowlex.com/api/support/${thread.id}`, { method: "PATCH", body: "{" }),
          ctx(thread.id),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await (REPLY as Handler)(
          new Request(`https://admin.fowlex.com/api/support/${thread.id}/reply`, { method: "POST", body: "{" }),
          ctx(thread.id),
        )
      ).status,
    ).toBe(400);
    const kinds = (await AdminAuditModel.find({ action: "support.reply" }).sort({ at: 1, _id: 1 }).lean()).map(
      (a) => a.kind,
    );
    expect(kinds).toEqual(["assign", "assign", "status+note", "status"]);
    // Staff's notes never reach the person.
    expect((await SupportRequestModel.findById(thread.id).lean())!.notes).toHaveLength(1);
    jar.clear();
    session.user = who;
    const [mine] = (await (await (MINE as Handler)(app("/help/support"))).json()).rows;
    expect(mine).not.toHaveProperty("notes");
    expect(JSON.stringify(mine)).not.toContain("farm 2");
  });
});

describe("support contacts", () => {
  it("are set in the console's Settings (support.reply), audited, and offered in the app", async () => {
    await signInAs("support");
    const why = { reason: "Support has its own line now" };
    const save = (body: Record<string, unknown>) =>
      (SAVE_CONTACTS as Handler)(admin("/settings/support", "PATCH", { ...why, ...body }));
    expect((await (await (CONTACTS as Handler)(admin("/settings/support"))).json()).contacts).toEqual({
      whatsapp: "",
      email: "",
    });
    for (const [body, field] of [
      [{ reason: "x" }, "reason"],
      [{ whatsapp: "call me" }, "whatsapp"],
      [{ whatsapp: "+234 1" }, "whatsapp"],
      [{ email: "support@" }, "email"],
    ] as const) {
      const res = await save(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.field).toBe(field);
    }
    const res = await save({ whatsapp: "+234 (801) 234-5678", email: " Support@Fowlex.com " });
    expect((await res.json()).contacts).toEqual({ whatsapp: "2348012345678", email: "support@fowlex.com" });
    // A body that isn't JSON has no reason: refused.
    expect(
      (
        await (SAVE_CONTACTS as Handler)(
          new Request("https://admin.fowlex.com/api/settings/support", { method: "PATCH", body: "{" }),
        )
      ).status,
    ).toBe(400);
    expect(await AdminAuditModel.countDocuments({ action: "support.reply", kind: "contacts" })).toBe(1);
    expect((await AdminAuditModel.findOne({ kind: "contacts" }).lean())!.reason).toBe("Support has its own line now");
    await save({ whatsapp: "+234 801 234 5678", email: "support@fowlex.com" });
    jar.clear();
    await signInAs("billing");
    expect((await save({})).status).toBe(403);

    // The app offers them, and a message now reaches the support inbox's email too.
    jar.clear();
    const who = await ada();
    expect((await (await (CONTACT as Handler)(app("/help/contact"))).json()).contacts).toEqual({
      whatsapp: "2348012345678",
      email: "support@fowlex.com",
    });
    outbox().length = 0;
    const { thread } = await (await send(QUESTION)).json();
    const inbox = outbox().find((e) => e.to === "support@fowlex.com")!;
    expect(inbox.subject).toBe(`${thread.number}: Something isn't working from Fowlex Farms`);
    expect(inbox.text).toContain(`${consoleOrigin()}/support/${thread.id}`);
    expect(inbox.text).toContain("/inventory");
    expect(who.businessId).toBeTruthy();
  });

  it("make links that name the business", () => {
    expect(whatsappHref("+234 801", "Fowlex Farms")).toBe(
      "https://wa.me/234801?text=Hello%20Fowlex%2C%20I'm%20writing%20from%20Fowlex%20Farms%20about%20the%20app.",
    );
    expect(whatsappHref("234", "")).toContain("my%20business");
    expect(mailtoHref("support@fowlex.com", "Fowlex Farms")).toBe(
      "mailto:support@fowlex.com?subject=Help%20with%20Fowlex%20(Fowlex%20Farms)",
    );
    expect(mailtoHref("s@f.com", "")).toContain("my%20business");
    expect(contactHref("/inventory")).toBe("/help/contact?from=%2Finventory");
    expect(contactHref("/help/contact?from=x")).toBe("/help/contact");
    expect(contactHref(null)).toBe("/help/contact");
  });

  it("know the console's address and the app's version", () => {
    vi.stubEnv("APP_URL", "https://app.fowlex.com");
    vi.stubEnv("ADMIN_URL", "");
    expect(consoleOrigin()).toBe("https://admin.fowlex.com");
    vi.stubEnv("ADMIN_URL", "https://console.example.com");
    expect(consoleOrigin()).toBe("https://console.example.com");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    expect(appVersion()).toBe("");
  });
});

describe("the inbox's saved replies, reply targets, and the person writing back", () => {
  it("manages saved replies and reply targets for the support team only, and lets the person write back and read replies", async () => {
    const who = await ada();
    const { thread } = await (await send(QUESTION)).json();

    // The person: nothing new yet; writes back; reads.
    expect(await (await (UNREAD as Handler)(app("/help/support/unread"))).json()).toEqual({ unread: 0 });
    const again = await (WRITE_BACK as Handler)(
      app(`/help/support/${thread.id}`, { message: "It still doesn't show on farm 1." }),
      ctx(thread.id),
    );
    expect(again.status).toBe(200);
    expect((await again.json()).thread.messages).toHaveLength(2);
    const seen = await (UNREAD_SEEN as Handler)(
      new Request("https://app.fowlex.com/api/help/support/unread", { method: "POST" }),
    );
    expect(seen.status).toBe(200);

    session.user = null;
    await signInAs("treasury");
    expect((await (MACROS as Handler)(admin("/support/macros"))).status).toBe(403);
    expect((await (SLA as Handler)(admin("/settings/support/sla"))).status).toBe(403);
    jar.clear();
    await signInAs("support");
    const made = await (ADD_MACRO as Handler)(
      admin("/support/macros", "POST", { title: "Hello", body: "Hi {{name}}" }),
    );
    expect(made.status).toBe(201);
    const { macro } = await made.json();
    expect(await (await (MACROS as Handler)(admin("/support/macros?q=hel&size=10"))).json()).toMatchObject({
      total: 1,
      page: 1,
      size: 10,
      rows: [{ title: "Hello" }],
    });
    expect((await (MACROS as Handler)(admin("/support/macros?page=0"))).status).toBe(400);
    const used = await (USE_MACRO as Handler)(
      admin(`/support/macros/${macro.id}`, "POST", { ticketId: thread.id }),
      ctx(macro.id),
    );
    expect(await used.json()).toEqual({ text: "Hi Ada" });
    const changed = await (CHANGE_MACRO as Handler)(
      admin(`/support/macros/${macro.id}`, "PATCH", { title: "Hello", body: "Hello {{name}}" }),
      ctx(macro.id),
    );
    expect(changed.status).toBe(200);
    expect(
      (await (DELETE_MACRO as Handler)(admin(`/support/macros/${macro.id}`, "DELETE"), ctx(macro.id))).status,
    ).toBe(204);
    expect((await (await (SLA as Handler)(admin("/settings/support/sla"))).json()).targets).toMatchObject({
      urgent: 1,
    });
    const saved = await (SAVE_SLA as Handler)(
      admin("/settings/support/sla", "PATCH", {
        urgent: 2,
        high: 4,
        normal: 8,
        low: 24,
        reason: "Smaller team this month",
      }),
    );
    expect((await saved.json()).targets).toMatchObject({ urgent: 2 });

    // Staff reply: the person has one new reply.
    await (REPLY as Handler)(
      admin(`/support/${thread.id}/reply`, "POST", { text: "Fixed: it's in the store now." }),
      ctx(thread.id),
    );
    session.user = who;
    expect(await (await (UNREAD as Handler)(app("/help/support/unread"))).json()).toEqual({ unread: 1 });
  });
});
