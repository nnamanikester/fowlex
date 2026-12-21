import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "WhatsApp, call or email the Fowlex team.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "Talk to us", title: "WhatsApp, call or email the Fowlex team." });
}
