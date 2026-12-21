import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as runNow } from "./operations/jobs/[job]/route";
import { PATCH as maintenance } from "./operations/maintenance/route";
import { DELETE as rollOut, GET as rollout, POST as rollIn } from "./operations/rollouts/[key]/route";
import { GET as operations } from "./operations/route";
import { POST as replay } from "./operations/webhooks/[id]/route";
import { GET as hatcheryCron } from "../cron/hatchery/route";
import { POST as resendWebhook } from "../webhooks/resend/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { createBatch } from "@/lib/batches/service";
import { checkoutByLink, payLinkToken } from "@/lib/collections/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox, sendEmail } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { getInvoice } from "@/lib/invoices/service";
import { maintenanceNow, resendSignatureValid } from "@/lib/operations/service";
import { payCharge, resetSimulator } from "@/lib/paystack/simulator";
import { handleWebhook } from "@/lib/paystack/webhook";
import { workOutEntitlements } from "@/lib/plans/entitlements";
import { createPlan } from "@/lib/plans/service";
import { quickSale } from "@/lib/sales/quick";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { EmailLogModel } from "@/models/email-log";
import { FeatureOverrideModel } from "@/models/feature-override";
import { JobRunModel } from "@/models/job-run";
import { PaymentModel } from "@/models/payment";
import { WebhookEventModel } from "@/models/webhook-event";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));
// Paystack's call failing the first time (a timeout while confirming), as in real life.
const flaky = vi.hoisted(() => ({ settle: false, hatchery: false as boolean | "nothing" }));
vi.mock("@/lib/collections/service", async (original) => {
  const real = await original<typeof import("@/lib/collections/service")>();
  return {
    ...real,
    settleByReference: async (reference: string) => {
      if (flaky.settle) {
        flaky.settle = false;
        throw new Error("Paystack timed out");
      }
      return real.settleByReference(reference);
    },
  };
});
vi.mock("@/lib/hatchery/reminders", () => ({
  sendHatcheryReminders: async () => {
    if (flaky.hatchery === "nothing") return undefined;
    if (flaky.hatchery) throw new Error("The mail server is down");
    return 2;
  },
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  flaky.settle = false;
  flaky.hatchery = false;
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  vi.stubEnv("RESEND_API_KEY", "");
  resetSimulator();
  outbox().length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ADMIN = "https://admin.fowlex.com";
const get = (path: string) => new Request(`${ADMIN}${path}`);
const send = (method: string, path: string, body?: unknown) =>
  new Request(`${ADMIN}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

let staff = 0;
async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}${++staff}@fowlex.com`, name: "Sade Admin" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** A farm owed ₦70,000 on an invoice, and the customer paying it on Paystack's checkout. */
async function paidInvoice() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    "2026-11-28",
  );
  await createCustomer(owner, { name: "The Grill", type: "lounge", phone: "08031234567", email: "pay@grill.ng" });
  const { invoice } = await quickSale(
    owner,
    { birds: 10, pricing: "perBird", priceKobo: 700_000, paidBy: "later", phone: "0803 123 4567" },
    "2026-11-28",
  );
  const token = await payLinkToken(owner.businessId, invoice.id);
  await checkoutByLink(token, "https://app.fowlex.com");
  const { CollectionModel } = await import("@/models/collection");
  const [checkout] = await CollectionModel.find({ businessId: owner.businessId, invoiceId: invoice.id }).lean();
  payCharge(checkout.reference);
  return { owner, invoice, reference: checkout.reference };
}

describe("webhook replay (plan step 7.7)", () => {
  it("replaying a failed webhook records the payment once", async () => {
    const { owner, invoice, reference } = await paidInvoice();
    const event = { event: "charge.success", data: { reference, status: "success" } };

    // Paystack's webhook comes and fails part way: kept, with why, and nothing recorded.
    flaky.settle = true;
    await expect(handleWebhook(event)).rejects.toThrow("Paystack timed out");
    expect(await PaymentModel.countDocuments({ businessId: owner.businessId })).toBe(0);

    await signInAs("super_admin");
    const failed = await (await operations(get("/api/operations?webhooks=failed"))).json();
    expect(failed.webhooks).toMatchObject({ total: 1, page: 1, size: 25 });
    expect(failed.webhooks.rows).toEqual([
      expect.objectContaining({ event: "charge.success", reference, state: "failed", error: "Paystack timed out" }),
    ]);
    const id = failed.webhooks.rows[0].id;

    // Replayed from the console: the payment is recorded, once.
    const res = await replay(send("POST", `/api/operations/webhooks/${id}`), ctx({ id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: "handled" });
    expect(await PaymentModel.countDocuments({ businessId: owner.businessId })).toBe(1);
    expect(await getInvoice(owner.businessId, invoice.id, "2026-11-28")).toMatchObject({ status: "paid" });

    // Again, from the console or from Paystack's own retry: nothing more.
    const again = await replay(send("POST", `/api/operations/webhooks/${id}`), ctx({ id }));
    expect(again.status).toBe(409);
    expect(await handleWebhook(event)).toBe("duplicate");
    expect(await PaymentModel.countDocuments({ businessId: owner.businessId })).toBe(1);

    const all = await (await operations(get("/api/operations"))).json();
    expect(all.webhooks.rows[0]).toMatchObject({ state: "handled", error: "" });
    // The handled one has left the failed list.
    expect((await (await operations(get("/api/operations?webhooks=failed"))).json()).webhooks.total).toBe(0);
    expect(await AdminAuditModel.countDocuments({ action: "operations.run", kind: "replay_webhook" })).toBe(1);
  });

  it("says when a replay fails again, and when there's nothing to replay", async () => {
    const { reference } = await paidInvoice();
    flaky.settle = true;
    await expect(handleWebhook({ event: "charge.success", data: { reference, status: "success" } })).rejects.toThrow();
    const { _id } = (await WebhookEventModel.findOne({ reference }).lean())!;
    await signInAs("super_admin");
    flaky.settle = true;
    const res = await replay(send("POST", "/x"), ctx({ id: String(_id) }));
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toBe("It failed again: Paystack timed out");
    expect((await replay(send("POST", "/x"), ctx({ id: "nope" }))).status).toBe(404);
    expect((await replay(send("POST", "/x"), ctx({ id: "6750000000000000000000aa" }))).status).toBe(404);
    // A waiting event (never finished, no error) is listed as waiting.
    await WebhookEventModel.create({ key: "transfer.success::", event: "transfer.success", payload: {} });
    const list = (await (await operations(get("/api/operations?webhooks=failed"))).json()).webhooks.rows;
    expect(list.map((w: { state: string }) => w.state).sort()).toEqual(["failed", "waiting"]);
    expect(list.find((w: { state: string }) => w.state === "waiting").reference).toBeNull();
  });
});

describe("scheduled jobs", () => {
  it("records each run, from Vercel's schedule or the console, and says why one failed", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    expect((await hatcheryCron(new Request("https://app.fowlex.com/api/cron/hatchery"))).status).toBe(401);
    const scheduled = await hatcheryCron(
      new Request("https://app.fowlex.com/api/cron/hatchery", { headers: { authorization: "Bearer cron-secret" } }),
    );
    // The route answers as it always did.
    expect(await scheduled.json()).toEqual({ sent: 2 });

    await signInAs("super_admin");
    flaky.hatchery = true;
    const failed = await runNow(send("POST", "/api/operations/jobs/hatchery"), ctx({ job: "hatchery" }));
    expect(failed.status).toBe(502);
    expect((await failed.json()).error.message).toBe("It failed: The mail server is down");
    flaky.hatchery = false;
    const ok = await runNow(send("POST", "/api/operations/jobs/hatchery"), ctx({ job: "hatchery" }));
    expect(await ok.json()).toEqual({ result: { sent: 2 } });
    expect((await runNow(send("POST", "/x"), ctx({ job: "nope" }))).status).toBe(404);

    const runs = await JobRunModel.find({ job: "hatchery" }).sort({ startedAt: 1 }).lean();
    expect(runs.map((r) => [r.trigger, r.ok, r.error])).toEqual([
      ["schedule", true, ""],
      ["console", false, "The mail server is down"],
      ["console", true, ""],
    ]);
    expect(runs[1].byName).toBe("Sade Admin");

    const { jobs } = await (await operations(get("/api/operations"))).json();
    const hatchery = jobs.find((j: { key: string }) => j.key === "hatchery");
    expect(hatchery).toMatchObject({
      label: "Hatchery reminders",
      last: { ok: true, trigger: "console", byName: "Sade Admin", result: { sent: 2 } },
      lastFailure: { error: "The mail server is down" },
      failures: 1,
    });
    // A job that never ran says so.
    expect(jobs.find((j: { key: string }) => j.key === "monthly")).toMatchObject({ last: null, failures: 0 });
    expect(await AdminAuditModel.countDocuments({ action: "operations.run", kind: "run_job" })).toBe(2);
  });

  it("shows a run still going, and one that sent nothing", async () => {
    await signInAs("super_admin");
    flaky.hatchery = "nothing";
    expect(await (await runNow(send("POST", "/x"), ctx({ job: "hatchery" }))).json()).toEqual({ result: {} });
    await JobRunModel.create({ job: "monthly", trigger: "schedule", startedAt: new Date() });
    const { jobs } = await (await operations(get("/api/operations"))).json();
    expect(jobs.find((j: { key: string }) => j.key === "monthly").last).toMatchObject({ ok: null, seconds: null });
    expect(jobs.find((j: { key: string }) => j.key === "hatchery").last).toMatchObject({ ok: true, result: {} });
  });
});

describe("the maintenance notice", () => {
  it("goes up across the app until its time or until taken down", async () => {
    await signInAs("super_admin");
    expect(await maintenanceNow()).toBeNull();
    for (const [body, field] of [
      [{ message: "" }, "message"],
      [{ message: "x".repeat(301) }, "message"],
      [{ message: "Paystack is slow", until: "2020-01-01T00:00:00Z" }, "until"],
      [{ message: "Paystack is slow", until: "soon" }, "until"],
    ] as const) {
      const res = await maintenance(send("PATCH", "/api/operations/maintenance", body));
      expect(res.status).toBe(400);
      expect((await res.json()).error.field).toBe(field);
    }
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const up = await maintenance(
      send("PATCH", "/api/operations/maintenance", { message: "Payments are slow.", until }),
    );
    expect((await up.json()).maintenance).toMatchObject({ message: "Payments are slow.", until, byName: "Sade Admin" });
    expect(await maintenanceNow()).toMatchObject({ message: "Payments are slow." });
    // Its time up, it's gone by itself.
    expect(await maintenanceNow(new Date(Date.now() + 2 * 3_600_000))).toBeNull();

    // Until taken down.
    await maintenance(send("PATCH", "/api/operations/maintenance", { message: "Upgrading tonight." }));
    expect(await maintenanceNow(new Date(Date.now() + 365 * 86_400_000))).toMatchObject({ until: null });
    // No body at all: nothing to say.
    expect((await maintenance(send("PATCH", "/api/operations/maintenance"))).status).toBe(400);
    const off = await maintenance(send("PATCH", "/api/operations/maintenance", { off: true }));
    expect(await off.json()).toEqual({ maintenance: null });
    expect(await maintenanceNow()).toBeNull();
    expect((await (await operations(get("/api/operations"))).json()).maintenance).toBeNull();
    expect(
      (await AdminAuditModel.find({ action: "operations.run" }).sort({ at: 1 }).lean()).map((a) => a.kind),
    ).toEqual(["maintenance_on", "maintenance_on", "maintenance_off"]);
  });
});

describe("email delivery", () => {
  const SECRET = `whsec_${Buffer.from("resend-signing-secret").toString("base64")}`;
  const signed = (body: unknown, secret = SECRET) => {
    const raw = JSON.stringify(body);
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    // Signed just now: an old report is refused as a replay.
    const at = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", key).update(`msg_1.${at}.${raw}`).digest("base64");
    return new Request("https://app.fowlex.com/api/webhooks/resend", {
      method: "POST",
      body: raw,
      headers: { "svix-id": "msg_1", "svix-timestamp": String(at), "svix-signature": `v1,nope v1,${sig}` },
    });
  };

  it("logs each email, then what Resend reports: delivered, bounced", async () => {
    // Without a key: kept in the outbox, and logged as such.
    await sendEmail({ to: "a@f.com", subject: "Welcome", text: "Hi" });
    // A line that can't be kept (no address to log) never stops the email.
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await sendEmail({ to: "", subject: "Nobody", text: "x" });
    expect(quiet).toHaveBeenCalledWith("[email] logging", expect.anything());
    quiet.mockRestore();
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_WEBHOOK_SECRET", SECRET);
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const to = JSON.parse(String(init.body)).to[0];
        if (to === "bad@") return new Response("invalid address", { status: 422 });
        return new Response(JSON.stringify({ id: `re_${++n}` }));
      }),
    );
    await sendEmail({ to: "b@f.com", subject: "Your invoice", text: "Here" });
    await sendEmail({ to: "c@f.com", subject: "Your invoice", text: "Here" });
    await expect(sendEmail({ to: "bad@", subject: "Oops", text: "x" })).rejects.toThrow("Resend refused");

    expect(await (await resendWebhook(signed({ type: "email.delivered", data: { email_id: "re_1" } }))).json()).toEqual(
      {
        matched: true,
      },
    );
    await resendWebhook(signed({ type: "email.bounced", data: { email_id: "re_2" } }));
    expect(await (await resendWebhook(signed({ type: "email.opened", data: { email_id: "re_1" } }))).json()).toEqual({
      matched: false,
    });
    expect(await (await resendWebhook(signed({ type: "email.bounced", data: { email_id: "re_9" } }))).json()).toEqual({
      matched: false,
    });
    expect((await resendWebhook(signed({ type: "email.bounced" }, "whsec_d3Jvbmc="))).status).toBe(401);
    // A report with no type is answered and ignored.
    expect(await (await resendWebhook(signed({}))).json()).toEqual({ matched: false });
    const garbled = signed({});
    expect(
      (await resendWebhook(new Request(garbled.url, { method: "POST", body: "{not json", headers: garbled.headers })))
        .status,
    ).toBe(401);

    await signInAs("read_only");
    const { email } = await (await operations(get("/api/operations"))).json();
    expect(email.lastMonth).toEqual({ sent: 2, bounced: 1, complained: 0, failed: 1 });
    expect(email.emails).toMatchObject({ total: 4, page: 1, size: 25 });
    expect(email.emails.rows.map((e: { to: string; status: string }) => [e.to, e.status])).toEqual([
      ["bad@", "failed"],
      ["c@f.com", "bounced"],
      ["b@f.com", "delivered"],
      ["a@f.com", "outbox"],
    ]);
    const bounced = (await (await operations(get("/api/operations?email=bounced"))).json()).email.emails.rows;
    expect(bounced.map((e: { to: string }) => e.to)).toEqual(["c@f.com"]);
    // An unknown status filter shows everything.
    expect((await (await operations(get("/api/operations?email=lost"))).json()).email.emails.total).toBe(4);
    // Each list pages by its own page and size.
    const paged = (await (await operations(get("/api/operations?emailsPage=2&emailsSize=3"))).json()).email.emails;
    expect(paged).toMatchObject({ total: 4, page: 2, size: 3 });
    expect(paged.rows.map((e: { to: string }) => e.to)).toEqual(["a@f.com"]);
    expect((await operations(get("/api/operations?webhooksSize=1000"))).status).toBe(400);
    expect(await EmailLogModel.countDocuments({ to: "b@f.com", reportedAt: { $ne: null } })).toBe(1);
  });

  it("refuses a report with no signature, or a body that isn't JSON", async () => {
    vi.stubEnv("RESEND_WEBHOOK_SECRET", SECRET);
    expect(resendSignatureValid("{}", new Headers())).toBe(false);
    expect(
      resendSignatureValid("{}", new Headers({ "svix-id": "a", "svix-timestamp": "1", "svix-signature": "v1" })),
    ).toBe(false);
    expect(resendSignatureValid("{}", new Headers(), "")).toBe(false);
    const raw = "{not json";
    const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
    const at = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", key).update(`m.${at}.${raw}`).digest("base64");
    const res = await resendWebhook(
      new Request("https://app.fowlex.com/api/webhooks/resend", {
        method: "POST",
        body: raw,
        headers: { "svix-id": "m", "svix-timestamp": String(at), "svix-signature": `v1,${sig}` },
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("trying a feature with some businesses first", () => {
  it("switches it on for the chosen businesses only, and off again, each with a reason", async () => {
    const harbour = actor();
    const sunrise = actor();
    const other = actor();
    await seatActors();
    await BusinessModel.updateOne({ _id: harbour.businessId }, { name: "Harbour Birds" }).setOptions(ALL_BUSINESSES);
    await BusinessModel.updateOne({ _id: sunrise.businessId }, { name: "Sunrise Farms" }).setOptions(ALL_BUSINESSES);
    await signInAs("super_admin");
    const key = { key: "what_if" };
    const path = "/api/operations/rollouts/what_if";

    expect(
      (await rollIn(send("POST", path, { businessIds: [harbour.businessId], reason: "short" }), ctx(key))).status,
    ).toBe(400);
    expect(
      (await rollIn(send("POST", path, { businessIds: [], reason: "Trying it with two farms first" }), ctx(key)))
        .status,
    ).toBe(400);
    expect((await rollout(get(path), ctx({ key: "broilers" }))).status).toBe(400);
    expect((await rollout(get(path), ctx({ key: "nope" }))).status).toBe(400);

    const res = await rollIn(
      send("POST", path, {
        businessIds: [sunrise.businessId, harbour.businessId, 7],
        reason: "Trying it with two farms first",
      }),
      ctx(key),
    );
    expect((await res.json()).businesses).toEqual([
      expect.objectContaining({
        businessId: harbour.businessId,
        name: "Harbour Birds",
        byName: "Sade Admin",
        endsAt: null,
      }),
      expect.objectContaining({ businessId: sunrise.businessId, name: "Sunrise Farms" }),
    ]);
    // With plans: Starter leaves it out, so only the businesses in the rollout have it.
    await createPlan({
      name: "Starter",
      monthlyKobo: 2_500_000,
      yearlyKobo: 25_000_000,
      farmsIncluded: 1,
      extraFarmKobo: null,
      limits: {},
      trial: { on: false },
      features: [],
      isDefault: true,
    });
    expect((await workOutEntitlements(sunrise.businessId)).features).toContain("what_if");
    expect((await workOutEntitlements(other.businessId)).features).not.toContain("what_if");

    // Nothing sent: say why; no such business.
    expect((await rollIn(send("POST", path), ctx(key))).status).toBe(400);
    expect((await rollOut(send("DELETE", path), ctx(key))).status).toBe(404);
    // For a while only, and a business since deleted still listed, plainly.
    const endsAt = new Date(Date.now() + 14 * 86_400_000).toISOString();
    await rollIn(
      send("POST", path, { businessIds: [other.businessId], reason: "Two weeks to try it", endsAt }),
      ctx(key),
    );
    await BusinessModel.deleteOne({ _id: other.businessId }).setOptions(ALL_BUSINESSES);
    const listed = (await (await rollout(get(path), ctx(key))).json()).businesses;
    expect(listed[0]).toMatchObject({ businessId: other.businessId, name: "", endsAt });
    await FeatureOverrideModel.deleteMany({ businessId: other.businessId });

    const out = await rollOut(
      send("DELETE", path, { businessId: sunrise.businessId, reason: "They asked to stop trying it" }),
      ctx(key),
    );
    expect((await out.json()).businesses.map((b: { name: string }) => b.name)).toEqual(["Harbour Birds"]);
    expect((await (await rollout(get(path), ctx(key))).json()).businesses).toHaveLength(1);
    expect((await workOutEntitlements(harbour.businessId)).features).toContain("what_if");
    expect((await workOutEntitlements(sunrise.businessId)).features).not.toContain("what_if");
    // Three switched on (one for a while only), one taken out.
    expect(await AdminAuditModel.countDocuments({ action: "features.override" })).toBe(4);
  });
});

describe("who may", () => {
  it("lets support see nothing here, and read-only staff read but not run", async () => {
    await signInAs("support");
    expect((await operations(get("/api/operations"))).status).toBe(403);
    await signInAs("read_only");
    expect((await operations(get("/api/operations"))).status).toBe(200);
    expect((await runNow(send("POST", "/x"), ctx({ job: "hatchery" }))).status).toBe(403);
    expect((await replay(send("POST", "/x"), ctx({ id: "x" }))).status).toBe(403);
    expect((await maintenance(send("PATCH", "/x", { off: true }))).status).toBe(403);
    expect((await rollIn(send("POST", "/x", {}), ctx({ key: "what_if" }))).status).toBe(403);
    expect((await rollOut(send("DELETE", "/x", {}), ctx({ key: "what_if" }))).status).toBe(403);
    expect((await rollout(get("/x"), ctx({ key: "what_if" }))).status).toBe(200);
  });
});
