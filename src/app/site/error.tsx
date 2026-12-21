"use client";

import { useEffect } from "react";

import { reportError } from "@/lib/observability/report";

/** A site page that failed to load, inside the site's own header and footer: plain words, try again. */
export default function SiteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    void reportError(error);
  }, [error]);
  return (
    <section className="s-page" role="alert">
      <div className="s-wrap">
        <h1>This page didn&apos;t load</h1>
        <p className="s-intro">Check your connection, then try again.</p>
        <div className="s-actions">
          <button type="button" className="s-btn s-btn-quiet" onClick={() => retry()}>
            Try again
          </button>
        </div>
      </div>
    </section>
  );
}
