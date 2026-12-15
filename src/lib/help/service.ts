import "server-only";

import { Types } from "mongoose";

import { forRole, type HelpCategory, type HelpScreen } from "./catalog";
import { plainText } from "./markdown";
import { inHelpOrder, type ScreenGuides, screenGuides } from "./screens";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { HelpArticleModel } from "@/models/help-article";
import { HelpVoteModel } from "@/models/help-vote";

/** A guide on a list, with its words for search. */
export type GuideCard = {
  slug: string;
  title: string;
  summary: string;
  category: HelpCategory;
  keywords: string[];
  popular: boolean;
  /** The body's words, without the Markdown (for search). */
  text: string;
};

/** A guide to read. */
export type GuideView = GuideCard & {
  body: string;
  updatedAt: string;
  helpful: { yes: number; no: number };
  /** This person's answer to "Was this helpful?", if they gave one. */
  myVote: boolean | null;
  related: GuideCard[];
};

/** A guide as stored: every field has its schema's default. */
type Row = {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  summary: string;
  category: string;
  keywords: string[];
  popular: boolean;
  roles: string[];
  body: string;
  order: number;
  pages: string[];
};

const card = (a: Row): GuideCard => ({
  slug: a.slug,
  title: a.title,
  summary: a.summary,
  category: a.category as HelpCategory,
  keywords: a.keywords,
  popular: a.popular,
  text: plainText(a.body),
});

/** Everyone but customers reads the help centre (customers have the portal). */
function reader(user: Pick<CurrentUser, "role">) {
  if (user.role === "customer") throw new HttpError(403, "forbidden", "Your role can't do this.");
}

async function published(role: string): Promise<Row[]> {
  await connectDb();
  const rows = await HelpArticleModel.find(
    { status: "published" },
    { slug: 1, title: 1, summary: 1, category: 1, keywords: 1, popular: 1, roles: 1, body: 1, order: 1, pages: 1 },
  ).lean<Row[]>();
  return rows.filter((a) => forRole(a.roles, role)).sort(inHelpOrder);
}

/**
 * Every published guide this person's role may read, in the help centre's order. Read fresh from
 * the database each time (never cached), so a guide fixed in the console shows at once.
 */
export async function publishedGuides(user: Pick<CurrentUser, "role">): Promise<GuideCard[]> {
  reader(user);
  return (await published(user.role)).map(card);
}

/**
 * Each screen's guide for this person's role, for the "How this works" links: one small map the
 * app asks for once, instead of a request per page.
 */
export async function screensFor(user: Pick<CurrentUser, "role">): Promise<ScreenGuides> {
  reader(user);
  return screenGuides(await published(user.role), user.role);
}

/** A published guide by its slug, with this person's vote and up to three related guides; null if none. */
export async function guideBySlug(
  user: Pick<CurrentUser, "role" | "accountId">,
  slug: string,
): Promise<GuideView | null> {
  reader(user);
  await connectDb();
  const article = await HelpArticleModel.findOne({ slug: String(slug).toLowerCase(), status: "published" }).lean();
  if (!article || !forRole(article.roles, user.role)) return null;
  const [all, vote] = await Promise.all([
    published(user.role),
    Types.ObjectId.isValid(user.accountId)
      ? HelpVoteModel.findOne({ articleId: article._id, accountId: user.accountId }, { helpful: 1 }).lean()
      : null,
  ]);
  const others = all.filter((a) => a.slug !== article.slug);
  // Its own category first, then the guides that share a keyword with it.
  const shared = (a: Row) => a.keywords.filter((k) => article.keywords.includes(k)).length;
  const related = [
    ...others.filter((a) => a.category === article.category),
    ...others.filter((a) => a.category !== article.category && shared(a) > 0).sort((a, b) => shared(b) - shared(a)),
  ].slice(0, 3);
  return {
    ...card(article as Row),
    body: article.body,
    updatedAt: article.updatedAt.toISOString(),
    helpful: { yes: article.helpful!.yes, no: article.helpful!.no },
    myVote: vote ? vote.helpful : null,
    related: related.map(card),
  };
}

/**
 * The guide that explains a screen (a page's path, or `sheet:<name>`), for its "How this works"
 * link: the first published one this role may read that lists it, by the help centre's order.
 * Null when there's none, and the link stays hidden.
 */
export async function guideForScreen(user: Pick<CurrentUser, "role">, screen: HelpScreen | string) {
  reader(user);
  await connectDb();
  const rows = await HelpArticleModel.find(
    { status: "published", pages: screen as HelpScreen },
    { slug: 1, title: 1, summary: 1, category: 1, keywords: 1, popular: 1, roles: 1, body: 1, order: 1 },
  ).lean<Row[]>();
  const found = rows.filter((a) => forRole(a.roles, user.role)).sort(inHelpOrder)[0];
  return found ? { slug: found.slug, title: found.title, summary: found.summary, body: found.body } : null;
}

/**
 * "Was this helpful?": one answer per person and guide. Answering again changes it (the counts
 * move with it); the same answer twice changes nothing. Returns the guide's counts.
 */
export async function voteOnGuide(user: Pick<CurrentUser, "role" | "accountId">, slug: string, helpful: unknown) {
  reader(user);
  if (typeof helpful !== "boolean") throw new HttpError(400, "invalid", "Say yes or no.", "helpful");
  await connectDb();
  const article = await HelpArticleModel.findOne({ slug: String(slug).toLowerCase(), status: "published" }).lean();
  if (!article || !forRole(article.roles, user.role)) throw new HttpError(404, "not_found", "That guide isn't here.");
  const accountId = new Types.ObjectId(user.accountId);
  return withTransaction(async (session) => {
    const before = await HelpVoteModel.findOneAndUpdate(
      { articleId: article._id, accountId },
      { $set: { helpful } },
      { upsert: true, session, returnDocument: "before" },
    ).lean();
    const inc: Record<string, number> = {};
    if (!before) inc[helpful ? "helpful.yes" : "helpful.no"] = 1;
    else if (before.helpful !== helpful) {
      inc[helpful ? "helpful.yes" : "helpful.no"] = 1;
      inc[helpful ? "helpful.no" : "helpful.yes"] = -1;
    }
    const updated = Object.keys(inc).length
      ? await HelpArticleModel.findOneAndUpdate(
          { _id: article._id },
          { $inc: inc },
          { returnDocument: "after", session },
        ).lean()
      : article;
    return { helpful: { yes: updated!.helpful!.yes, no: updated!.helpful!.no }, myVote: helpful };
  });
}
