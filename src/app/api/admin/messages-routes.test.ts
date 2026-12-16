import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH as endOne } from "./announcements/[id]/route";
import { GET as list, POST as write } from "./announcements/route";
import { POST as dismiss } from "../announcements/[id]/dismiss/route";
import { GET as notices } from "../announcements/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { AnnouncementDismissalModel } from "@/models/announcement";
import { BusinessModel } from "@/models/business";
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

const req = (url: string, method = "GET", body?: unknown) =>
  new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const staff = (method = "GET", body?: unknown) => req("https://admin.fowlex.com/api/announcements", method, body);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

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

/** Two businesses on Growth (one owner each, one with a manager too), one on Starter. */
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
  return { ada, tunde, chi, bola };
}

const asApp = async (user: CurrentUser) => {
  session.user = user;
  return (await (await notices()).json()).notices as {
    id: string;
    title: string;
  }[];
};

describe("messages to businesses (plan step 7.8)", () => {
  it("an announcement to Growth businesses shows only to them, once, until dismissed", async () => {
    const { ada, tunde, chi, bola } = await businesses();
    await signInAs("support");
    const res = await write(
      staff("POST", {
        kind: "news",
        title: "Payroll is here",
        body: "Pay your staff from Fowlex.\n\nOpen People to start.",
        audience: { kind: "plan", planKey: "growth" },
        emailOwners: true,
      }),
    );
    expect(res.status).toBe(201);
    const { announcement } = await res.json();
    expect(announcement).toMatchObject({
      audience: { kind: "plan", planKey: "growth", label: "Businesses on Growth" },
      state: "showing",
      emailedTo: 2,
      byName: "Sade Admin",
    });

    // Growth's people see it once; Starter's don't.
    expect((await asApp(ada)).map((n) => n.title)).toEqual(["Payroll is here"]);
    expect((await asApp(tunde)).map((n) => n.title)).toEqual(["Payroll is here"]);
    expect(await asApp(chi)).toHaveLength(1);
    expect(await asApp(bola)).toEqual([]);

    // Ada puts it away: gone for her, still there for Tunde. Again changes nothing.
    session.user = ada;
    const away = await dismiss(req("https://app.fowlex.com/api/announcements/x/dismiss", "POST"), ctx(announcement.id));
    expect(await away.json()).toEqual({ dismissed: true });
    await dismiss(req("https://app.fowlex.com/api/announcements/x/dismiss", "POST"), ctx(announcement.id));
    expect(await asApp(ada)).toEqual([]);
    expect(await asApp(tunde)).toHaveLength(1);
    expect(await AnnouncementDismissalModel.countDocuments({})).toBe(1);

    // Emailed to the two Growth owners, once, from Fowlex, with the way in.
    expect(
      outbox()
        .map((e) => e.to)
        .sort(),
    ).toEqual(["ada@harbour.ng", "chi@sunrise.ng"]);
    expect(outbox()[0]).toMatchObject({ subject: "New in Fowlex: Payroll is here" });
    expect(outbox()[0].text).toContain("Open People to start.");
    expect(outbox()[0].text).toContain("https://app.fowlex.com");

    const { announcements, plans } = await (await list()).json();
    expect(announcements[0]).toMatchObject({ dismissals: 1, emailedTo: 2 });
    expect(plans).toEqual([
      { key: "growth", name: "Growth" },
      { key: "starter", name: "Starter" },
    ]);
    expect(await AdminAuditModel.countDocuments({ action: "messages.send", kind: "create" })).toBe(1);
  });

  it("reaches everyone, or one business, from when it starts until it ends or is taken down", async () => {
    const { ada, chi, bola } = await businesses();
    await signInAs("super_admin");
    const soon = new Date(Date.now() + 86_400_000).toISOString();
    const everyone = (
      await (
        await write(
          staff("POST", {
            kind: "notice",
            title: "Paystack is slow",
            body: "Payments may take an hour.",
            audience: { kind: "everyone" },
          }),
        )
      ).json()
    ).announcement;
    const harbour = (
      await (
        await write(
          staff("POST", {
            kind: "notice",
            title: "Your farm",
            body: "Just for you.",
            audience: { kind: "business", businessId: ada.businessId },
          }),
        )
      ).json()
    ).announcement;
    const later = (
      await (
        await write(
          staff("POST", {
            kind: "news",
            title: "Tomorrow",
            body: "Coming.",
            audience: { kind: "everyone" },
            startsAt: soon,
          }),
        )
      ).json()
    ).announcement;
    expect(harbour.audience.label).toBe("Harbour Birds");
    expect(later.state).toBe("scheduled");
    // Nothing emailed unless asked.
    expect(outbox()).toEqual([]);

    expect((await asApp(ada)).map((n) => n.title)).toEqual(["Your farm", "Paystack is slow"]);
    expect((await asApp(chi)).map((n) => n.title)).toEqual(["Paystack is slow"]);
    expect((await asApp(bola)).map((n) => n.title)).toEqual(["Paystack is slow"]);

    // Taken down: gone for everyone, and taking it down again changes nothing.
    const ended = await endOne(staff("PATCH"), ctx(everyone.id));
    expect((await ended.json()).announcement.state).toBe("ended");
    await endOne(staff("PATCH"), ctx(everyone.id));
    expect(await AdminAuditModel.countDocuments({ action: "messages.send", kind: "end" })).toBe(1);
    expect((await asApp(ada)).map((n) => n.title)).toEqual(["Your farm"]);
    expect(await asApp(bola)).toEqual([]);
    expect((await endOne(staff("PATCH"), ctx("nope"))).status).toBe(404);

    // A business since gone is named plainly; an end that passed shows as ended.
    const short = (
      await (
        await write(
          staff("POST", {
            kind: "news",
            title: "Short",
            body: "Brief.",
            audience: { kind: "everyone" },
            startsAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
            endsAt: new Date(Date.now() - 86_400_000).toISOString(),
          }),
        )
      ).json()
    ).announcement;
    expect(short.state).toBe("ended");
    await BusinessModel.deleteOne({ _id: ada.businessId }).setOptions(ALL_BUSINESSES);
    const after = (await (await list()).json()).announcements;
    expect(after.find((a: { id: string }) => a.id === harbour.id).audience.label).toBe("A business no longer here");
  });

  it("checks what's written", async () => {
    const { ada } = await businesses();
    await signInAs("super_admin");
    const base = { kind: "news", title: "Hello", body: "Hi.", audience: { kind: "everyone" } };
    for (const [body, field] of [
      [{ ...base, kind: "spam" }, "kind"],
      [{ ...base, title: " " }, "title"],
      [{ ...base, title: "x".repeat(121) }, "title"],
      [{ ...base, body: "" }, "body"],
      [{ ...base, body: "x".repeat(2001) }, "body"],
      [{ ...base, audience: { kind: "plan", planKey: "gold" } }, "planKey"],
      [{ ...base, audience: { kind: "business", businessId: "nope" } }, "businessId"],
      [{ ...base, audience: { kind: "business", businessId: String(new Types.ObjectId()) } }, "businessId"],
      [{ ...base, audience: { kind: "someone" } }, "audience"],
      [{ ...base, audience: undefined }, "audience"],
      [{ ...base, startsAt: "soon" }, "startsAt"],
      [{ ...base, endsAt: "2020-01-01" }, "endsAt"],
    ] as const) {
      const res = await write(staff("POST", body));
      expect(res.status).toBe(400);
      expect((await res.json()).error.field).toBe(field);
    }
    expect((await write(staff("POST"))).status).toBe(400);
    expect(ada).toBeTruthy();
  });

  it("emails one business's owners, and never a closed business", async () => {
    const { ada, chi } = await businesses();
    await BusinessModel.updateOne({ _id: chi.businessId }, { status: "suspended" }).setOptions(ALL_BUSINESSES);
    await signInAs("super_admin");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await write(
      staff("POST", {
        kind: "notice",
        title: "Hello Harbour",
        body: "A word.",
        audience: { kind: "business", businessId: ada.businessId },
        emailOwners: true,
      }),
    );
    expect((await res.json()).announcement.emailedTo).toBe(1);
    expect(outbox().map((e) => e.to)).toEqual(["ada@harbour.ng"]);
    expect(outbox()[0].subject).toBe("Hello Harbour");
    outbox().length = 0;
    // To Growth: the suspended one is left out.
    await write(
      staff("POST", {
        kind: "news",
        title: "Growth news",
        body: "x",
        audience: { kind: "plan", planKey: "growth" },
        emailOwners: true,
      }),
    );
    expect(outbox().map((e) => e.to)).toEqual(["ada@harbour.ng"]);

    // Resend refusing one email: the rest still go, and only those sent are counted.
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );
    const refused = await write(
      staff("POST", { kind: "news", title: "Down", body: "x", audience: { kind: "everyone" }, emailOwners: true }),
    );
    expect((await refused.json()).announcement.emailedTo).toBe(0);
    expect(quiet).toHaveBeenCalledWith("[messages] emailing an owner", expect.anything());
    vi.unstubAllGlobals();
    quiet.mockRestore();
  });

  it("is never put away by Fowlex's staff looking as a business, and works while a business only reads", async () => {
    const { ada } = await businesses();
    await signInAs("super_admin");
    const { announcement } = await (
      await write(staff("POST", { kind: "news", title: "Hi", body: "x", audience: { kind: "everyone" } }))
    ).json();
    const url = "https://app.fowlex.com/api/announcements/x/dismiss";
    session.user = {
      ...ada,
      visit: { id: "v", byName: "Sade", readOnly: true, endsAt: new Date(Date.now() + 60_000).toISOString() },
    };
    expect((await dismiss(req(url, "POST"), ctx(announcement.id))).status).toBe(403);
    session.user = {
      ...ada,
      visit: { id: "v", byName: "Sade", readOnly: false, endsAt: new Date(Date.now() + 60_000).toISOString() },
    };
    expect(await (await dismiss(req(url, "POST"), ctx(announcement.id))).json()).toEqual({ dismissed: false });
    expect(await AnnouncementDismissalModel.countDocuments({})).toBe(0);
    session.user = ada;
    expect((await dismiss(req(url, "POST"), ctx("nope"))).status).toBe(404);
    expect((await dismiss(req(url, "POST"), ctx(String(new Types.ObjectId())))).status).toBe(404);
  });

  it("is written by support and super admins only", async () => {
    for (const role of ["billing", "treasury", "sales", "read_only"] as const) {
      await signInAs(role);
      expect((await list()).status).toBe(403);
      expect((await write(staff("POST", {}))).status).toBe(403);
      expect((await endOne(staff("PATCH"), ctx("x"))).status).toBe(403);
    }
  });
});
