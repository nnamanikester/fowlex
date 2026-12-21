import type { Metadata } from "next";

import { Prose } from "@/components/site/prose";
import { legalDoc, versionDate } from "@/lib/site/legal";

export const metadata: Metadata = {
  alternates: { canonical: "/terms" },
  title: "Terms of service",
  description: "The agreement between your business and Fowlex Farms Ltd: plans, paying, your wallet and your records.",
};

/** The terms of service sign-up asks people to agree to: the very version it records. */
export default async function TermsPage() {
  const { version, body } = await legalDoc("terms");
  return (
    <article className="s-page">
      <div className="s-wrap">
        <h1>Terms of service</h1>
        <p className="s-meta">
          Version of <time dateTime={version}>{versionDate(version)}</time>
        </p>
        <Prose source={body} />
      </div>
    </article>
  );
}
