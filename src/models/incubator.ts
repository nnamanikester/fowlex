import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { INCUBATOR_ROLES, INCUBATOR_STATUSES } from "@/lib/hatchery/rules";

/**
 * An incubator: where a breeder flock's eggs are set to hatch. Capacity is in eggs. It may be the
 * equipment bought as an Incubator (`assetId`), which depreciates like any other. `nameKey` keeps
 * names unique however they're typed. One that has held eggs is retired, not deleted.
 */
const schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true },
    capacity: { type: Number, required: true, min: 1 },
    role: { type: String, enum: INCUBATOR_ROLES, default: "both" },
    assetId: { type: Schema.Types.ObjectId, ref: "Asset", default: null },
    status: { type: String, enum: INCUBATOR_STATUSES, default: "active" },
    notes: { type: String, trim: true, default: "" },
  },
  { optimisticConcurrency: true },
);
schema.plugin(basePlugin, { audit: { label: (i) => String(i.name), exclude: ["nameKey"] } });
schema.index({ farmId: 1, nameKey: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

export type Incubator = InferSchemaType<typeof schema> & Base;
export type IncubatorDocument = HydratedDocument<Incubator, SoftDeleteMethods>;

export const IncubatorModel =
  (models.Incubator as Model<Incubator, object, SoftDeleteMethods>) ?? model("Incubator", schema);
