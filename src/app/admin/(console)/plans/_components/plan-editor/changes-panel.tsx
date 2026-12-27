"use client";

import { Panel } from "@/components/kit/panel";
import { FEATURES } from "@/lib/plans/features";

import { type diffVersions } from "../version-diff";

/** What's changed so far against the saved plan. */
export function ChangesPanel({ changes, dirty }: { changes: ReturnType<typeof diffVersions>; dirty: boolean }) {
  return (
    <Panel label="What's changed" title="What's changed">
      {!dirty ? (
        <p className="text-sm text-fg-muted">Nothing yet.</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {changes.fields.map((c) => (
            <li key={c.label}>
              <span className="text-fg-muted">{c.label}:</span>{" "}
              <span className="line-through decoration-danger/40">{c.from}</span> →{" "}
              <span className="font-semibold text-fg">{c.to}</span>
            </li>
          ))}
          {changes.added.map((k) => (
            <li key={k} className="text-success-fg">
              + {FEATURES[k].label}
            </li>
          ))}
          {changes.removed.map((k) => (
            <li key={k} className="text-danger-fg">
              − {FEATURES[k].label}
            </li>
          ))}
          {!changes.fields.length && !changes.added.length && !changes.removed.length && (
            <li className="text-fg-muted">Visibility or default</li>
          )}
        </ul>
      )}
    </Panel>
  );
}
