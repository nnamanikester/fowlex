import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "Everything a poultry business does, in one place.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "Features", title: "Everything a poultry business does, in one place." });
}
