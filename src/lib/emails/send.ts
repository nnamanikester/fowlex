import "server-only";

import { type Brand, renderEmail } from "./layout";
import type { Built } from "./templates";
import { paletteFor } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { connectDb } from "@/lib/db";
import { type Email, sendEmail } from "@/lib/email";
import { appNameOf } from "@/lib/settings/rules";
import { businessOfFarm } from "@/lib/tenancy/farm-business";
import { BusinessModel } from "@/models/business";
import { SettingsModel } from "@/models/settings";

/** Where the app lives, for emails sent outside a request (webhooks, payouts settling). */
export const appOrigin = () => (process.env.APP_URL ?? "https://app.fowlex.com").replace(/\/$/, "");

/**
 * The business's name, logo and contact details, for the top and foot of its emails. Its settings
 * are the business's; a farm's id is taken for its business (jobs that work farm by farm).
 */
export async function farmBrand(businessId: string, origin = appOrigin()): Promise<Brand> {
  await connectDb();
  const id = String((await businessOfFarm(businessId)) ?? businessId);
  const [s, business] = await Promise.all([
    SettingsModel.findOne(
      { businessId: id },
      { businessName: 1, appName: 1, logoUrl: 1, address: 1, phone: 1, email: 1, brand: 1 },
    ).lean(),
    BusinessModel.findOne({ _id: id }, { name: 1 }).lean(),
  ]);
  // Mail apps don't show SVG: only a PNG or JPEG logo goes in; otherwise the Fowlex mark and the name.
  const logo = s?.logoUrl && /^https:\/\/.+\.(png|jpe?g)(\?.*)?$/i.test(s.logoUrl) ? s.logoUrl : null;
  return {
    // The app name, else the business name once it's set; until then the business's own name.
    name: appNameOf(s ?? {}, business?.name ?? "") || "Fowlex",
    logoUrl: logo,
    origin,
    address: s?.address || undefined,
    phone: s?.phone || undefined,
    email: s?.email || undefined,
    // Its own colours on the band, buttons and links, when it has them and its plan includes them.
    colours: paletteFor(s, await entitlementsOf(id)),
  };
}

/**
 * Sends a template from Fowlex itself, in Fowlex's own brand (never a business's): what Fowlex
 * bills a business, its invoices and receipts.
 */
export async function sendFowlexTemplate(
  to: string,
  built: Built,
  { origin = appOrigin(), attachments }: { origin?: string; attachments?: Email["attachments"] } = {},
) {
  const { subject, ...content } = built;
  const { html, text } = renderEmail(content, { name: "Fowlex", logoUrl: null, origin });
  await sendEmail({ to, subject, text, html, ...(attachments && { attachments }) });
}

/** Sends a template, in the business's brand (see farmBrand), as HTML with its plain-text version. */
export async function sendTemplate(
  businessId: string,
  to: string,
  built: Built,
  { origin, attachments }: { origin?: string; attachments?: Email["attachments"] } = {},
) {
  const { subject, ...content } = built;
  const brand = await farmBrand(businessId, origin);
  const { html, text } = renderEmail(content, brand);
  await sendEmail({
    to,
    subject,
    text,
    html,
    ...(brand.email && { replyTo: brand.email }),
    ...(attachments && { attachments }),
  });
}
