import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { JobIcon } from "@/components/site/job-icon";
import { JOBS } from "@/lib/site/jobs";
import { signUpUrl } from "@/lib/site/links";

export const metadata: Metadata = {
  alternates: { canonical: "/features" },
  title: "Features",
  description:
    "Everything Fowlex does for a poultry business: batches and the daily log, stock and feed, sales and invoices, payments, staff and payroll, reports, layers and the hatchery.",
};

/** Every job Fowlex does, each with its page. */
export default function FeaturesPage() {
  return (
    <>
      <section className="s-page">
        <div className="s-wrap">
          <h1>Everything a poultry business does, in one place</h1>
          <p className="s-intro">
            From the day-old chicks to the money in the bank: each part works on its own and records into the others, so
            the farm&apos;s numbers always agree.
          </p>
          <ul className="s-job-cards s-job-cards-all">
            {JOBS.map((job) => (
              <li key={job.slug}>
                <Link href={`/features/${job.slug}`} className="s-job-card">
                  <JobIcon slug={job.slug} />
                  <strong>{job.name}</strong>
                  <span>{job.lede}</span>
                  <span className="s-job-card-go">
                    Read more <ArrowRight aria-hidden className="size-4" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="s-actions">
            <a className="s-btn s-btn-go" href={signUpUrl()}>
              Start free
            </a>
            <Link className="s-btn s-btn-quiet" href="/pricing">
              Compare plans
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
