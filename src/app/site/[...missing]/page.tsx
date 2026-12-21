import { notFound } from "next/navigation";

/** Any address the site doesn't have: the site's own "not found", inside its header and footer. */
export default function Missing() {
  notFound();
}
