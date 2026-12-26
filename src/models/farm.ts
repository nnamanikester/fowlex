import { type HydratedDocument, type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { tenantGuard } from "./plugins/business";

export const FARM_STATUSES = ["active", "closed"] as const;

/**
 * A farm: one place where birds are kept, owned by a business (which may have several). Its houses,
 * batches, logs and stock carry its `farmId`. A farm never moves to another business.
 */
const schema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true, immutable: true },
  name: { type: String, required: true, trim: true },
  address: { type: String, trim: true, default: "" },
  /** The state (or region) it's in, for the business's own reports and its customers. */
  state: { type: String, trim: true, default: "" },
  /** A closed farm keeps its history; nothing new happens on it. */
  status: { type: String, enum: FARM_STATUSES, default: "active" },
  /** When the day should be logged by ("HH:MM", the business's time): the phone reminder goes then (Phase 12). */
  logTime: { type: String, default: "07:00" },
  /** The weekday (0 Sunday) a phone reminder asks for the store count, when none was made that week (14.2). */
  countDay: { type: Number, default: 0, min: 0, max: 6 },
  /**
   * How far over the birds' intake a count's feed may go before Fowlex asks an owner to check the
   * store (14.5), percent.
   */
  checkMargin: { type: Number, default: 30, min: 5, max: 200 },
});
schema.plugin(basePlugin, { level: "none", audit: { label: (f) => String(f.name) } });
// Held to its business; outside one, a lookup names the business or the farm itself.
schema.plugin(tenantGuard);
schema.index({ businessId: 1, status: 1 });

export type Farm = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;
export type FarmDocument = HydratedDocument<Farm, SoftDeleteMethods>;

// Reuse the compiled model across hot reloads.
export const FarmModel = (models.Farm as Model<Farm, object, SoftDeleteMethods>) ?? model("Farm", schema);
