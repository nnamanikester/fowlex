import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { SLA_DEFAULTS, slaOf, slaWords } from "./sla";
import { markRepliesSeen, myThreads, replyAsPerson, sendSupportRequest, unreadReplies } from "./support";
import { replyToSupport, updateSupport } from "./support-admin";
import {
  createMacro,
  daysSince,
  deleteMacro,
  listMacros,
  saveSlaTargets,
  slaTargets,
  supportDesk,
  supportTicket,
  updateMacro,
  useMacro,
} from "./support-desk";
import { type AdminUser, setAdmin, withAdminContext } from "@/lib/admin/context";
import { supportDeskMigration } from "@/lib/migrations/2026-12-29-support-desk";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { SupportMacroModel } from "@/models/support-macro";
import { SupportRequestModel } from "@/models/support-request";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const HOUR = 3_600_000;
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

/** Two of the support team (Sade and Tunde) and someone from finance, who doesn't answer support. */
async function team() {
  const sade = await makePlatformUser({ role: "support", email: "sade@fowlex.com", name: "Sade" });
  const tunde = await makePlatformUser({ role: "support", email: "tunde@fowlex.com", name: "Tunde" });
  const fola = await makePlatformUser({ role: "treasury", email: "fola@fowlex.com", name: "Fola" });
  const as = (u: { id: string; name: string; email: string; role: string }) =>
    ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
    }) as AdminUser;
  return { sade: as(sade), tunde: as(tunde), fola: as(fola) };
}
const asAdmin = <T>(admin: AdminUser, fn: () => Promise<T>) =>
  withAdminContext({ ip: null, userAgent: null }, () =>
    asPlatform(async () => {
      setAdmin(admin);
      return fn();
    }),
  );

/** Ada, an owner, who writes to Fowlex from the app. */
async function ada() {
  const who = actor({ name: "Ada Obi", email: "ada@farm.ng" });
  await seatActors();
  await seatMember(who);
  await BusinessModel.updateOne({ _id: who.businessId }, { $set: { name: "Fowlex Farms" } });
  return who;
}
const ask = (who: ReturnType<typeof actor>, message: string, topic = "problem") =>
  sendSupportRequest(who, { topic, message, page: "/inventory" }, { userAgent: "Phone" });

describe("reply targets", () => {
  it("counts down from when it became Fowlex's turn, by priority, and says it in words", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const at = (h: number) => new Date(now.getTime() - h * HOUR).toISOString();
    expect(slaOf({ priority: "normal", awaitingSince: at(1), status: "open" }, SLA_DEFAULTS, now)).toMatchObject({
      minutesLeft: 420,
      state: "ok",
      dueAt: "2026-12-20T19:00:00.000Z",
    });
    expect(slaOf({ priority: "normal", awaitingSince: at(7), status: "open" }, SLA_DEFAULTS, now)?.state).toBe("soon");
    const late = slaOf({ priority: "urgent", awaitingSince: at(2), status: "open" }, SLA_DEFAULTS, now)!;
    expect(late).toMatchObject({ state: "breached", minutesLeft: -60 });
    expect(slaWords(late)).toBe("Late by 1h 0m");
    expect(slaWords({ ...late, minutesLeft: 45 })).toBe("Due in 45m");
    expect(slaWords({ ...late, minutesLeft: 3000 })).toBe("Due in 2d 2h");
    // Not Fowlex's turn: no timer.
    expect(slaOf({ priority: "high", awaitingSince: null, status: "open" }, SLA_DEFAULTS, now)).toBeNull();
    expect(slaOf({ priority: "high", awaitingSince: at(1), status: "waiting" }, SLA_DEFAULTS, now)).toBeNull();
    expect(daysSince(at(50), now)).toBe(2);
  });

  it("are the console's to set, each with a reason, higher priorities no slower", async () => {
    const { sade } = await team();
    expect(await asAdmin(sade, () => slaTargets())).toEqual(SLA_DEFAULTS);
    const good = { urgent: 0.5, high: 2, normal: 6, low: 48 };
    expect(await refusal(asAdmin(sade, () => saveSlaTargets({ ...good, reason: "x" })))).toMatchObject({
      code: "reason_required",
    });
    expect(
      await refusal(asAdmin(sade, () => saveSlaTargets({ ...good, normal: "six", reason: "Faster for farms" }))),
    ).toMatchObject({ field: "normal" });
    expect(
      await refusal(asAdmin(sade, () => saveSlaTargets({ ...good, urgent: 10, reason: "Faster for farms" }))),
    ).toMatchObject({ field: "urgent" });
    expect(await asAdmin(sade, () => saveSlaTargets({ ...good, urgent: 0.6, reason: "Faster for farms" }))).toEqual({
      ...good,
      urgent: 0.5,
    });
    expect(await asAdmin(sade, () => slaTargets())).toMatchObject({ normal: 6 });
    const [audit] = await AdminAuditModel.find({ action: "support.reply", kind: "sla" }).lean();
    expect(audit).toMatchObject({ reason: "Faster for farms", before: SLA_DEFAULTS });
  });
});

describe("the Support inbox", () => {
  it("puts each message in its queues with counts, due first, unread until read, and pages", async () => {
    const { sade, tunde } = await team();
    const who = await ada();
    const first = await ask(who, "The feed I bought yesterday doesn't show in the store.");
    const second = await ask(who, "How do I pay for a whole year at once, please?", "billing");
    const third = await ask(who, "Eggs from house 2 are missing in today's log.");
    // The first is urgent and older; the second Tunde's; the third answered by Sade.
    await SupportRequestModel.updateOne(
      { _id: first.id },
      { $set: { awaitingSince: new Date(Date.now() - 2 * HOUR) } },
    ).setOptions({ allBusinesses: true });
    await asAdmin(sade, () => updateSupport(first.id, { priority: "urgent", tags: ["Paystack", "bug", "bug"] }));
    await asAdmin(sade, () => updateSupport(second.id, { assign: tunde.id }));
    await asAdmin(sade, () => replyToSupport(third.id, { text: "We've found it: it's fixed now." }));

    const desk = await asAdmin(sade, () => supportDesk());
    // Answering it put the third on Sade.
    expect(desk.counts).toEqual({ unassigned: 1, mine: 1, open: 2, waiting: 1, resolved: 0, all: 3 });
    // Open, due first: the urgent one is late, so it leads.
    expect(desk.rows.map((r) => r.id)).toEqual([first.id, second.id]);
    expect(desk.rows[0]).toMatchObject({
      priority: "urgent",
      tags: ["paystack", "bug"],
      sla: { state: "breached" },
      unread: true,
      lastFrom: "person",
    });
    expect(desk.strip).toMatchObject({ open: 2, late: 1, unassigned: 1, resolvedToday: 0 });
    expect(desk.tags).toEqual(["bug", "paystack"]);
    expect(desk.targets).toEqual(SLA_DEFAULTS);

    const mine = await asAdmin(tunde, () => supportDesk({ queue: "mine" }));
    expect(mine.rows.map((r) => r.id)).toEqual([second.id]);
    expect((await asAdmin(sade, () => supportDesk({ queue: "mine" }))).rows.map((r) => r.id)).toEqual([third.id]);
    expect((await asAdmin(sade, () => supportDesk({ queue: "waiting" }))).rows.map((r) => r.id)).toEqual([third.id]);
    expect((await asAdmin(sade, () => supportDesk({ queue: "unassigned" }))).rows.map((r) => r.id)).toEqual([first.id]);
    expect((await asAdmin(sade, () => supportDesk({ queue: "all", tag: "PAYSTACK" }))).total).toBe(1);
    expect((await asAdmin(sade, () => supportDesk({ queue: "all", priority: "urgent" }))).total).toBe(1);
    expect((await asAdmin(sade, () => supportDesk({ queue: "all", q: "whole year" }))).total).toBe(1);
    expect((await asAdmin(sade, () => supportDesk({ queue: "all", q: "(" }))).total).toBe(0);
    expect(await asAdmin(sade, () => supportDesk({ queue: "nope", page: 2, size: 1 }))).toMatchObject({
      page: 2,
      size: 5,
      rows: [],
    });
    expect((await asAdmin(sade, () => supportDesk({ queue: "all", size: 5, page: 1 }))).rows).toHaveLength(3);

    // Read by Sade: not unread for her, still unread for Tunde; the person writing again makes it unread.
    await asAdmin(sade, () => supportTicket(first.id));
    await asAdmin(sade, () => supportTicket(first.id));
    expect((await asAdmin(sade, () => supportDesk())).rows[0].unread).toBe(false);
    expect((await asAdmin(tunde, () => supportDesk())).rows[0].unread).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await replyAsPerson(who, first.id, { message: "Any news on this one, please?" });
    expect((await asAdmin(sade, () => supportDesk())).rows[0].unread).toBe(true);

    // Resolved today counts.
    await asAdmin(sade, () => updateSupport(second.id, { status: "resolved" }));
    expect((await asAdmin(sade, () => supportDesk())).strip.resolvedToday).toBe(1);
  });

  it("opens one with the conversation and notes on one timeline, the business beside it, and the team", async () => {
    const { sade, tunde } = await team();
    const who = await ada();
    const other = await ask(who, "An older question about the reports page.");
    const t = await ask(who, "The feed I bought yesterday doesn't show in the store.");
    await asAdmin(sade, () => updateSupport(t.id, { note: "Checked: it's on farm 2." }));
    await asAdmin(sade, () => replyToSupport(t.id, { text: "Found it: it was on farm 2. Fixed." }));
    const ticket = await asAdmin(tunde, () => supportTicket(t.id));
    expect(ticket.events.map((e) => [e.kind, e.text])).toEqual([
      ["message", "The feed I bought yesterday doesn't show in the store."],
      ["note", "Checked: it's on farm 2."],
      ["message", "Found it: it was on farm 2. Fixed."],
    ]);
    expect(ticket).toMatchObject({ status: "waiting", priority: "normal", sla: null, assignee: "Sade" });
    expect(ticket.firstResponseAt).not.toBeNull();
    expect(ticket.context).toMatchObject({
      business: { id: who.businessId, name: "Fowlex Farms" },
      owner: { name: "Ada Obi" },
      subscription: null,
      others: [{ id: other.id, status: "open" }],
    });
    expect(ticket.team.map((m) => [m.name, m.isYou])).toEqual([
      ["Sade", false],
      ["Tunde", true],
    ]);
    // A second reply keeps the first answer's time.
    const firstAnswer = ticket.firstResponseAt;
    await asAdmin(tunde, () => replyToSupport(t.id, { text: "And it's in the store now too.", resolve: true }));
    expect((await asAdmin(tunde, () => supportTicket(t.id))).firstResponseAt).toBe(firstAnswer);
  });

  it("assigns to anyone on the support team, sets priority and tags, and restarts the timer when reopened", async () => {
    const { sade, tunde, fola } = await team();
    const who = await ada();
    const t = await ask(who, "The feed I bought yesterday doesn't show in the store.");
    await asAdmin(sade, () => updateSupport(t.id, { assign: tunde.id }));
    expect((await asAdmin(sade, () => supportTicket(t.id))).assignee).toBe("Tunde");
    for (const [body, field] of [
      [{ assign: fola.id }, "assign"],
      [{ assign: String(new Types.ObjectId()) }, "assign"],
      [{ assign: 5 }, "assign"],
      [{ priority: "asap" }, "priority"],
      [{ tags: "bug" }, "tags"],
      [{ tags: ["no spaces?!"] }, "tags"],
      [{ tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }, "tags"],
    ] as const)
      expect(await refusal(asAdmin(sade, () => updateSupport(t.id, body)))).toMatchObject({ code: "invalid", field });
    await asAdmin(sade, () => updateSupport(t.id, { tags: ["Bank Transfer", 7] }));
    expect((await asAdmin(sade, () => supportTicket(t.id))).tags).toEqual(["bank-transfer"]);
    const audit = await AdminAuditModel.findOne({ kind: "tags" }).lean();
    expect(audit).toMatchObject({ before: { tags: [] } });

    // Answered, then reopened by staff: Fowlex's turn from now.
    await asAdmin(sade, () => replyToSupport(t.id, { text: "Fixed: it's in the store now." }));
    expect((await asAdmin(sade, () => supportTicket(t.id))).sla).toBeNull();
    await asAdmin(sade, () => updateSupport(t.id, { status: "open" }));
    expect((await asAdmin(sade, () => supportTicket(t.id))).sla).toMatchObject({ state: "ok" });
    await asAdmin(sade, () => updateSupport(t.id, { status: "open", priority: "low" }));
    expect((await asAdmin(sade, () => supportTicket(t.id))).sla).toMatchObject({ state: "ok" });
  });
});

describe("the person's side", () => {
  it("writes again in the app (reopening it), and sees Fowlex's new replies as unread until read", async () => {
    const { sade } = await team();
    const who = await ada();
    const t = await ask(who, "The feed I bought yesterday doesn't show in the store.");
    expect(await unreadReplies(who)).toBe(0);
    await asAdmin(sade, () => replyToSupport(t.id, { text: "Fixed: it's in the store now.", resolve: true }));
    expect(await unreadReplies(who)).toBe(1);
    expect((await myThreads(who)).rows[0]).toMatchObject({ status: "resolved", unread: 1 });
    expect(await myThreads(who)).toMatchObject({ total: 1, page: 1, size: 20, unread: 1 });
    await markRepliesSeen(who, new Date(Date.now() + 1000));
    expect(await unreadReplies(who)).toBe(0);

    expect(await refusal(replyAsPerson(who, t.id, { message: "short" }))).toMatchObject({ field: "message" });
    expect(await refusal(replyAsPerson(who, t.id, { message: "x".repeat(4001) }))).toMatchObject({ field: "message" });
    expect(await refusal(replyAsPerson(who, "nope", { message: "Still not showing, sorry." }))).toMatchObject({
      status: 404,
    });
    const again = await replyAsPerson(who, t.id, { message: "Still not showing on farm 1, sorry." });
    expect(again).toMatchObject({ status: "open", unread: 0 });
    expect(again.messages.at(-1)).toMatchObject({ from: "person", text: "Still not showing on farm 1, sorry." });
    expect((await asAdmin(sade, () => supportTicket(t.id))).sla).toMatchObject({ state: "ok" });

    // Customers have the portal, not Fowlex's support.
    const customer = actor({ businessId: who.businessId, role: "customer" });
    expect(await unreadReplies(customer)).toBe(0);
    expect(await refusal(markRepliesSeen(customer))).toMatchObject({ status: 403 });
  });

  it("pages their conversations, the one written in last first", async () => {
    const who = await ada();
    const first = await ask(who, "The feed I bought yesterday doesn't show in the store.");
    await ask(who, "How do I add a second farm to my business?", "question");
    await ask(who, "Where do I see what each house laid this week?", "question");
    await replyAsPerson(who, first.id, { message: "Any news on the feed, please?" });
    const page = await myThreads(who, { page: 1, size: 2 });
    expect(page).toMatchObject({ total: 3, page: 1, size: 2, unread: 0 });
    expect(page.rows.map((t) => t.id)[0]).toBe(first.id);
    expect((await myThreads(who, { page: 2, size: 2 })).rows).toHaveLength(1);
  });

  it("opens the first page of 10,000 conversations in under a second", async () => {
    const who = await ada();
    const base = Date.now() - 10_000 * 60_000;
    await SupportRequestModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(who.businessId),
        accountId: new Types.ObjectId(who.accountId),
        userId: new Types.ObjectId(who.id),
        number: `SUP-${String(i + 1).padStart(6, "0")}`,
        topic: "question",
        page: "/inventory",
        status: i % 3 ? "open" : "resolved",
        messages: [{ _id: new Types.ObjectId(), from: "person", byName: "Ada", text: `Question ${i}`, at: new Date() }],
        notes: [],
        lastMessageAt: new Date(base + i * 60_000),
        firstResponseAt: null,
        personSeenAt: null,
        createdAt: new Date(base + i * 60_000),
        deletedAt: null,
      })),
    );
    await SupportRequestModel.syncIndexes();
    const started = performance.now();
    const page = await myThreads(who);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 20 });
    expect(page.rows[0].messages[0].text).toBe("Question 9999");
  }, 60_000);
});

describe("saved replies", () => {
  it("are the team's to add, change and remove, each audited, and fill in the blanks when used", async () => {
    const { sade, tunde } = await team();
    const who = await ada();
    const t = await ask(who, "How do I pay for a whole year at once, please?", "billing");
    expect(await refusal(asAdmin(sade, () => createMacro({ title: "", body: "Hi" })))).toMatchObject({
      field: "title",
    });
    expect(await refusal(asAdmin(sade, () => createMacro({ title: "Yearly", body: " " })))).toMatchObject({
      field: "body",
    });
    const m = await asAdmin(sade, () =>
      createMacro({
        title: "Paying yearly",
        body: "Hi {{name}}, {{business}} can pay yearly from Billing. {{agent}}, {{number}} {{other}}",
      }),
    );
    expect(await refusal(asAdmin(sade, () => createMacro({ title: "Paying yearly", body: "Again" })))).toMatchObject({
      status: 409,
      code: "taken",
    });
    const other = await asAdmin(sade, () => createMacro({ title: "Feed missing", body: "Check the farm." }));
    expect(await asAdmin(tunde, () => useMacro(m.id, t.id))).toEqual({
      text: `Hi Ada, Fowlex Farms can pay yearly from Billing. Tunde, ${t.number} {{other}}`,
    });
    // The most used first.
    expect((await asAdmin(sade, () => listMacros())).rows.map((x) => [x.title, x.uses])).toEqual([
      ["Paying yearly", 1],
      ["Feed missing", 0],
    ]);
    const changed = await asAdmin(tunde, () =>
      updateMacro(other.id, { title: "Feed not in the store", body: "Check which farm." }),
    );
    expect(changed).toMatchObject({ title: "Feed not in the store", updatedByName: "Tunde" });
    expect(
      await refusal(asAdmin(tunde, () => updateMacro(other.id, { title: "Paying yearly", body: "Clash" }))),
    ).toMatchObject({ code: "taken" });
    expect(await refusal(asAdmin(tunde, () => updateMacro("nope", { title: "A", body: "B" })))).toMatchObject({
      status: 404,
    });
    await asAdmin(tunde, () => deleteMacro(other.id));
    expect((await asAdmin(sade, () => listMacros())).rows.map((x) => x.title)).toEqual(["Paying yearly"]);
    const kinds = (await AdminAuditModel.find({ action: "support.reply", kind: /^macro/ }).lean()).map((a) => a.kind);
    expect(kinds.sort()).toEqual(["macro_create", "macro_create", "macro_delete", "macro_update"]);
  });
});

describe("saved replies, paged", () => {
  it("pages the most used first and finds them by title", async () => {
    const { sade } = await team();
    await SupportMacroModel.insertMany([
      { title: "Paying yearly", body: "x", uses: 5 },
      { title: "Feed missing", body: "x", uses: 9 },
      { title: "Adding a farm", body: "x", uses: 5 },
    ]);
    const first = await asAdmin(sade, () => listMacros({ size: 2 }));
    expect(first).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(first.rows.map((m) => m.title)).toEqual(["Feed missing", "Adding a farm"]);
    expect((await asAdmin(sade, () => listMacros({ page: 2, size: 2 }))).rows.map((m) => m.title)).toEqual([
      "Paying yearly",
    ]);
    expect((await asAdmin(sade, () => listMacros({ q: "YEAR" }))).rows.map((m) => m.title)).toEqual(["Paying yearly"]);
    expect((await asAdmin(sade, () => listMacros({ q: "[" }))).total).toBe(0);
  });

  it("opens the first page of 10,000 in under a second", async () => {
    const { sade } = await team();
    await SupportMacroModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({ title: `Reply ${i}`, body: "Hi {{name}}", uses: i % 97 })),
    );
    await SupportMacroModel.syncIndexes();
    const started = performance.now();
    const page = await asAdmin(sade, () => listMacros());
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});

describe("older messages and the edges", () => {
  it("reads a message from before the inbox (no priority, tags, timer or note ids) and works without a staff member", async () => {
    const { sade } = await team();
    const who = await ada();
    const at = new Date(Date.now() - 3 * HOUR);
    const [legacy] = Object.values(
      (
        await SupportRequestModel.collection.insertMany([
          {
            businessId: new Types.ObjectId(who.businessId),
            number: "SUP-OLD",
            accountId: new Types.ObjectId(),
            userId: new Types.ObjectId(),
            name: "",
            email: "old@farm.ng",
            role: "owner",
            businessName: "Fowlex Farms",
            plan: { key: "", name: "" },
            page: "",
            topic: "retired-topic",
            appVersion: "",
            userAgent: "",
            status: "open",
            assignee: null,
            messages: [{ _id: new Types.ObjectId(), from: "person", byName: "", text: "Old question", at }],
            notes: [{ byName: "Sade", text: "An old note without an id", at }],
            lastMessageAt: at,
            createdAt: at,
            deletedAt: null,
          },
        ])
      ).insertedIds,
    ).map(String);

    // Outside any staff member: no "mine", nothing marked read; still listed, timer-less, last.
    const desk = await asPlatform(() => supportDesk({ queue: "mine", size: Number.NaN }));
    expect(desk).toMatchObject({ size: 50, total: 0 });
    const open = await asPlatform(() => supportDesk({ queue: "open" }));
    expect(open.rows.find((r) => r.id === legacy)).toMatchObject({
      priority: "normal",
      tags: [],
      topic: "retired-topic",
      sla: null,
      unread: true,
    });
    const ticket = await asPlatform(() => supportTicket(legacy));
    expect(ticket.events.find((e) => e.kind === "note")).toMatchObject({ id: "note-0" });
    expect(ticket.context.others).toEqual([]);
    expect((await SupportRequestModel.collection.findOne({ number: "SUP-OLD" }))!.seenBy).toBeUndefined();

    // Its other messages, from a retired topic, read as written; saved replies used outside a staff
    // member sign as Fowlex and greet "there" when the name is missing.
    const fresh = await ask(who, "A newer question about the reports page.");
    expect((await asAdmin(sade, () => supportTicket(fresh.id))).context.others[0]).toMatchObject({
      topic: "retired-topic",
    });
    const m = await asAdmin(sade, () => createMacro({ title: "Hello", body: "Hi {{name}}, {{agent}} here." }));
    expect(await asPlatform(() => useMacro(m.id, legacy))).toEqual({ text: "Hi there, Fowlex here." });
    // Changing them takes a staff member: nobody signed in is refused.
    expect(await refusal(asPlatform(() => createMacro({ title: "No author", body: "Hi" })))).toMatchObject({
      status: 401,
    });
    expect(await refusal(asAdmin(sade, () => createMacro({ title: 5, body: "Hi" })))).toMatchObject({
      field: "title",
    });
    expect(await refusal(asAdmin(sade, () => saveSlaTargets({ ...SLA_DEFAULTS, reason: 5 })))).toMatchObject({
      code: "reason_required",
    });
  });
});

describe("the support desk migration", () => {
  it("gives older messages their fields, the timer where it's Fowlex's turn, once", async () => {
    const who = await ada();
    const at = new Date("2026-12-01T10:00:00Z");
    const base = {
      businessId: new Types.ObjectId(who.businessId),
      accountId: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      topic: "problem",
      notes: [],
      lastMessageAt: at,
      createdAt: at,
      deletedAt: null,
    };
    await SupportRequestModel.collection.insertMany([
      { ...base, number: "SUP-1", status: "open", messages: [{ from: "person", text: "Help", at }] },
      {
        ...base,
        number: "SUP-2",
        status: "waiting",
        messages: [
          { from: "person", text: "Help", at },
          { from: "staff", text: "Done", at: new Date(at.getTime() + HOUR) },
        ],
      },
      { ...base, number: "SUP-3", status: "open", priority: "high", messages: [{ from: "person", text: "Hi", at }] },
    ]);
    const log = () => undefined;
    expect(await supportDeskMigration.up({ dryRun: true, log })).toEqual({ updated: 2 });
    expect(await supportDeskMigration.up({ dryRun: false, log })).toEqual({ updated: 2 });
    const rows = await SupportRequestModel.collection.find({}).sort({ number: 1 }).toArray();
    expect(rows.map((r) => [r.number, r.priority, r.awaitingSince, r.firstResponseAt])).toEqual([
      ["SUP-1", "normal", at, null],
      ["SUP-2", "normal", null, new Date(at.getTime() + HOUR)],
      ["SUP-3", "high", undefined, undefined],
    ]);
    expect(await supportDeskMigration.up({ dryRun: false, log })).toEqual({ updated: 0 });
  });
});
