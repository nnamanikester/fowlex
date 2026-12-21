import Link from "next/link";

/** A site address that isn't there: say so, and offer the way home and to talk to us. */
export default function SiteNotFound() {
  return (
    <section className="s-page">
      <div className="s-wrap">
        <h1>We couldn&apos;t find that page</h1>
        <p className="s-intro">It may have moved, or the link has a typo.</p>
        <div className="s-actions">
          <Link className="s-btn s-btn-quiet" href="/">
            Go to the home page
          </Link>
          <Link className="s-btn s-btn-quiet" href="/contact">
            Talk to us
          </Link>
        </div>
      </div>
    </section>
  );
}
