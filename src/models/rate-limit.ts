import { model, models, Schema, type Model } from "mongoose";

/**
 * One count of tries in one window (src/lib/rate-limit): `_id` names the rule, who (a hash of an
 * address or an email, never the thing itself) and the window, so each count is one `$inc` on one
 * document. MongoDB drops it once its window is over. Platform bookkeeping: no business owns it,
 * and it isn't audited (it holds nothing anyone recorded).
 */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RateLimit = { _id: string; count: number; expiresAt: Date };
export const RateLimitModel = (models.RateLimit as Model<RateLimit>) ?? model("RateLimit", schema);
