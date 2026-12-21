import type { Metadata } from "next";

import { Prose } from "@/components/site/prose";
import { legalDoc, versionDate } from "@/lib/site/legal";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "Privacy policy",
  description:
    "What personal data Fowlex keeps, why, who else sees it, and your rights under the Nigeria Data Protection Act 2023.",
};

/** The privacy policy sign-up asks people to agree to: the very version it records. */
export default async function PrivacyPage() {
  const { version, body } = await legalDoc("privacy");
  return (
    <article className="s-page">
      <div className="s-wrap">
        <h1>Privacy policy</h1>
        <p className="s-meta">
          Version of <time dateTime={version}>{versionDate(version)}</time>
        </p>
        <Prose source={body} />
      </div>
    </article>
  );
}
