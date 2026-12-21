import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "We built the record book we couldn't find.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "About Fowlex", title: "We built the record book we couldn't find." });
}
