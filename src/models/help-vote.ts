import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

/**
 * One person's answer to "Was this helpful?" on a guide: one per account and guide (answering
 * again changes it). The guide keeps the counts (HelpArticle.helpful); this keeps them honest.
 * Kept by account, not business: guides are everyone's, and the answer is the person's.
 */
const schema = new Schema(
  {
    articleId: { type: Schema.Types.ObjectId, ref: "HelpArticle", required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    helpful: { type: Boolean, required: true },
  },
  { timestamps: true },
);
schema.index({ articleId: 1, accountId: 1 }, { unique: true });

export type HelpVote = InferSchemaType<typeof schema>;

export const HelpVoteModel = (models.HelpVote as Model<HelpVote>) ?? model("HelpVote", schema);
