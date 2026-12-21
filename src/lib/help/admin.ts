import "server-only";

import { Types } from "mongoose";

import {
  HELP_CATEGORY_KEYS,
  HELP_ROLES,
  isHelpScreen,
  type GuideInput,
  type HelpCategory,
  type HelpRole,
  type HelpScreen,
} from "./catalog";
import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, pagedOf, skipOf } from "@/lib/paging";
import { type HelpStatus, HelpArticleModel } from "@/models/help-article";

/** A guide as the console lists and edits it. */
export type ArticleRow = GuideInput & {
  id: string;
  status: HelpStatus;
  helpful: { yes: number; no: number };
  updatedAt: string;
  updatedByName: string;
  publishedAt: string | null;
};

/** A guide as stored: every field has its schema's default. */
type Doc = {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  summary: string;
  category: string;
  body: string;
  keywords: string[];
  pages: string[];
  roles: string[];
  order: number;
  popular: boolean;
  status: string;
  helpful: { yes: number; no: number };
  updatedAt: Date;
  updatedByName: string;
  publishedAt: Date | null;
};

const row = (a: Doc): ArticleRow => ({
  id: String(a._id),
  slug: a.slug,
  title: a.title,
  summary: a.summary,
  category: a.category as HelpCategory,
  body: a.body,
  keywords: a.keywords,
  pages: a.pages as HelpScreen[],
  roles: a.roles as HelpRole[],
  order: a.order,
  popular: a.popular,
  status: a.status as HelpStatus,
  helpful: { yes: a.helpful.yes, no: a.helpful.no },
  updatedAt: a.updatedAt.toISOString(),
  updatedByName: a.updatedByName,
  publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
});

/** A guide on the console's list: whether it's first or last in its topic, so it can move. */
export type ListedArticle = ArticleRow & { first: boolean; last: boolean };

/** The guides the console's list asks for: `q` in the title, summary, slug or keywords, a topic, a status. */
export type ArticleAsk = Partial<PageAsk> & { q?: string; category?: string; status?: string };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A topic's guides in the help centre's order. */
const IN_ORDER = { order: 1, title: 1, _id: 1 } as const;

/**
 * A page of the guides, drafts too, in the help centre's order (topic, then its order), with the
 * total, and how many are published and drafts for the same search and topic.
 */
export async function listArticles({ q = "", category = "", status = "", ...ask }: ArticleAsk = {}) {
  await connectDb();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  const words = q.trim();
  const like = new RegExp(escape(words), "i");
  const base: Record<string, unknown> = {
    ...(words && { $or: [{ title: like }, { summary: like }, { slug: like }, { keywords: like }] }),
    ...(HELP_CATEGORY_KEYS.includes(category as HelpCategory) && { category }),
  };
  const filter = { ...base, ...((status === "published" || status === "draft") && { status }) };
  const [[out], byStatus] = await Promise.all([
    HelpArticleModel.aggregate<{ rows: Doc[]; total: { n: number }[] }>([
      { $match: filter },
      {
        $facet: {
          rows: [
            { $addFields: { rank: { $indexOfArray: [HELP_CATEGORY_KEYS, "$category"] } } },
            { $sort: { rank: 1, ...IN_ORDER } },
            { $skip: skipOf(want) },
            { $limit: want.size },
          ],
          total: [{ $count: "n" }],
        },
      },
    ]),
    HelpArticleModel.aggregate<{ _id: string; n: number }>([
      { $match: base },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
  ]);
  // Each topic on the page: its first and last guide, as the arrows need.
  const topics = [...new Set(out.rows.map((a) => a.category))];
  const ends = new Map(
    await Promise.all(
      topics.map(async (c) => {
        const [first, last] = await Promise.all(
          [1, -1].map((dir) =>
            HelpArticleModel.findOne({ category: c as HelpCategory }, { _id: 1 })
              .sort({ order: dir, title: dir, _id: dir } as Record<string, 1 | -1>)
              .lean(),
          ),
        );
        return [c, { first: String(first?._id), last: String(last?._id) }] as const;
      }),
    ),
  );
  const rows: ListedArticle[] = out.rows.map((a) => ({
    ...row(a),
    first: ends.get(a.category)?.first === String(a._id),
    last: ends.get(a.category)?.last === String(a._id),
  }));
  const count = (s: string) => byStatus.find((x) => x._id === s)?.n ?? 0;
  return {
    ...pagedOf(rows, out.total[0]?.n ?? 0, want),
    counts: { all: count("published") + count("draft"), published: count("published"), draft: count("draft") },
  };
}

async function find(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, "not_found", "That guide isn't here.");
  await connectDb();
  const doc = await HelpArticleModel.findById(id).lean<Doc>();
  if (!doc) throw new HttpError(404, "not_found", "That guide isn't here.");
  return doc;
}

export const articleById = async (id: string) => row(await find(id));

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** A slug from a title: "Book a batch!" → "book-a-batch". */
export const slugify = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");

/** The help centre's own pages (/help/contact, …): no guide may take their address. */
export const RESERVED_SLUGS = ["contact", "messages", "topics"];

/** Checks a guide from the console; a 400 on the first field that's wrong. */
export function validateArticle(input: Record<string, unknown>): GuideInput {
  const title = text(input.title);
  if (!title) throw new HttpError(400, "invalid", "Give the guide a title.", "title");
  if (title.length > 120) throw new HttpError(400, "invalid", "Keep the title under 120 characters.", "title");
  const slug = text(input.slug) ? slugify(text(input.slug)) : slugify(title);
  if (!slug) throw new HttpError(400, "invalid", "Give the guide an address of letters and numbers.", "slug");
  if (RESERVED_SLUGS.includes(slug))
    throw new HttpError(400, "invalid", "That address is one of the help centre's own pages. Choose another.", "slug");
  const summary = text(input.summary);
  if (summary.length > 200) throw new HttpError(400, "invalid", "Keep the summary to one line.", "summary");
  const category = text(input.category) as HelpCategory;
  if (!HELP_CATEGORY_KEYS.includes(category)) throw new HttpError(400, "invalid", "Choose a category.", "category");
  const body = typeof input.body === "string" ? input.body.replace(/\r\n?/g, "\n").trim() : "";
  if (body.length > 20_000) throw new HttpError(400, "invalid", "Keep the guide shorter.", "body");
  const keywords = [
    ...new Set(
      list(input.keywords)
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (keywords.some((k) => k.length > 40) || keywords.length > 40)
    throw new HttpError(400, "invalid", "Keep keywords short, and under 40 of them.", "keywords");
  const pages = [...new Set(list(input.pages))];
  if (!pages.every(isHelpScreen)) throw new HttpError(400, "invalid", "Choose screens from the list.", "pages");
  const roles = [...new Set(list(input.roles))];
  if (!roles.every((r) => (HELP_ROLES as readonly string[]).includes(r)))
    throw new HttpError(400, "invalid", "Choose who it's for from the list.", "roles");
  const order = input.order == null ? 0 : input.order;
  if (typeof order !== "number" || !Number.isInteger(order) || order < 0 || order > 10_000)
    throw new HttpError(400, "invalid", "Give its place as a whole number.", "order");
  return {
    slug,
    title,
    summary,
    category,
    body,
    keywords,
    pages: pages as HelpScreen[],
    roles: roles as HelpRole[],
    order,
    popular: input.popular === true,
  };
}

/** What the audit log keeps of a guide: everything but the body, which says only whether it changed. */
const audited = (a: Pick<ArticleRow, "slug" | "title" | "category" | "status"> & Partial<GuideInput>) => ({
  slug: a.slug,
  title: a.title,
  summary: a.summary,
  category: a.category,
  status: a.status,
  pages: a.pages,
  roles: a.roles,
  popular: a.popular,
});

/** Who changed it: the staff member adminAction already checked is signed in. */
const editor = () => {
  const admin = currentAdmin()!;
  return { updatedBy: new Types.ObjectId(admin.id), updatedByName: admin.name };
};

const taken = (error: unknown) => (error as { code?: number }).code === 11000;
const slugTaken = () => new HttpError(409, "slug_taken", "Another guide has that address. Choose another.", "slug");

/** Writes a new guide, as a draft (help.edit), audited. */
export async function createArticle(input: Record<string, unknown>) {
  const values = validateArticle(input);
  await connectDb();
  try {
    return await adminAction(
      {
        action: "help.edit",
        kind: "create",
        target: { type: "help_article" },
        after: (r: ArticleRow) => audited(r),
      },
      async (session) => {
        const order =
          values.order ||
          ((await HelpArticleModel.findOne({ category: values.category }, { order: 1 }).sort({ order: -1 }).lean())
            ?.order ?? 0) + 1;
        const [doc] = await HelpArticleModel.create([{ ...values, order, status: "draft", ...editor() }], {
          session,
        });
        return row(doc.toObject() as Doc);
      },
    );
  } catch (error) {
    if (taken(error)) throw slugTaken();
    throw error;
  }
}

/**
 * Saves a guide's changes (help.edit), audited with what it was. A published guide stays published:
 * the change shows in the app at once.
 */
export async function updateArticle(id: string, input: Record<string, unknown>) {
  const before = await find(id);
  const values = validateArticle({ order: before.order, ...input });
  try {
    return await adminAction(
      {
        action: "help.edit",
        kind: "edit",
        target: { type: "help_article", id },
        before: { ...audited(row(before)), bodyChanged: false },
        after: (r: ArticleRow) => ({ ...audited(r), bodyChanged: r.body !== before.body }),
      },
      async (session) => {
        const doc = await HelpArticleModel.findOneAndUpdate(
          { _id: before._id },
          { $set: { ...values, ...editor() } },
          { session, returnDocument: "after", runValidators: true },
        ).lean<Doc>();
        return row(doc!);
      },
    );
  } catch (error) {
    if (taken(error)) throw slugTaken();
    throw error;
  }
}

/** Publishes a guide (it shows in the app at once) or takes it back to a draft. Audited either way. */
export async function setArticleStatus(id: string, status: unknown) {
  if (status !== "published" && status !== "draft")
    throw new HttpError(400, "invalid", "Publish it or make it a draft.", "status");
  const before = await find(id);
  if (before.status === status) return row(before);
  if (status === "published" && !before.body.trim())
    throw new HttpError(400, "invalid", "Write the guide before publishing it.", "body");
  return adminAction(
    {
      action: "help.edit",
      kind: status === "published" ? "publish" : "unpublish",
      target: { type: "help_article", id },
      before: { slug: before.slug, status: before.status },
      after: { slug: before.slug, status },
    },
    async (session) => {
      const doc = await HelpArticleModel.findOneAndUpdate(
        { _id: before._id },
        {
          $set: {
            status,
            ...editor(),
            ...(status === "published" && { publishedAt: before.publishedAt ?? new Date() }),
          },
        },
        { session, returnDocument: "after" },
      ).lean<Doc>();
      return row(doc!);
    },
  );
}

/** Puts a category's guides in this order (their ids, first to last), audited. */
export async function reorderArticles(category: unknown, ids: unknown) {
  if (!HELP_CATEGORY_KEYS.includes(category as HelpCategory))
    throw new HttpError(400, "invalid", "Choose a category.", "category");
  const order = list(ids);
  await connectDb();
  const inCategory = await HelpArticleModel.find({ category: category as HelpCategory }, { _id: 1 }).lean();
  const known = new Set(inCategory.map((a) => String(a._id)));
  if (order.length !== known.size || new Set(order).size !== order.length || !order.every((i) => known.has(i)))
    throw new HttpError(400, "invalid", "List every guide in the category, once.", "ids");
  await adminAction(
    { action: "help.edit", kind: "order", target: { type: "help_category", id: String(category) }, after: { order } },
    async (session) => {
      await HelpArticleModel.bulkWrite(
        order.map((id, i) => ({
          updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { order: i + 1 } } },
        })),
        { session },
      );
    },
  );
}

/** Moves a guide one place up (-1) or down (1) its topic, audited; at either end it stays. */
export async function moveArticle(id: string, by: unknown) {
  if (by !== -1 && by !== 1) throw new HttpError(400, "invalid", "Move it up or down.", "by");
  const article = await find(id);
  const ids = (
    await HelpArticleModel.find({ category: article.category as HelpCategory }, { _id: 1 })
      .sort(IN_ORDER)
      .lean()
  ).map((a) => String(a._id));
  const at = ids.indexOf(id);
  const to = at + by;
  if (to < 0 || to >= ids.length) return;
  [ids[at], ids[to]] = [ids[to], ids[at]];
  await reorderArticles(article.category, ids);
}

/** Deletes a draft (help.edit), audited. A published guide is made a draft first: never deleted from under readers. */
export async function deleteArticle(id: string) {
  const before = await find(id);
  if (before.status !== "draft")
    throw new HttpError(409, "published", "Make it a draft first: only drafts can be deleted.");
  await adminAction(
    {
      action: "help.edit",
      kind: "delete",
      target: { type: "help_article", id },
      before: audited(row(before)),
    },
    async (session) => {
      await HelpArticleModel.deleteOne({ _id: before._id }, { session });
    },
  );
}
