import "server-only";

import { FARM_SIZES_LIST } from "./enquiry-choices";
import { connectDb } from "@/lib/db";
import { sendFowlexTemplate } from "@/lib/emails/send";
import { siteEnquiry } from "@/lib/emails/templates";
import { supportContacts } from "@/lib/help/support";
import { type Source, sourceOf } from "@/lib/onboarding/source";
import { limit, RULES } from "@/lib/rate-limit";
import { SiteEnquiryModel } from "@/models/site-enquiry";

/** What someone can ask for on the contact page, in the email's words (the form's are enquiry-choices.ts). */
export const WANTS = {
  walkthrough: "A free walkthrough",
  question: "A question before I start",
  partner: "Partnering with Fowlex",
} as const;
export type Want = keyof typeof WANTS;

/** How big the farm is, in birds: the form's own list. */
export const FARM_SIZES = FARM_SIZES_LIST;

export type EnquiryInput = { want: Want; name: string; phone: string; email: string; farm: string; message: string };
export type EnquiryErrors = Partial<Record<keyof EnquiryInput, string>>;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The form's answers, checked field by field, in words; nothing is saved while any is wrong. */
export function checkEnquiry(input: Record<string, unknown>): { values: EnquiryInput; errors: EnquiryErrors } {
  const values: EnquiryInput = {
    want: (Object.keys(WANTS) as Want[]).includes(input.want as Want) ? (input.want as Want) : "walkthrough",
    name: text(input.name, 80),
    phone: text(input.phone, 30),
    email: text(input.email, 120).toLowerCase(),
    farm: (FARM_SIZES as readonly string[]).includes(input.farm as string) ? (input.farm as string) : "",
    message: text(input.message, 1000),
  };
  const errors: EnquiryErrors = {};
  if (values.name.length < 2) errors.name = "Tell us your name.";
  if (values.phone.replace(/\D/g, "").length < 10) errors.phone = "Enter a phone number we can call or WhatsApp.";
  if (values.email && !EMAIL.test(values.email)) errors.email = "Check the email, or leave it empty.";
  if (values.want !== "walkthrough" && values.message.length < 5) errors.message = "Tell us a little about it.";
  return { values, errors };
}

const sourceText = (s: Source | null) =>
  s ? [s.utm_source, s.utm_medium, s.utm_campaign].filter(Boolean).join(" / ") : "";

/**
 * Someone on fowlex.com asks for a walkthrough, a question or a partnership: checked, held to five
 * an hour from one address, kept, and emailed to Fowlex's support inbox (as set in the console) so
 * the team replies the same working day.
 */
export async function saveEnquiry(
  input: Record<string, unknown>,
  { ip, now = new Date() }: { ip: string; now?: Date },
): Promise<{ ok: true } | { ok: false; errors: EnquiryErrors }> {
  const { values, errors } = checkEnquiry(input);
  if (Object.keys(errors).length) return { ok: false, errors };
  await connectDb();
  await limit(RULES.siteEnquiryIp, ip, now);
  const source = sourceOf(input.source);
  await SiteEnquiryModel.create({ ...values, source, ip: ip.slice(0, 64) });
  const { email } = await supportContacts();
  if (email)
    await sendFowlexTemplate(email, siteEnquiry({ ...values, want: WANTS[values.want], source: sourceText(source) }));
  return { ok: true };
}
