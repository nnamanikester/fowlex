import { type InferSchemaType, model, models, Schema, type Model } from "mongoose";

import { type Base, basePlugin, type SoftDeleteMethods } from "./plugins/base";

/**
 * Someone on fowlex.com asking for a walkthrough, with a question, or about partnering (the contact
 * page's form, src/lib/site/enquiries.ts). Fowlex's, before any business exists, so no business
 * owns it; emailed to the support inbox and kept for the team to follow up.
 */
const schema = new Schema({
  want: { type: String, enum: ["walkthrough", "question", "partner"], required: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  email: { type: String, default: "", trim: true },
  farm: { type: String, default: "" },
  message: { type: String, default: "", trim: true },
  /** The campaign tags the visit came with, as sign-up keeps them. */
  source: { type: Schema.Types.Mixed, default: null },
  ip: { type: String, default: "" },
  /** When someone at Fowlex followed it up; null until then. */
  handledAt: { type: Date, default: null },
});
schema.plugin(basePlugin, { level: "none", audit: false });

export type SiteEnquiry = InferSchemaType<typeof schema> & Omit<Base, "farmId" | "businessId">;

export const SiteEnquiryModel =
  (models.SiteEnquiry as Model<SiteEnquiry, object, SoftDeleteMethods>) ?? model("SiteEnquiry", schema);
