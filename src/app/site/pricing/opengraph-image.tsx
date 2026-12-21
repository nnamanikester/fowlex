import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "One clear price. Every record.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "Pricing", title: "One clear price. Every record." });
}
