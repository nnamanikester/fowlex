import "server-only";

import { Types } from "mongoose";

import { ADMIN_ROLE_LABELS, type AdminRole, canAdmin } from "./permissions";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { PlatformUserModel } from "@/models/platform-user";
import { UserModel } from "@/models/user";

/** One record the console's ⌘K found: where it opens, and a line that tells it apart. */
export type SearchHit = { kind: "business" | "staff"; id: string; label: string; hint: string; href: string };

/** Each kind of record lists at most this many; the rest are a more precise query away. */
export const SEARCH_LIMIT = 6;
/** Shorter queries find nothing: a letter matches half of Fowlex. */
export const SEARCH_MIN = 2;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * What the console's ⌘K finds for `q`, for a staff member of `role`, never more than the role may
 * open: businesses (businesses.read) by name, short name, an owner's name or email, or a pasted
 * id; staff (staff.manage) by name or email. Pages and actions are matched in the browser.
 */
export async function consoleSearch(role: AdminRole, q: string): Promise<SearchHit[]> {
  const text = q.trim().slice(0, 100);
  if (text.length < SEARCH_MIN) return [];
  await connectDb();
  return asPlatform(async () => {
    const [businesses, staff] = await Promise.all([
      canAdmin(role, "businesses.read") ? findBusinesses(text) : [],
      canAdmin(role, "staff.manage") ? findStaff(text) : [],
    ]);
    return [...businesses, ...staff];
  });
}

async function findBusinesses(text: string): Promise<SearchHit[]> {
  const like = { $regex: escape(text), $options: "i" };
  // Owners whose name or email matches lead to their businesses.
  const owners = await UserModel.find({ role: "owner", $or: [{ name: like }, { email: like }] }, { businessId: 1 })
    .setOptions(ALL_BUSINESSES)
    .limit(50)
    .lean();
  const or: Record<string, unknown>[] = [{ name: like }, { slug: like }];
  if (owners.length) or.push({ _id: { $in: owners.map((o) => o.businessId) } });
  if (Types.ObjectId.isValid(text) && /^[a-f\d]{24}$/i.test(text)) or.push({ _id: new Types.ObjectId(text) });
  const rows = await BusinessModel.find({ $or: or }, { name: 1, slug: 1, status: 1, planId: 1 })
    .setOptions(ALL_BUSINESSES)
    .sort({ name: 1 })
    .limit(SEARCH_LIMIT)
    .lean();
  if (!rows.length) return [];

  const ids = rows.map((r) => r._id);
  const [ownerRows, plans] = await Promise.all([
    UserModel.find({ businessId: { $in: ids }, role: "owner" }, { businessId: 1, email: 1, createdAt: 1 })
      .setOptions(ALL_BUSINESSES)
      .sort({ createdAt: 1 })
      .lean(),
    PlanModel.find({ _id: { $in: rows.map((r) => r.planId).filter(Boolean) } }, { name: 1 }).lean(),
  ]);
  const ownerOf = new Map<string, string>();
  for (const o of ownerRows) if (!ownerOf.has(String(o.businessId))) ownerOf.set(String(o.businessId), o.email);
  const planOf = new Map(plans.map((p) => [String(p._id), p.name]));

  return rows.map((b) => {
    const parts = [
      ownerOf.get(String(b._id)),
      b.planId ? planOf.get(String(b.planId)) : null,
      b.status === "active" ? null : b.status,
    ].filter(Boolean);
    return {
      kind: "business" as const,
      id: String(b._id),
      label: b.name,
      hint: parts.join(" · "),
      href: `/businesses/${String(b._id)}`,
    };
  });
}

async function findStaff(text: string): Promise<SearchHit[]> {
  const like = { $regex: escape(text), $options: "i" };
  const rows = await PlatformUserModel.find({ $or: [{ name: like }, { email: like }] }, { name: 1, email: 1, role: 1 })
    .sort({ name: 1 })
    .limit(SEARCH_LIMIT)
    .lean();
  return rows.map((u) => ({
    kind: "staff" as const,
    id: String(u._id),
    label: u.name,
    hint: `${ADMIN_ROLE_LABELS[u.role as AdminRole].label} · ${u.email}`,
    href: "/staff",
  }));
}
