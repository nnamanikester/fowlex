import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type BusinessBase, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/** A what-if plan kept under a name (9.4): the numbers it was moved to, to compare later. */
const schema = new Schema({
  name: { type: String, required: true, trim: true },
  input: {
    type: new Schema(
      {
        chicksPerBatch: { type: Number, required: true },
        chickKobo: { type: Number, required: true },
        feedBagKobo: { type: Number, required: true },
        deathPct: { type: Number, required: true },
        priceKoboPerKg: { type: Number, required: true },
        weightGrams: { type: Number, required: true },
        fcr: { type: Number, required: true },
        batchesPerMonth: { type: Number, required: true },
        otherKoboPerChick: { type: Number, required: true },
        sharedKoboPerMonth: { type: Number, required: true },
      },
      { _id: false },
    ),
    required: true,
  },
});
schema.plugin(basePlugin, { level: "business", audit: { label: (s) => String(s.name) } });
// The plans kept, newest first, a page at a time.
schema.index({ businessId: 1, createdAt: -1 });

export type Scenario = InferSchemaType<typeof schema> & BusinessBase;
export const ScenarioModel =
  (models.Scenario as Model<Scenario, object, SoftDeleteMethods>) ?? model("Scenario", schema);
