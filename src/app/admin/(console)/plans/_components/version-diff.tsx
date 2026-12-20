"use client";

import * as React from "react";

import { Panel } from "@/components/kit/panel";
import { Select } from "@/components/ui/select";
import { FEATURES, type FeatureKey } from "@/lib/plans/features";
import type { PlanView } from "@/lib/plans/service";
import { counted } from "@/lib/words";

import { limitText, naira, trialText } from "./plan-words";

type Version = PlanView & { subscribers: number; createdByName: string | null };
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
      })
    : "When the plans began";

/** Each field that can differ between versions, in words. */
const FIELDS: { label: string; text: (v: PlanView) => string }[] = [
  { label: "Name", text: (v) => v.name },
  { label: "Description", text: (v) => v.description || "None" },
  { label: "Monthly", text: (v) => naira(v.monthlyKobo) },
  { label: "Yearly", text: (v) => naira(v.yearlyKobo) },
  { label: "Farms included", text: (v) => limitText(v.farmsIncluded) },
  { label: "Each extra farm", text: (v) => (v.extraFarmKobo == null ? "None" : naira(v.extraFarmKobo)) },
  { label: "Team", text: (v) => limitText(v.limits.team) },
  { label: "Houses", text: (v) => limitText(v.limits.houses) },
  { label: "Active batches", text: (v) => limitText(v.limits.active_batches) },
  { label: "Trial", text: (v) => trialText(v.trial) },
];

/** What changed between two versions: each field that differs, and features added or taken away. */
export function diffVersions(a: PlanView, b: PlanView) {
  const fields = FIELDS.flatMap((f) =>
    f.text(a) === f.text(b) ? [] : [{ label: f.label, from: f.text(a), to: f.text(b) }],
  );
  const added = b.features.filter((k) => !a.features.includes(k));
  const removed = a.features.filter((k) => !b.features.includes(k));
  return { fields, added, removed };
}

const names = (keys: FeatureKey[]) => keys.map((k) => FEATURES[k].label).join(", ");

/**
 * A plan's versions (newest first): when each was made and by whom, who's on it; and a diff of any
 * two, the newest against the one before by default.
 */
export function VersionDiff({ versions }: { versions: Version[] }) {
  const [to, setTo] = React.useState(String(versions[0].version));
  const [from, setFrom] = React.useState(String(versions[1]?.version ?? versions[0].version));
  const a = versions.find((v) => String(v.version) === from)!;
  const b = versions.find((v) => String(v.version) === to)!;
  const diff = diffVersions(a, b);
  const same = !diff.fields.length && !diff.added.length && !diff.removed.length;
  return (
    <div className="space-y-6">
      <Panel
        label="Versions"
        title="Versions"
        description="A change to what businesses pay or get, on a plan businesses are on, makes a new version. They keep theirs until moved."
        flush
      >
        <ol className="divide-y divide-line">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="font-semibold text-fg">
                  v{v.version}
                  {v.current && <span className="ml-2 text-xs font-normal text-success-fg">current</span>}
                </span>
                <span className="block text-xs text-fg-muted">
                  {day(v.createdAt)}
                  {v.createdByName ? ` · by ${v.createdByName}` : ""} ·{" "}
                  {v.monthlyKobo ? `${naira(v.monthlyKobo)} a month` : "By deal"}
                </span>
              </span>
              <span className="num text-fg-muted">{counted(v.subscribers, "business", "businesses")}</span>
            </li>
          ))}
        </ol>
      </Panel>
      {versions.length > 1 && (
        <Panel label="Compare versions" title="Compare versions">
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
            <Select aria-label="From version" value={from} onChange={(e) => setFrom(e.target.value)}>
              {versions.map((v) => (
                <option key={v.id} value={String(v.version)}>
                  v{v.version}
                </option>
              ))}
            </Select>
            <span className="text-fg-muted">to</span>
            <Select aria-label="To version" value={to} onChange={(e) => setTo(e.target.value)}>
              {versions.map((v) => (
                <option key={v.id} value={String(v.version)}>
                  v{v.version}
                </option>
              ))}
            </Select>
          </div>
          {same ? (
            <p className="text-sm text-fg-muted">No difference between these two.</p>
          ) : (
            <table className="w-full text-sm">
              <caption className="sr-only">
                Changes from v{a.version} to v{b.version}
              </caption>
              <thead className="text-xs text-fg-muted">
                <tr>
                  <th scope="col" className="py-2 text-left font-semibold">
                    What
                  </th>
                  <th scope="col" className="py-2 text-left font-semibold">
                    v{a.version}
                  </th>
                  <th scope="col" className="py-2 text-left font-semibold">
                    v{b.version}
                  </th>
                </tr>
              </thead>
              <tbody>
                {diff.fields.map((f) => (
                  <tr key={f.label} className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-normal text-fg-muted">
                      {f.label}
                    </th>
                    <td className="num py-2 pr-3 text-danger-fg line-through decoration-danger/40">{f.from}</td>
                    <td className="num py-2 font-semibold text-success-fg">{f.to}</td>
                  </tr>
                ))}
                {diff.added.length > 0 && (
                  <tr className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-normal text-fg-muted">
                      Features added
                    </th>
                    <td className="py-2 pr-3" />
                    <td className="py-2 font-semibold text-success-fg">{names(diff.added)}</td>
                  </tr>
                )}
                {diff.removed.length > 0 && (
                  <tr className="border-t border-line">
                    <th scope="row" className="py-2 pr-3 text-left font-normal text-fg-muted">
                      Features taken away
                    </th>
                    <td className="py-2 pr-3 text-danger-fg line-through decoration-danger/40">
                      {names(diff.removed)}
                    </td>
                    <td className="py-2" />
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </div>
  );
}
