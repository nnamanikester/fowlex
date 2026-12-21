import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { HELP_CATEGORY_KEYS, HELP_ROLES, HELP_SCREEN_KEYS } from "@/lib/help/catalog";

export const HELP_STATUSES = ["draft", "published"] as const;
export type HelpStatus = (typeof HELP_STATUSES)[number];

/**
 * One guide in the help centre (/help): a short, plain how-to in Markdown, grouped by category,
 * found by its words and the farmers' own (`keywords`), and opened from the screens it explains
 * (`pages`, the "How this works" link).
 *
 * Guides are Fowlex's, not a business's: one set for everyone, outside the wall between businesses
 * like plans, written and published by Fowlex's staff in the console (help.edit, src/lib/help/admin.ts),
 * where each change is in the admin audit log. A draft is only seen in the console. Read fresh on
 * every request, so a fix shows at once with no release.
 *
 * `helpful` counts the "Was this helpful?" answers, one per person (src/models/help-vote.ts).
 */
const schema = new Schema(
  {
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      maxlength: 80,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    summary: { type: String, trim: true, default: "", maxlength: 200 },
    category: { type: String, required: true, enum: HELP_CATEGORY_KEYS },
    body: { type: String, default: "", maxlength: 20_000 },
    keywords: { type: [{ type: String, trim: true, lowercase: true, maxlength: 40 }], default: [] },
    pages: { type: [{ type: String, enum: HELP_SCREEN_KEYS }], default: [] },
    /** Who it's for; empty is everyone. */
    roles: { type: [{ type: String, enum: HELP_ROLES }], default: [] },
    order: { type: Number, default: 0 },
    /** On the help home's "Popular". */
    popular: { type: Boolean, default: false },
    status: { type: String, enum: HELP_STATUSES, default: "draft" },
    publishedAt: { type: Date, default: null },
    helpful: {
      yes: { type: Number, default: 0, min: 0 },
      no: { type: Number, default: 0, min: 0 },
    },
    /** The member of Fowlex's staff who last changed it; null when seeded. */
    updatedBy: { type: Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true },
);
schema.index({ slug: 1 }, { unique: true });
schema.index({ status: 1, category: 1, order: 1 });
schema.index({ status: 1, pages: 1 });
// The console's list: a topic's guides in order.
schema.index({ category: 1, order: 1, title: 1 });

export type HelpArticle = InferSchemaType<typeof schema>;
export type HelpArticleDocument = HydratedDocument<HelpArticle>;

export const HelpArticleModel = (models.HelpArticle as Model<HelpArticle>) ?? model("HelpArticle", schema);
