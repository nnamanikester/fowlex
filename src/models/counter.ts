import { type ClientSession, type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { businessPlugin } from "./plugins/business";

/**
 * Named sequences per business ("batch:2026" → 7), shared by its farms so numbers never repeat. Taken atomically, so two people creating batches at
 * the same moment get different numbers. Bookkeeping, not business data, so it isn't audited.
 */
const schema = new Schema({
  key: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
schema.plugin(businessPlugin);
schema.index({ businessId: 1, key: 1 }, { unique: true });

export type Counter = InferSchemaType<typeof schema> & { businessId: Types.ObjectId | null };
export const CounterModel = (models.Counter as Model<Counter>) ?? model("Counter", schema);

/**
 * Fowlex's own sequences, across every business ("billing-invoice:2027" → 41): the numbers on
 * Fowlex's invoices to businesses. Taken in the transaction that uses the number, so one that
 * fails gives it back: no gaps, no repeats.
 */
const platformSchema = new Schema({
  key: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
platformSchema.index({ key: 1 }, { unique: true });

export const PlatformCounterModel =
  (models.PlatformCounter as Model<InferSchemaType<typeof platformSchema>>) ?? model("PlatformCounter", platformSchema);

/** The next number in one of Fowlex's own sequences: 1, 2, 3… */
export async function nextPlatformSequence(key: string, session?: ClientSession) {
  const counter = await PlatformCounterModel.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  ).lean();
  return counter!.seq;
}

/** The next number in `key` for this business: 1, 2, 3… */
export async function nextSequence(businessId: string, key: string, session?: ClientSession) {
  const counter = await CounterModel.findOneAndUpdate(
    { businessId, key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", session },
  ).lean();
  return counter!.seq;
}
