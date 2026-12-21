import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "Built on a Nigerian farm, for farms.";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return siteOgImage({ kicker: "About Fowlex", title: "Built on a Nigerian farm, for farms." });
}
