import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "Know where every bird, bag and payment went.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "Fowlex for poultry farms", title: "Know where every bird, bag and payment went." });
}
