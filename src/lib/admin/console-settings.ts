import "server-only";

import { Types } from "mongoose";

import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { type AdminRole, canAdmin } from "@/lib/admin/permissions";
import { ADMIN_IDLE_MINUTES, ADMIN_REMEMBER_DAYS } from "@/lib/admin/session";
import { HttpError } from "@/lib/auth/guard";
import { platformSettings, type PlatformSettingsView, validatePlatformSettings } from "@/lib/billing/platform";
import { connectDb } from "@/lib/db";
import { DEFAULT_FROM, sendEmail } from "@/lib/email";
import { slaTargets } from "@/lib/help/support-desk";
import { supportContacts } from "@/lib/help/support";
import { featureSwitches } from "@/lib/plans/paused";
import { isOn, isSwitch, SWITCH_KEYS, SWITCHES, type SwitchEntry, type SwitchKey } from "@/lib/plans/switches";
import { asPlatform } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { SupportMacroModel } from "@/models/support-macro";
import { pricingChanged } from "@/lib/site/pricing";

/**
 * The console's Settings (the settings redo): Fowlex's settings in sections, each saved on its own
 * with a reason and kept in the admin audit log, so every value can say who changed it last and
 * when, and each section has its history.
 *
 * - Company and tax (plans.edit): the company's name, address and tax number on invoices; VAT.
 * - Billing (plans.edit): grace days, when refused renewals are tried again, how long data is kept.
 * - Fees (plans.edit): the fee schedules (src/lib/money/schedule.ts), saved as they were.
 * - Support (support.reply): contacts, reply targets, and the team's saved replies.
 * - Email, Security: what's set where it's set (the server's environment, the code), shown here.
 * - Features (plans.edit): Fowlex-wide switches above every plan (src/lib/plans/switches.ts), the
 *   market among them.
 */

export const SECTIONS = ["company", "billing", "fees", "support", "email", "security", "features"] as const;
export type SettingsSection = (typeof SECTIONS)[number];

/** The audit entries each section's history is made of. */
const KINDS: Record<string, { action: string; kinds: string[] }> = {
  company: { action: "plans.edit", kinds: ["company_tax", "billing_settings"] },
  billing: { action: "plans.edit", kinds: ["billing_rules", "billing_settings"] },
  fees: { action: "plans.edit", kinds: ["fee_schedule"] },
  support: { action: "support.reply", kinds: ["contacts", "sla", "macro_create", "macro_update", "macro_delete"] },
  features: { action: "plans.edit", kinds: ["feature_switches"] },
};

const COMPANY_FIELDS = ["companyName", "address", "taxNumber", "vatOn", "vatRate"] as const;
const BILLING_FIELDS = ["graceDays", "retryDays", "retentionDays"] as const;

export type Change = {
  id: string;
  at: string;
  byName: string;
  kind: string;
  reason: string;
  fields: string[];
  /** For a feature switch change: what each changed switch was set to (true is on). */
  turned?: Record<string, boolean>;
};
export type LastChanged = Record<string, { byName: string; at: string }>;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What changed in an audit entry: the fields whose value differs before and after. */
function changedFields(before: unknown, after: unknown) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]));
}

async function historyOf(section: string, limit = 25): Promise<Change[]> {
  const k = KINDS[section];
  if (!k) return [];
  const rows = await AdminAuditModel.find({ action: k.action, kind: { $in: k.kinds } })
    .sort({ at: -1 })
    .limit(limit)
    .lean();
  return rows.map((r) => ({
    id: String(r._id),
    at: new Date(r.at).toISOString(),
    byName: r.adminName,
    kind: r.kind ?? "",
    reason: r.reason ?? "",
    fields: changedFields(r.before, r.after),
    ...(r.kind === "feature_switches" && { turned: (r.after ?? {}) as Record<string, boolean> }),
  }));
}

/** One switch as the Features section shows it: the catalog's words, where it's on now, and its reach. */
export type FeatureRow = SwitchEntry & {
  on: boolean;
  /** The plans (current names, cheapest first) whose versions include it; empty for Fowlex-wide ones. */
  plans: string[];
  /** Businesses (not closed) it reaches: on a plan version that includes it, or every one. */
  businesses: number;
  /** It reaches every business: a Fowlex-wide switch, or no plans exist yet. */
  everyone: boolean;
};

/**
 * Every switch with how far it reaches: for a plan feature, the plans that include it and how many
 * businesses are on a version of them that does; for a Fowlex-wide one, every business. With no
 * plans at all, everything is allowed, so every business has every feature.
 */
async function featureRows(): Promise<FeatureRow[]> {
  await connectDb();
  const open = { status: { $ne: "closed" as const } };
  const [switches, versions, onPlans, total] = await Promise.all([
    featureSwitches(),
    PlanModel.find({}, { key: 1, name: 1, features: 1, current: 1, monthlyKobo: 1 }).lean(),
    asPlatform(() =>
      BusinessModel.aggregate<{ _id: unknown; n: number }>([
        { $match: { ...open, planId: { $ne: null } } },
        { $group: { _id: "$planId", n: { $sum: 1 } } },
      ]),
    ),
    asPlatform(() => BusinessModel.countDocuments(open)),
  ]);
  const onVersion = new Map(onPlans.map((r) => [String(r._id), r.n]));
  // A plan's name and order: its current version's.
  const current = new Map(versions.filter((v) => v.current).map((v) => [v.key, v]));
  return SWITCHES.map((s) => {
    const base = { ...s, on: isOn(switches, s.key), everyone: false };
    if (s.group === "platform" || !versions.length) return { ...base, plans: [], businesses: total, everyone: true };
    const including = versions.filter((v) => (v.features as string[]).includes(s.key));
    const keys = [...new Set(including.map((v) => v.key))].sort(
      (a, b) => (current.get(a)?.monthlyKobo ?? 0) - (current.get(b)?.monthlyKobo ?? 0),
    );
    return {
      ...base,
      plans: keys.map((k) => current.get(k)?.name ?? including.find((v) => v.key === k)!.name),
      businesses: including.reduce((n, v) => n + (onVersion.get(String(v._id)) ?? 0), 0),
    };
  });
}

/** For each field, who changed it last and when (from the history, newest first). */
function lastChangedOf(history: Change[], fields: readonly string[]): LastChanged {
  const out: LastChanged = {};
  for (const h of history)
    for (const f of h.fields) if (fields.includes(f) && !out[f]) out[f] = { byName: h.byName, at: h.at };
  return out;
}

/**
 * Everything the Settings page shows, for this staff member: each section's values (where they may
 * read them), who changed each value last, each section's history, and what they may change.
 */
export async function settingsOverview() {
  await connectDb();
  const admin = currentAdmin();
  const role = admin?.role as AdminRole;
  const can = {
    billing: !!admin && canAdmin(role, "plans.edit"),
    support: !!admin && canAdmin(role, "support.reply"),
  };
  const [platform, contacts, targets, macros, company, billing, fees, support, features, rows] = await Promise.all([
    platformSettings(),
    supportContacts(),
    slaTargets(),
    SupportMacroModel.countDocuments({}),
    historyOf("company"),
    historyOf("billing"),
    historyOf("fees"),
    historyOf("support"),
    historyOf("features"),
    featureRows(),
  ]);
  return {
    can,
    company: {
      values: Object.fromEntries(COMPANY_FIELDS.map((f) => [f, platform[f]])),
      lastChanged: lastChangedOf(company, COMPANY_FIELDS),
      history: company.filter((h) => h.fields.some((f) => (COMPANY_FIELDS as readonly string[]).includes(f))),
    },
    billing: {
      values: Object.fromEntries(BILLING_FIELDS.map((f) => [f, platform[f]])),
      lastChanged: lastChangedOf(billing, BILLING_FIELDS),
      history: billing.filter((h) => h.fields.some((f) => (BILLING_FIELDS as readonly string[]).includes(f))),
    },
    fees: { history: fees },
    support: {
      contacts,
      targets,
      macros,
      lastChanged: lastChangedOf(support, ["whatsapp", "email", "urgent", "high", "normal", "low"]),
      history: support,
    },
    email: {
      from: process.env.EMAIL_FROM || DEFAULT_FROM,
      replyTo: process.env.EMAIL_REPLY_TO || "",
      sending: !!process.env.RESEND_API_KEY,
    },
    security: { idleMinutes: ADMIN_IDLE_MINUTES, rememberDays: ADMIN_REMEMBER_DAYS },
    features: {
      rows,
      values: Object.fromEntries(rows.map((r) => [r.key, r.on])) as Record<SwitchKey, boolean>,
      lastChanged: lastChangedOf(features, SWITCH_KEYS),
      history: features,
    },
  };
}

const reasonOf = (input: Record<string, unknown>) => {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
};

/**
 * Saves one section of Fowlex's platform settings (plans.edit), with a reason, audited with what
 * the section's values were: Company and tax, or Billing. The other section's values stay as they are.
 */
export async function saveSection(section: "company" | "billing", input: Record<string, unknown>) {
  const reason = reasonOf(input);
  const fields: readonly (keyof PlatformSettingsView)[] = section === "company" ? COMPANY_FIELDS : BILLING_FIELDS;
  await connectDb();
  const current = await platformSettings();
  const given = (input.values ?? {}) as Record<string, unknown>;
  const merged = { ...current, ...Object.fromEntries(fields.filter((f) => f in given).map((f) => [f, given[f]])) };
  const next = validatePlatformSettings(merged);
  const pick = (v: PlatformSettingsView) => Object.fromEntries(fields.map((f) => [f, v[f]]));
  if (same(pick(next), pick(current))) throw new HttpError(409, "nothing_to_change", "Nothing has changed.");
  const admin = currentAdmin()!;
  await adminAction(
    {
      action: "plans.edit",
      kind: section === "company" ? "company_tax" : "billing_rules",
      target: { type: "platform_settings" },
      reason,
      before: pick(current),
      after: pick(next),
    },
    (session) =>
      PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { ...pick(next), updatedBy: new Types.ObjectId(admin.id) } },
        { upsert: true, session, runValidators: true },
      ),
  );
  // VAT shows on the pricing page.
  if (section === "company") pricingChanged();
  return settingsOverview();
}

/**
 * Saves Fowlex-wide feature switches (plans.edit): `{ values: { key: on }, reason }`, only the
 * switches named, each a key in the catalog. Audited as `feature_switches` with what the changed
 * switches were and became, so each says who changed it last. Takes effect at once: entitlements
 * read the switches fresh.
 */
export async function saveFeatures(input: Record<string, unknown>) {
  const reason = reasonOf(input);
  const given = input.values;
  if (!given || typeof given !== "object" || Array.isArray(given))
    throw new HttpError(400, "invalid", "Say which features to switch.", "values");
  for (const [key, on] of Object.entries(given)) {
    if (!isSwitch(key)) throw new HttpError(400, "invalid", "That isn't a feature Fowlex can switch.", "values");
    if (typeof on !== "boolean") throw new HttpError(400, "invalid", "Switch each feature on or off.", "values");
  }
  await connectDb();
  const saved = await featureSwitches();
  const now = Object.fromEntries(SWITCH_KEYS.map((k) => [k, isOn(saved, k)])) as Record<SwitchKey, boolean>;
  const next = { ...now, ...(given as Record<SwitchKey, boolean>) };
  const changed = SWITCH_KEYS.filter((k) => next[k] !== now[k]);
  if (!changed.length) throw new HttpError(409, "nothing_to_change", "Nothing has changed.");
  const pick = (v: Record<SwitchKey, boolean>) => Object.fromEntries(changed.map((k) => [k, v[k]]));
  const admin = currentAdmin()!;
  await adminAction(
    {
      action: "plans.edit",
      kind: "feature_switches",
      target: { type: "platform_settings" },
      reason,
      before: pick(now),
      after: pick(next),
    },
    (session) =>
      PlatformSettingsModel.updateOne(
        { key: "platform" },
        {
          $set: {
            ...Object.fromEntries(changed.map((k) => [`featureSwitches.${k}`, { on: next[k] }])),
            updatedBy: new Types.ObjectId(admin.id),
          },
        },
        { upsert: true, session, runValidators: true },
      ),
  );
  // A paused feature isn't offered on the pricing page.
  pricingChanged();
  return settingsOverview();
}

/** Sends this staff member a test email from Fowlex's sender, to see it arrive. */
export async function sendTestEmail() {
  const admin = currentAdmin();
  if (!admin) throw new HttpError(401, "unauthenticated", "Sign in first.");
  await sendEmail({
    to: admin.email,
    subject: "A test email from Fowlex's console",
    text: `Hello ${admin.name},\n\nThis is the test you asked for from Settings, Email. If it arrived, Fowlex's emails are going out.\n\nFowlex`,
  });
  return { sentTo: admin.email };
}
