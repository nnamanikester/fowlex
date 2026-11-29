import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { CLEARS_TO, HATCH_DESTINATIONS, SETTING_STATUSES } from "@/lib/hatchery/rules";

/**
 * A setting: eggs from a breeder flock's day, set in an incubator to hatch 21 days later. Its
 * number (S-2026-04) never changes. The eggs left the egg stock as Set when it was made, valued
 * at the farm's price a tray then (`trayValueKobo`), which goes into what each chick cost.
 */
const schema = new Schema(
  {
    number: { type: String, required: true },
    year: { type: Number, required: true },
    seq: { type: Number, required: true },
    flockId: { type: Schema.Types.ObjectId, ref: "Batch", required: true, index: true },
    incubatorId: { type: Schema.Types.ObjectId, ref: "Incubator", required: true, index: true },
    collectedOn: { type: String, required: true },
    setOn: { type: String, required: true },
    hatchOn: { type: String, required: true },
    eggs: { type: Number, required: true, min: 1 },
    /** The farm's price a tray of eggs when they were set; 0 before any egg sale. */
    trayValueKobo: { type: Number, default: 0, min: 0 },
    /** The first candling (day 7 to 10): clear eggs and early dead taken out; clears sold or thrown away. */
    candling: {
      type: new Schema(
        {
          on: { type: String, required: true },
          clear: { type: Number, required: true, min: 0 },
          earlyDead: { type: Number, required: true, min: 0 },
          clearsTo: { type: String, enum: CLEARS_TO, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    /** The move to the hatcher (day 18), and the late dead taken out then. */
    transfer: {
      type: new Schema(
        {
          on: { type: String, required: true },
          lateDead: { type: Number, required: true, min: 0 },
          hatcherId: { type: Schema.Types.ObjectId, ref: "Incubator", default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    /**
     * Hatch day: chicks hatched, culled and dead in shell; what each good chick cost (the eggs'
     * value and the hatchery's share); and where they went: a new batch, or stock to sell.
     */
    hatch: {
      type: new Schema(
        {
          on: { type: String, required: true },
          hatched: { type: Number, required: true, min: 0 },
          culls: { type: Number, required: true, min: 0 },
          deadInShell: { type: Number, required: true, min: 0 },
          hatcheryKobo: { type: Number, required: true, min: 0 },
          costPerChickKobo: { type: Number, default: null, min: 0 },
          to: { type: String, enum: HATCH_DESTINATIONS, required: true },
          batchId: { type: Schema.Types.ObjectId, ref: "Batch", default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    /** The work staff were reminded of the day before ("candle", "transfer", "hatch"), once each. */
    remindedFor: { type: [String], default: [] },
    status: { type: String, enum: SETTING_STATUSES, default: "incubating" },
    notes: { type: String, trim: true, default: "" },
  },
  { optimisticConcurrency: true },
);
schema.plugin(basePlugin, { audit: { label: (s) => String(s.number) } });
schema.index({ farmId: 1, number: 1 }, { unique: true });
schema.index({ farmId: 1, status: 1, hatchOn: 1 });

export type EggSetting = InferSchemaType<typeof schema> & Base;
export type EggSettingDocument = HydratedDocument<EggSetting, SoftDeleteMethods>;

export const EggSettingModel =
  (models.EggSetting as Model<EggSetting, object, SoftDeleteMethods>) ?? model("EggSetting", schema);
