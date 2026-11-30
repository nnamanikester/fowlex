import "server-only";

import { type Brand, renderEmail } from "./layout";
import type { Built } from "./templates";
import { connectDb } from "@/lib/db";
import { type Email, sendEmail } from "@/lib/email";
import { FarmModel } from "@/models/farm";
import { SettingsModel } from "@/models/settings";

/** Where the app lives, for emails sent outside a request (webhooks, payouts settling). */
export const appOrigin = () => (process.env.APP_URL ?? "https://app.fowlex.com").replace(/\/$/, "");

/** The farm's name, logo and contact details, for the top and foot of its emails. */
export async function farmBrand(farmId: string, origin = appOrigin()): Promise<Brand> {
  await connectDb();
  const [s, farm] = await Promise.all([
    SettingsModel.findOne(
      { farmId },
      { businessName: 1, appName: 1, logoUrl: 1, address: 1, phone: 1, email: 1 },
    ).lean(),
    FarmModel.findById(farmId, { name: 1 }).lean(),
  ]);
  // The app name, else the business name once it's set; until then the farm's own name.
  const named = s?.appName?.trim() || (s?.businessName && s.businessName !== "Fowlex Farms" ? s.businessName : null);
  // Mail apps don't show SVG: only a PNG or JPEG logo goes in; otherwise the Fowlex mark and the name.
  const logo = s?.logoUrl && /^https:\/\/.+\.(png|jpe?g)(\?.*)?$/i.test(s.logoUrl) ? s.logoUrl : null;
  return {
    name: named ?? farm?.name ?? s?.businessName ?? "Fowlex Farms",
    logoUrl: logo,
    origin,
    address: s?.address || undefined,
    phone: s?.phone || undefined,
    email: s?.email || undefined,
  };
}

/** Sends a template, in the farm's brand, as HTML with its plain-text version. */
export async function sendTemplate(
  farmId: string,
  to: string,
  built: Built,
  { origin, attachments }: { origin?: string; attachments?: Email["attachments"] } = {},
) {
  const { subject, ...content } = built;
  const brand = await farmBrand(farmId, origin);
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
