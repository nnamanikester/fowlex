import { type InferSchemaType, model, models, Schema, type Model, type Types } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";
import { FARM_BANDS, INTERVALS, KEEPS } from "@/lib/onboarding/rules";

/**
 * Someone signing up and setting their business up (src/lib/onboarding): what they've answered so
 * far and the screen they're on, so closing the phone (or opening another device) resumes where
 * they stopped. One per account that signed up. Before the business exists it's the account's
 * alone; once the plan is chosen it names the business it made.
 *
 * What setup makes (the farm, houses, stock, prices, invites) is made by the real services and is
 * audited there; these answers are the sign-up's own working, so they aren't.
 */
const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, immutable: true },
  /** The business it made, once the plan was chosen. */
  businessId: { type: Schema.Types.ObjectId, ref: "Business", default: null },
  answers: {
    businessName: { type: String, trim: true, default: "" },
    keeps: { type: [{ type: String, enum: KEEPS }], default: [] },
    farms: { type: String, enum: [...FARM_BANDS, null], default: null },
    /** The plan's key and interval: from the marketing site's link, then the plan screen. */
    plan: { type: String, default: null },
    interval: { type: String, enum: INTERVALS, default: "monthly" },
  },
  /** The first farm setup made, so going back changes it rather than adding another. */
  farmId: { type: Schema.Types.ObjectId, ref: "Farm", default: null },
  /** Where the sign-up came from: the campaign tags on the link they followed (sourceOf), or null. */
  source: {
    type: new Schema(
      {
        utm_source: String,
        utm_medium: String,
        utm_campaign: String,
        utm_content: String,
        utm_term: String,
      },
      { _id: false },
    ),
    default: null,
  },
  /** The screen they're on. */
  step: { type: String, default: "welcome" },
  /** Optional screens they skipped: the getting-started checklist offers them again. */
  skipped: { type: [String], default: [] },
  doneAt: { type: Date, default: null },
  /** They closed the getting-started card on the Overview. */
  checklistDismissedAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "none", audit: false });
schema.index({ accountId: 1 }, { unique: true });
schema.index({ businessId: 1 }, { sparse: true });

export type Onboarding = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;
export type OnboardingDoc = Onboarding & { _id: Types.ObjectId; businessId: Types.ObjectId | null };

export const OnboardingModel =
  (models.Onboarding as Model<Onboarding, object, SoftDeleteMethods>) ?? model("Onboarding", schema);
