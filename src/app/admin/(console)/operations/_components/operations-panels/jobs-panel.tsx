"use client";

import * as React from "react";
import { RotateCw } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { JobView } from "@/lib/operations/jobs";
import { counted } from "@/lib/words";

import { when } from "./helpers";
import { Loading } from "./loading";
import { useOperations } from "./use-operations";

/** Every scheduled job: when it runs, how its last run went, its last failure, and Run now. */
export function JobsPanel({ canRun }: { canRun: boolean }) {
  const { state, failure, reload } = useOperations();
  const [running, setRunning] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  if (!state) return <Loading failure={failure} />;
  const run = async (job: JobView) => {
    setRunning(job.key);
    setProblem(null);
    try {
      await authRequest(`/api/operations/jobs/${job.key}`, "POST");
      done(`${job.label}: done`);
    } catch (e) {
      setProblem(`${job.label}: ${(e as AuthError).message}`);
    } finally {
      setRunning(null);
      reload();
    }
  };
  return (
    <Panel
      label="Scheduled jobs"
      title="Scheduled jobs"
      description="What runs by itself, when, and how it last went. Each is safe to run again: nothing is charged or sent twice."
      flush
    >
      {problem && (
        <div className="px-5 pt-4">
          <FormAlert title={problem} />
        </div>
      )}
      <ul className="divide-y divide-line">
        {state.jobs.map((job) => (
          <li key={job.key} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 text-sm">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-fg">{job.label}</span>
                {job.last?.ok === false ? (
                  <Badge tone="danger">Failed</Badge>
                ) : job.last?.ok ? (
                  <Badge tone="success">Went through</Badge>
                ) : job.last ? (
                  <Badge tone="info">Running</Badge>
                ) : (
                  <Badge tone="neutral">Not run yet</Badge>
                )}
              </span>
              <span className="block text-fg-muted">
                {job.schedule}
                {job.last &&
                  ` · last ${when(job.last.at)}${job.last.seconds != null ? ` in ${job.last.seconds}s` : ""}${
                    job.last.trigger === "console" ? ` by ${job.last.byName}` : ""
                  }`}
              </span>
              {job.last?.ok === false && <span className="block text-danger-fg">{job.last.error}</span>}
              {job.last?.continues && (
                <span className="block text-fg-muted">
                  Not finished in its time: it carries on from where it stopped in a follow-up run.
                </span>
              )}
              {job.last?.ok !== false && job.lastFailure && (
                <span className="block text-fg-muted">
                  Last failed {when(job.lastFailure.at)}: {job.lastFailure.error}
                </span>
              )}
              {job.failures > 1 && (
                <span className="block text-fg-muted">{counted(job.failures, "failure")} in its last 30 runs.</span>
              )}
            </span>
            {canRun && (
              <Button
                variant="secondary"
                size="sm"
                loading={running === job.key}
                disabled={!!running && running !== job.key}
                onClick={() => run(job)}
                aria-label={`Run ${job.label} now`}
              >
                <RotateCw aria-hidden />
                Run now
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------
