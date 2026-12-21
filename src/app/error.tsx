"use client";

import { useEffect } from "react";

import { reportError } from "@/lib/observability/report";

/**
 * The last boundary under the root layout, for a section's own frame that failed: plain words and a
 * way to try again, with nothing to load (every section has its own fuller error screen, and the
 * marketing site ships none of the app's).
 */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    void reportError(error);
  }, [error]);
  return (
    <main role="alert" style={{ display: "grid", placeItems: "center", minHeight: "100dvh", padding: 16 }}>
      <div style={{ maxWidth: 360, textAlign: "center" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700 }}>This page didn&apos;t load</h1>
        <p style={{ marginTop: 8 }}>Check your connection, then try again.</p>
        <button
          type="button"
          onClick={() => retry()}
          style={{
            marginTop: 16,
            minHeight: 44,
            padding: "0 20px",
            fontSize: 16,
            fontWeight: 600,
            borderRadius: 999,
            border: "2px solid currentColor",
          }}
        >
          Try again
        </button>
      </div>
    </main>
  );
}
