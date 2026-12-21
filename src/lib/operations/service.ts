import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { Types } from "mongoose";

import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { handleWebhook } from "@/lib/paystack/webhook";
import { FEATURES, isFeature } from "@/lib/plans/features";
import { removeOverride, setOverride } from "@/lib/plans/overrides";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { EMAIL_STATUSES, EmailLogModel } from "@/models/email-log";
import { FeatureOverrideModel } from "@/models/feature-override";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { WebhookEventModel } from "@/models/webhook-event";

/**
 * The console's Operations (plan step 7.7), beside the scheduled jobs (./jobs.ts):
 *
 * - Webhooks: Paystack's events as they came, handled, failed (with why) or waiting; a failed or
 *   waiting one can be replayed through the same handler, which records each payment once.
 * - Email: every email sent, refused, delivered, bounced or marked as spam (Resend reports to
 *   /api/webhooks/resend), with the bounces and refusals of the last 30 days counted.
 * - Maintenance: a notice across the app while Fowlex works on something, until a time or until
 *   taken down.
 * - Rollout: a new feature tried with some businesses first: switched on for each (a feature
 *   override with a reason and, if it should, an end), and off again.
 *
 * Changes need operations.run (rollouts, features.override) and are in the admin audit log.
 */

const reasonOf = (input: Record<string, unknown>) => {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
};

// ---------------------------------------------------------------------------------------------
// Webhooks

export type WebhookView = {
  id: string;
  event: string;
  reference: string | null;
  at: string;
  state: "handled" | "failed" | "waiting";
  error: string;
};

/**
 * A page of Paystack's events, newest first, with the total; `failed` for the ones that failed or
 * never finished.
 */
export async function webhookEvents({ failed = false, ...ask }: { failed?: boolean } & Partial<PageAsk> = {}): Promise<
  Paged<WebhookView>
> {
  await connectDb();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  const filter = failed ? { handledAt: null } : {};
  const [rows, total] = await Promise.all([
    WebhookEventModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skipOf(want)).limit(want.size).lean(),
    WebhookEventModel.countDocuments(filter),
  ]);
  const views = rows.map((r) => ({
    id: String(r._id),
    event: r.event,
    reference: r.reference ?? null,
    at: (r as { createdAt?: Date }).createdAt!.toISOString(),
    state: r.handledAt ? "handled" : r.error ? "failed" : "waiting",
    error: r.error,
  })) as WebhookView[];
  return pagedOf(views, total, want);
}

/**
 * Replays one event that failed or never finished, through the same handler Paystack's call went
 * through: it confirms with Paystack and records each payment once, so a replay never doubles one.
 */
export async function replayWebhook(id: string) {
  await connectDb();
  const event = Types.ObjectId.isValid(id) ? await WebhookEventModel.findById(id).lean() : null;
  if (!event) throw new HttpError(404, "not_found", "That event isn't here.");
  if (event.handledAt) throw new HttpError(409, "handled", "It was handled already: nothing to replay.");
  let outcome: string;
  try {
    outcome = await handleWebhook(event.payload as Parameters<typeof handleWebhook>[0]);
  } catch (error) {
    outcome = `failed: ${(error as Error).message}`;
  }
  await adminAction(
    {
      action: "operations.run",
      kind: "replay_webhook",
      target: { type: "webhook", id },
      after: { event: event.event, reference: event.reference, outcome },
    },
    async () => undefined,
  );
  if (outcome.startsWith("failed")) throw new HttpError(502, "replay_failed", `It failed again: ${outcome.slice(8)}`);
  return { outcome };
}

// ---------------------------------------------------------------------------------------------
// Email

export type EmailView = {
  id: string;
  to: string;
  subject: string;
  status: string;
  error: string;
  at: string;
};

const isEmailStatus = (s: string): s is (typeof EMAIL_STATUSES)[number] =>
  (EMAIL_STATUSES as readonly string[]).includes(s);

/** A page of the emails, newest first (narrowed to a status), with the total, and the trouble of the last 30 days. */
export async function emailLog({ status = "", ...ask }: { status?: string } & Partial<PageAsk> = {}, now = new Date()) {
  await connectDb();
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  const filter = isEmailStatus(status) ? { status } : {};
  const [rows, total, trouble] = await Promise.all([
    EmailLogModel.find(filter).sort({ at: -1, _id: -1 }).skip(skipOf(want)).limit(want.size).lean(),
    EmailLogModel.countDocuments(filter),
    EmailLogModel.aggregate<{ _id: string; n: number }>([
      { $match: { at: { $gte: since } } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
  ]);
  const counts = Object.fromEntries(trouble.map((t) => [t._id, t.n])) as Record<string, number>;
  return {
    emails: pagedOf(
      rows.map((r) => ({
        id: String(r._id),
        to: r.to,
        subject: r.subject,
        status: r.status,
        error: r.error,
        at: r.at.toISOString(),
      })),
      total,
      want,
    ),
    lastMonth: {
      sent: (counts.sent ?? 0) + (counts.delivered ?? 0) + (counts.bounced ?? 0) + (counts.complained ?? 0),
      bounced: counts.bounced ?? 0,
      complained: counts.complained ?? 0,
      failed: counts.failed ?? 0,
    },
  };
}

/**
 * Whether a Resend webhook is Resend's: Svix signs `id.timestamp.body` with the endpoint's secret
 * (RESEND_WEBHOOK_SECRET, "whsec_…", base64), and sends one or more `v1,<base64>` signatures.
 */
export function resendSignatureValid(
  body: string,
  headers: Headers,
  secret = process.env.RESEND_WEBHOOK_SECRET,
  now = Date.now(),
) {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!secret || !id || !timestamp || !signatures) return false;
  // A report signed more than five minutes from now is a replay (or a clock far off): refused.
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= 300)) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some((s) => {
    const given = Buffer.from(s.split(",")[1] ?? "", "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const REPORTED: Record<string, string> = {
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
};

/** Resend's report on one email: delivered, bounced or marked as spam. Others are ignored. */
export async function applyEmailReport(payload: { type?: string; data?: { email_id?: string } }) {
  const status = REPORTED[payload.type ?? ""];
  const providerId = payload.data?.email_id;
  if (!status || !providerId) return false;
  await connectDb();
  const res = await EmailLogModel.updateOne({ providerId }, { $set: { status, reportedAt: new Date() } });
  return res.matchedCount > 0;
}

// ---------------------------------------------------------------------------------------------
// Maintenance

export type Maintenance = { message: string; until: string | null; byName: string; at: string } | null;

/** The notice across the app now, or null: none, or its time is up. */
export async function maintenanceNow(now = new Date()): Promise<Maintenance> {
  await connectDb();
  const m = (await PlatformSettingsModel.findOne({ key: "platform" }, { maintenance: 1 }).lean())?.maintenance;
  if (!m || (m.until && m.until <= now)) return null;
  return {
    message: m.message,
    until: m.until ? m.until.toISOString() : null,
    byName: m.byName,
    at: m.at.toISOString(),
  };
}

/** Puts up the notice (`message`, until `until` or until taken down), or takes it down (`off`). */
export async function setMaintenance(input: Record<string, unknown>, now = new Date()) {
  await connectDb();
  const admin = currentAdmin()!;
  if (input.off === true) {
    await adminAction(
      { action: "operations.run", kind: "maintenance_off", target: { type: "maintenance" } },
      async (session) => {
        await PlatformSettingsModel.updateOne({ key: "platform" }, { $set: { maintenance: null } }, { session });
      },
    );
    return null;
  }
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!message || message.length > 300)
    throw new HttpError(400, "invalid", "Say what's happening, in a line (300 characters at most).", "message");
  let until: Date | null = null;
  if (input.until != null && input.until !== "") {
    until = new Date(String(input.until));
    if (Number.isNaN(until.getTime()) || until <= now)
      throw new HttpError(400, "invalid", "Choose a time still to come, or until taken down.", "until");
  }
  const maintenance = { message, until, byName: admin.name, at: now };
  await adminAction(
    { action: "operations.run", kind: "maintenance_on", target: { type: "maintenance" }, after: { message, until } },
    async (session) => {
      await PlatformSettingsModel.updateOne({ key: "platform" }, { $set: { maintenance } }, { upsert: true, session });
    },
  );
  return maintenanceNow(now);
}

// ---------------------------------------------------------------------------------------------
// Rollout

export type RolloutRow = { businessId: string; name: string; byName: string; reason: string; endsAt: string | null };

/** The businesses a feature is switched on for (beyond their plans), and the features there are. */
export async function rolloutOf(key: string) {
  if (!isFeature(key) || FEATURES[key].core) throw new HttpError(400, "invalid", "Choose a feature.", "key");
  await connectDb();
  return asPlatform(async () => {
    const now = new Date();
    const overrides = await FeatureOverrideModel.find(
      { kind: "feature", key, on: true, $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
      { businessId: 1, byName: 1, reason: 1, endsAt: 1 },
    ).lean();
    const names = new Map(
      (
        await BusinessModel.find({ _id: { $in: overrides.map((o) => o.businessId) } }, { name: 1 })
          .setOptions(ALL_BUSINESSES)
          .lean()
      ).map((b) => [String(b._id), b.name]),
    );
    return overrides
      .map((o) => ({
        businessId: String(o.businessId),
        name: names.get(String(o.businessId)) ?? "",
        byName: o.byName,
        reason: o.reason,
        endsAt: o.endsAt ? o.endsAt.toISOString() : null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** Switches a feature on for some businesses, each with the reason and end given. */
export async function addToRollout(key: string, input: Record<string, unknown>) {
  const reason = reasonOf(input);
  const ids = Array.isArray(input.businessIds)
    ? input.businessIds.filter((id): id is string => typeof id === "string")
    : [];
  if (!ids.length) throw new HttpError(400, "invalid", "Choose at least one business.", "businessIds");
  return asPlatform(async () => {
    for (const businessId of ids)
      await setOverride(businessId, { key, on: true, reason, endsAt: input.endsAt ?? null });
    return rolloutOf(key);
  });
}

/** Takes a business out of a feature's rollout, with a reason. */
export async function removeFromRollout(key: string, businessId: string, input: Record<string, unknown>) {
  return asPlatform(async () => {
    await removeOverride(businessId, key, input.reason);
    return rolloutOf(key);
  });
}
