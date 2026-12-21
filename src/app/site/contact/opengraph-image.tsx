import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "Talk to the people who build Fowlex.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "Talk to us", title: "Talk to the people who build Fowlex." });
}
