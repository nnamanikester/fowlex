import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { JobIcon } from "@/components/site/job-icon";
import { JsonLd } from "@/components/site/json-ld";
import { PlansWith } from "@/components/site/plans-with";
import { FeatureArt } from "@/components/site/features/feature-art";
import { FeatureMotion } from "@/components/site/features/feature-motion";
import { JOBS, jobBySlug } from "@/lib/site/jobs";
import { signUpUrl } from "@/lib/site/links";
import { breadcrumbLd } from "@/lib/site/seo";

export function generateStaticParams() {
  return JOBS.map((j) => ({ job: j.slug }));
}

export async function generateMetadata({ params }: PageProps<"/site/features/[job]">): Promise<Metadata> {
  const job = jobBySlug((await params).job);
  return job ? { title: job.name, description: job.lede, alternates: { canonical: `/features/${job.slug}` } } : {};
}

/**
 * One job Fowlex does (9.4): what it is in the farmer's words, its flow, what it records, and its plans.
 * Every job's page is built ahead (generateStaticParams), so it's read at the top: no loading boundary,
 * which would leave the page hidden for anyone without script.
 */
export default function JobPage({ params }: PageProps<"/site/features/[job]">) {
  return <Job params={params} />;
}

export async function Job({ params }: Pick<PageProps<"/site/features/[job]">, "params">) {
  const job = jobBySlug((await params).job);
  if (!job) notFound();
  const others = JOBS.filter((j) => j.slug !== job.slug).slice(0, 3);
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Features", path: "/features" },
          { name: job.name, path: `/features/${job.slug}` },
        ])}
      />
      <section className="s-feature-hero">
        <div className="s-wrap s-feature-grid">
          <div>
            <nav aria-label="Breadcrumb" className="s-crumbs">
              <Link href="/features">Features</Link>
              <span aria-hidden>/</span>
              <span aria-current="page">{job.name}</span>
            </nav>
            <h1>{job.headline}</h1>
            <p className="s-hero-lede">{job.lede}</p>
            <div className="s-actions">
              <a className="s-btn s-btn-go" href={signUpUrl()}>
                Start free
              </a>
              <Link className="s-btn s-btn-quiet" href="/pricing">
                See prices
              </Link>
            </div>
            <Suspense fallback={<p className="s-plans-with">&nbsp;</p>}>
              <PlansWith features={job.features} />
            </Suspense>
          </div>
          <FeatureMotion slug={job.slug}>
            <FeatureArt slug={job.slug} />
          </FeatureMotion>
        </div>
      </section>

      <section className="s-section" aria-labelledby="does-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="does-title">
            What it does for you
          </h2>
          <ul className="s-points">
            {job.points.map((p) => (
              <li key={p.title}>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="s-section s-earth" aria-labelledby="records-title">
        <div className="s-wrap s-split">
          <div>
            <h2 className="s-h2" id="records-title">
              Do it once. Fowlex records the rest.
            </h2>
            <p className="s-intro">One action records everything it implies, so nobody types it twice.</p>
          </div>
          <ol className="s-chain">
            <li>{job.records.action}.</li>
            {job.records.then.map((t) => (
              <li key={t}>{t}.</li>
            ))}
          </ol>
        </div>
      </section>

      <section className="s-section" aria-labelledby="more-title">
        <div className="s-wrap">
          <h2 className="s-h2" id="more-title">
            More of what Fowlex does
          </h2>
          <ul className="s-job-cards">
            {others.map((o) => (
              <li key={o.slug}>
                <Link href={`/features/${o.slug}`} className="s-job-card">
                  <JobIcon slug={o.slug} />
                  <strong>{o.name}</strong>
                  <span>{o.menu}</span>
                  <span className="s-job-card-go">
                    Read more <ArrowRight aria-hidden className="size-4" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="s-faq-more">
            <Link href="/features">See everything Fowlex does</Link>
          </p>
        </div>
      </section>
    </>
  );
}
