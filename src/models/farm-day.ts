import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * The farm's day (Phase 20): one daily log a farm, whoever logs it. It keeps the answers as they
 * were given (which batches weren't alright, what was given, what finished in the store), so the
 * day opens again as it was said; each batch with birds still gets its own `DailyLog` under it
 * (`farmDayId`), so batch pages, costs and profit read as before.
 */
const schema = new Schema(
  {
    date: { type: String, required: true },
    /** The answers, cleaned (`FarmDayInput` without the date). */
    answers: { type: Schema.Types.Mixed, default: {} },
    /** The phone's id for the request that made it: sent twice (the outbox), it's kept once. */
    clientRequestId: { type: String, default: null },
  },
  { optimisticConcurrency: true, minimize: false },
);
schema.plugin(basePlugin, {
  audit: { label: (d) => `Farm day ${String(d.date)}`, exclude: ["clientRequestId"] },
});
schema.index({ farmId: 1, date: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
schema.index(
  { farmId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } },
);

export type FarmDay = InferSchemaType<typeof schema> & Base;

export const FarmDayModel = (models.FarmDay as Model<FarmDay, object, SoftDeleteMethods>) ?? model("FarmDay", schema);
