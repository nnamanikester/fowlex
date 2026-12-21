import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "Every bird, bag and naira, counted.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "Fowlex for poultry farms", title: "Every bird, bag and naira, counted." });
}
