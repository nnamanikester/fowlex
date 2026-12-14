import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type EitherBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

const range = { type: Number, required: true };
const point = new Schema(
  {
    month: { type: String, required: true },
    incomeKobo: range,
    incomeLowKobo: range,
    incomeHighKobo: range,
    costKobo: range,
    profitKobo: range,
    profitLowKobo: range,
    profitHighKobo: range,
  },
  { _id: false },
);

/**
 * The forecast as it stood on the 1st of a month (9.5), kept so each month can later be checked
 * against what happened. One a month for the whole business (farmId null) and one for each farm
 * of a business with more than one; never changed once taken.
 */
const schema = new Schema({
  /** The month it was taken at the start of, and the first month it forecasts. */
  month: { type: String, required: true },
  method: { type: String, default: null },
  lowConfidence: { type: Boolean, default: false },
  points: { type: [point], default: [] },
});
schema.plugin(basePlugin, { level: "either", audit: { label: (s) => `Forecast ${String(s.month)}` } });
schema.index({ businessId: 1, farmId: 1, month: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

export type ForecastSnapshot = InferSchemaType<typeof schema> & EitherBase;
export const ForecastSnapshotModel =
  (models.ForecastSnapshot as Model<ForecastSnapshot, object, SoftDeleteMethods>) ?? model("ForecastSnapshot", schema);
