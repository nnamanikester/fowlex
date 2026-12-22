import { JOBS, jobBySlug } from "@/lib/site/jobs";
import { OG_SIZE, OG_TYPE, siteOgImage } from "@/lib/site/og";

export const alt = "A part of Fowlex, with the app on a laptop and a phone";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export function generateStaticParams() {
  return JOBS.map((j) => ({ job: j.slug }));
}

/** A job's share image: its name above its headline. */
export default async function Image({ params }: { params: Promise<{ job: string }> }) {
  const job = jobBySlug((await params).job) ?? JOBS[0];
  return siteOgImage({ kicker: job.name, title: job.headline });
}
